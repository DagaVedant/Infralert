// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ImuRow, RecordedRun } from '../../app/src/lib/runs/run';
import { clearRuns, getRun, listRuns, saveRun } from '../../app/src/lib/runs/runStore';
import { RecorderScreen } from '../../app/src/screens/RecorderScreen';
import { ReplayScreen } from '../../app/src/screens/ReplayScreen';

const HZ = 60;

// potholes at 5 s and 15 s, a bump at 10 s
function jolt(t: number): number {
  for (const at of [5, 15]) {
    if (t >= at && t < at + 0.1) return -0.6;
    if (t >= at + 0.1 && t < at + 0.2) return 0.8;
  }
  if (t >= 10 && t < 10.15) return 0.7;
  if (t >= 10.15 && t < 10.3) return -0.5;
  return 0;
}

function recordedRun(): RecordedRun {
  const imu: ImuRow[] = [];
  for (let i = 0; i <= 20 * HZ; i++) imu.push([i / HZ, 0, 0, 1 + jolt(i / HZ), 0, 0, 0]);
  const gps: RecordedRun['gps'] = [];
  for (let t = 0; t <= 20; t += 1) gps.push([t, 40, -75, 5, t < 2.5 ? 0 : 36, 90]);
  return {
    id: 'run-a',
    name: 'run001',
    vehicle: 'car',
    startedAt: '2026-12-01T10:00:00.000Z',
    durationS: 20,
    imu,
    gps,
    marks: [{ t: 6, label: 'pothole' }, { t: 15.8, label: 'pothole' }],
  };
}

function show(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings/recorder" element={<RecorderScreen />} />
        <Route path="/replay/:id" element={<ReplayScreen />} />
      </Routes>
    </MemoryRouter>,
  );
}

const cell = (label: string) => screen.getByText(label, { selector: '.replay-results__label' }).nextElementSibling!.textContent;

beforeEach(async () => {
  // the graph measures itself; jsdom has no layout
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await clearRuns();
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('replay of a recorded run', () => {
  it('shows the detector hits against the marks and updates them when a mark changes', async () => {
    await saveRun(recordedRun());
    show('/replay/run-a');
    expect(await screen.findByText('run001, Car passenger, 00:20')).toBeTruthy();
    expect(cell('Hits')).toBe('2');
    expect(cell('Misses')).toBe('0');
    expect(cell('Recall')).toBe('100%');
    expect(cell('Detections')).toBe('3');

    fireEvent.change(screen.getByRole('combobox', { name: 'Label for the mark at 00:15' }), { target: { value: 'rock' } });
    await waitFor(() => expect(cell('Hits')).toBe('1'));
    expect(cell('Unmarked potholes')).toBe('1');
    expect((await getRun('run-a'))!.marks[1]!.label).toBe('rock');
  });

  it('marks a missed pothole at the playhead and exports the numbers', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined });
    await saveRun(recordedRun());
    show('/replay/run-a');
    fireEvent.change(await screen.findByRole('slider', { name: 'Replay timeline' }), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Mark pothole at 00:18' }));
    await waitFor(() => expect(cell('Misses')).toBe('1'));
    expect(cell('Recall')).toBe('67%');

    fireEvent.click(screen.getByRole('button', { name: 'Export events CSV' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export summary JSON' }));
    await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
  });

  it('offers to open a run file when the run is not on this phone', async () => {
    show('/replay/missing');
    expect(await screen.findByText('Replay not found')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open a run file' })).toBeTruthy();
  });
});

describe('recorder mode', () => {
  it('records motion and marks from the phone and saves a run', async () => {
    Object.defineProperty(window, 'DeviceMotionEvent', { configurable: true, value: class {} });
    show('/settings/recorder');
    fireEvent.click(screen.getByRole('tab', { name: 'Bike' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start recording' }));
    await screen.findByRole('button', { name: 'Stop recording' });

    act(() => {
      for (let i = 0; i < 30; i++) {
        const event = Object.assign(new Event('devicemotion'), {
          accelerationIncludingGravity: { x: 0, y: 0, z: 9.80665 },
          rotationRate: { alpha: 0, beta: 1, gamma: 2 },
        });
        window.dispatchEvent(event);
      }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Mark' }));
    const scroller = document.querySelector('.recorder-screen')!;
    fireEvent.touchStart(scroller, { touches: [{ clientX: 1 }, { clientX: 2 }] });
    fireEvent.click(screen.getByRole('button', { name: 'Stop recording' }));

    expect(await screen.findByText('Saved on this phone as run001.')).toBeTruthy();
    const [run] = await listRuns();
    expect(run).toMatchObject({ name: 'run001', vehicle: 'bike' });
    expect(run!.imu).toHaveLength(30);
    expect(run!.imu[0]!.slice(1)).toEqual([0, 0, 1, 1, 2, 0]);
    expect(run!.marks.map((m) => m.label)).toEqual(['pothole', 'mark']);
    const runs = screen.getByText('Runs on this phone').closest('section') ?? document.body;
    expect(within(runs as HTMLElement).getByText(/run001, Bike/)).toBeTruthy();
  });
});
