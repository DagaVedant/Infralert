// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('maplibre-gl', () => {
  const fake = (): any => new Proxy(function () {}, {
    get: (_target, key) => key === 'then' ? undefined : key === Symbol.toPrimitive ? () => 0 : fake(),
    apply: () => fake(),
    construct: () => fake(),
  });
  return { default: { Map: fake(), Marker: fake() }, Map: fake(), Marker: fake() };
});

const { DemoScreen } = await import('../../app/src/screens/DemoScreen');

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('crowd demo', () => {
  it('is labeled simulated and starts with an empty store and a tally', () => {
    render(<MemoryRouter><DemoScreen /></MemoryRouter>);
    expect(screen.getByText('Simulated data')).toBeTruthy();
    expect(screen.getByText(/No spots yet/)).toBeTruthy();
    expect(screen.getByText('Jolts sent')).toBeTruthy();
  });

  it('logs a crew repair when asked', () => {
    render(<MemoryRouter><DemoScreen /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Repair now' }));
    expect(screen.getByText(/Crew repaired a pothole/)).toBeTruthy();
  })

  it('plays the guided demo steps in order, each labeled Simulated', () => {
    {
      render(<MemoryRouter><DemoScreen /></MemoryRouter>);
      fireEvent.click(screen.getByRole('button', { name: 'Start guided demo' }));
      const titles = ['Crowd reports', 'Drive alert', 'Route choice', 'Incident report'];
      for (const title of titles) {
        expect(screen.getByRole('heading', { name: title })).toBeTruthy();
        expect(screen.getByText('Simulated', { exact: true })).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: title === 'Incident report' ? 'Done' : 'Continue' }));
      }
      expect(screen.getByRole('button', { name: 'Start guided demo' })).toBeTruthy();
    }
  });

  it('plays through by itself, one step every 15 seconds', () => {
    vi.useFakeTimers();
    render(<MemoryRouter><DemoScreen /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Start guided demo' }));
    for (const title of ['Crowd reports', 'Drive alert', 'Route choice', 'Incident report']) {
      expect(screen.getByRole('heading', { name: title })).toBeTruthy();
      act(() => vi.advanceTimersByTime(15_000));
    }
    expect(screen.getByRole('button', { name: 'Start guided demo' })).toBeTruthy();
    vi.useRealTimers();
  });
});
