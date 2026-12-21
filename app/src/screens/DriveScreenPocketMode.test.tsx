// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { saveSettings } from '../lib/settings';
import { DriveScreen } from './DriveScreen';
import { startDriveCamera } from '../lib/vision/driveCamera';

vi.mock('../lib/weather', () => ({ useRainWarning: () => false }));
vi.mock('../lib/vision/driveCamera', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/vision/driveCamera')>();
  return {
    ...actual,
    requestMotionAccess: vi.fn().mockResolvedValue(false),
    startDriveCamera: vi.fn(),
  };
});

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  saveSettings({ pocketMode: true });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn() },
  });
});

describe('DriveScreen pocket mode', () => {
  it('starts the drive without requesting camera access and states lane limits', async () => {
    render(
      <MemoryRouter>
        <DriveScreen />
      </MemoryRouter>,
    );

    expect(screen.getByText(/does not request the camera/)).toBeTruthy();
    expect(screen.getByText(/alerts are road-level and the lane is unknown/)).toBeTruthy();
    expect(screen.getByText('Off — Pocket mode')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Start drive' }));

    await screen.findByRole('heading', { name: 'Hold still' });
    expect(startDriveCamera).not.toHaveBeenCalled();
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });
});
