// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { NavigateScreen } from '../../app/src/screens/navigate/NavigateScreen';
import { strings } from '../../app/src/strings';

vi.mock('maplibre-gl', () => {
  const fake = (): any => new Proxy(function () {}, {
    get: (_target, key) => (key === 'then' ? undefined : fake()),
    apply: () => fake(),
    construct: () => fake(),
  });
  return { default: fake(), LngLatBounds: fake() };
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('plans a sample route with no server, location or network', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
  render(<MemoryRouter><NavigateScreen /></MemoryRouter>);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'City Hall' } });
  fireEvent.click(await screen.findByText('City Hall, Palo Alto', undefined, { timeout: 3000 }));
  expect(await screen.findByRole('button', { name: strings.navigate.simulate })).toBeTruthy();
});
