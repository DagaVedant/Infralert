// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { BenchScreen } from '../../app/src/screens/BenchScreen';

afterEach(cleanup);

function motion(timeStampMs: number, zG: number) {
  const event = Object.assign(new Event('devicemotion'), {
    accelerationIncludingGravity: { x: 0, y: 0, z: zG * 9.80665 },
    rotationRate: { alpha: 0, beta: 0, gamma: 0 },
  });
  Object.defineProperty(event, 'timeStamp', { value: timeStampMs });
  window.dispatchEvent(event);
}

describe('bench mode', () => {
  it('runs the synthetic buttons through the real detector', () => {
    render(<MemoryRouter><BenchScreen /></MemoryRouter>);
    expect(screen.getByText('Bench mode: test events, not uploaded')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Inject bump' }));
    expect(screen.getByText('Synthetic bump')).toBeTruthy();
    expect(screen.getByText('Rise then drop, longer than a spike, so a bump.')).toBeTruthy();
  });

  it('turns a tap on the phone into an event with the speed gate off', async () => {
    Object.defineProperty(window, 'DeviceMotionEvent', { configurable: true, value: class {} });
    render(<MemoryRouter><BenchScreen /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Listen to the phone' }));
    expect(await screen.findByText('Hold the phone still for 2 seconds...')).toBeTruthy();

    act(() => {
      // 3 s lying still, a sharp 30 ms tap, then 2 s still again, at 100 Hz
      for (let i = 0; i <= 500; i++) {
        const t = i * 10;
        motion(t, t >= 3000 && t < 3030 ? 2.2 : 1);
      }
    });
    expect(screen.getByText('Listening. Tap the phone.')).toBeTruthy();
    expect(screen.getByText('Phone sensors', { selector: '.row__trailing, .row *' })).toBeTruthy();
    expect(screen.getByText('spike')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop listening' }));
  });
});
