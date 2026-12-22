// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { TripReviewScreen } from '../../../../app/src/screens/TripReviewScreen';
import { deleteTripClip, getTripClip } from '../../../../app/src/lib/tripClips';

vi.mock('../../../../app/src/lib/tripClips', () => ({
  deleteTripClip: vi.fn(),
  getTripClip: vi.fn(),
  saveTripClip: vi.fn(),
}));

const getClipMock = vi.mocked(getTripClip);
const deleteClipMock = vi.mocked(deleteTripClip);

function renderTripReview() {
  return render(
    <MemoryRouter initialEntries={['/trip/t1/review?state=summary']}>
      <Routes>
        <Route path="/trip/:id/review" element={<TripReviewScreen />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  getClipMock.mockReset();
  deleteClipMock.mockReset();
  deleteClipMock.mockResolvedValue();
  getClipMock.mockResolvedValue(null);
  const LocalUrl = class extends URL {};
  Object.assign(LocalUrl, {
    createObjectURL: vi.fn(() => 'blob:local-clip'),
    revokeObjectURL: vi.fn(),
  });
  vi.stubGlobal('URL', LocalUrl);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('trip review local clips', () => {
  it('plays a stored clip and returns to the illustrative fallback after deletion', async () => {
    getClipMock.mockResolvedValue(new Blob(['clip'], { type: 'video/webm' }));
    renderTripReview();

    const video = await screen.findByLabelText('Stored event video');
    expect(video.tagName).toBe('VIDEO');
    expect(video.getAttribute('src')).toBe('blob:local-clip');
    expect(screen.queryByRole('slider', { name: 'Clip scrubber' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Delete local clip' }));
    await waitFor(() => expect(deleteClipMock).toHaveBeenCalledWith('e1'));
    expect(await screen.findByRole('slider', { name: 'Clip scrubber' })).toBeTruthy();
    expect(screen.queryByLabelText('Stored event video')).toBeNull();
  });

  it('keeps the trace and illustrative preview when no clip is stored', async () => {
    renderTripReview();

    expect(await screen.findByRole('slider', { name: 'Clip scrubber' })).toBeTruthy();
    expect(screen.getByLabelText('Motion trace for this event')).toBeTruthy();
  });

  it('surfaces local storage failures while preserving the fallback player', async () => {
    getClipMock.mockRejectedValue(new Error('IndexedDB unavailable'));
    renderTripReview();

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The local clip could not be opened. The illustrative preview is shown instead.',
    );
    expect(screen.getByLabelText('Motion trace for this event')).toBeTruthy();
  });

  it('keeps a clip available and reports an error when deletion fails', async () => {
    getClipMock.mockResolvedValue(new Blob(['clip'], { type: 'video/webm' }));
    deleteClipMock.mockRejectedValue(new Error('IndexedDB unavailable'));
    renderTripReview();

    await screen.findByLabelText('Stored event video');
    fireEvent.click(screen.getByRole('button', { name: 'Delete local clip' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'The local clip could not be deleted. It remains saved on this device.',
    );
    expect(screen.getByLabelText('Stored event video')).toBeTruthy();
  });
});
