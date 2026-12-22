// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AlertPill, AUTO_COLLAPSE_MS } from '../../../../app/src/components/AlertPill';

const props = {
  title: 'Pothole ahead, 120 m',
  distance: '120 m',
  lane: 'Unknown',
  distanceLabel: 'Distance',
  laneLabel: 'Lane',
  expandLabel: 'Show alert details',
  collapseLabel: 'Hide alert details',
};

afterEach(cleanup);

describe('AlertPill auto expand for a new alert', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens expanded for a new alert and collapses by itself', () => {
    render(<AlertPill {...props} autoExpandSignal={1} />);

    expect(
      screen.getByRole('button', { name: props.collapseLabel }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(screen.getByText(props.distance)).toBeTruthy();
    expect(screen.getByText(props.lane)).toBeTruthy();

    act(() => {
      vi.advanceTimersByTime(AUTO_COLLAPSE_MS);
    });

    expect(
      screen.getByRole('button', { name: props.expandLabel }).getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('re-expands on the next alert and the old timer no longer collapses it', () => {
    const { rerender } = render(<AlertPill {...props} autoExpandSignal={1} />);

    act(() => {
      vi.advanceTimersByTime(AUTO_COLLAPSE_MS - 1000);
    });
    rerender(<AlertPill {...props} autoExpandSignal={2} />);

    expect(
      screen.getByRole('button', { name: props.collapseLabel }).getAttribute('aria-expanded'),
    ).toBe('true');

    // past the moment the first alert would have collapsed the pill
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(
      screen.getByRole('button', { name: props.collapseLabel }).getAttribute('aria-expanded'),
    ).toBe('true');

    act(() => {
      vi.advanceTimersByTime(AUTO_COLLAPSE_MS);
    });
    expect(
      screen.getByRole('button', { name: props.expandLabel }).getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('tap still toggles and cancels the pending auto collapse', () => {
    render(<AlertPill {...props} autoExpandSignal={1} />);

    fireEvent.click(screen.getByRole('button', { name: props.collapseLabel }));
    expect(
      screen.getByRole('button', { name: props.expandLabel }).getAttribute('aria-expanded'),
    ).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: props.expandLabel }));
    act(() => {
      vi.advanceTimersByTime(AUTO_COLLAPSE_MS);
    });
    expect(
      screen.getByRole('button', { name: props.collapseLabel }).getAttribute('aria-expanded'),
    ).toBe('true');
  });
});