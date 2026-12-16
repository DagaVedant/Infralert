// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

const { DemoScreen } = await import('../src/screens/DemoScreen');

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
  });
});
