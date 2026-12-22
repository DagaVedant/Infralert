// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AlertPill } from '../../../../app/src/components/AlertPill';

const props = {
  title: 'Road hazard',
  distance: 'unknown',
  lane: 'unknown',
  distanceLabel: 'Distance',
  laneLabel: 'Lane',
  expandLabel: 'Show alert details',
  collapseLabel: 'Hide alert details',
};

describe('AlertPill', () => {
  it('exposes an accessible disclosure control and reveals the supplied details', () => {
    render(<AlertPill {...props} />);

    const toggle = screen.getByRole('button', { name: props.expandLabel });
    const detailsId = toggle.getAttribute('aria-controls');

    expect(screen.getByRole('status', { name: props.title })).toBeTruthy();
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(detailsId).toBeTruthy();
    expect(document.getElementById(detailsId!)?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-label')).toBe(props.collapseLabel);
    expect(screen.getAllByText('unknown')).toHaveLength(2);
    expect(screen.getByText(props.distanceLabel)).toBeTruthy();
    expect(screen.getByText(props.laneLabel)).toBeTruthy();
    expect(document.getElementById(detailsId!)?.getAttribute('aria-hidden')).toBe('false');

    fireEvent.click(toggle);

    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.getAttribute('aria-label')).toBe(props.expandLabel);
    expect(document.getElementById(detailsId!)?.getAttribute('aria-hidden')).toBe('true');
  });
});
