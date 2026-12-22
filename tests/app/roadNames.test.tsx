// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { reverseRoadName } from '../../app/src/lib/photon';
import { useRoadNames } from '../../app/src/lib/roadNames';

vi.mock('../../app/src/lib/photon', () => ({ reverseRoadName: vi.fn().mockRejectedValue(new Error('down')) }));

it('shows a failed road lookup as unknown without caching it', async () => {
  const { result } = renderHook(() => useRoadNames(['1.00000,2.00000']));
  await waitFor(() => expect(result.current['1.00000,2.00000']).toBeNull());
  expect(localStorage.getItem('infralert.roadnames')).toBeNull();
});

it('leaves no road past the first 30 waiting for ever', async () => {
  const keys = Array.from({ length: 45 }, (_, i) => `${i}.00000,2.00000`);
  const { result } = renderHook(() => useRoadNames(keys));
  await waitFor(() => expect(keys.filter((key) => !(key in result.current))).toEqual([]));
});

it('looks up the next 30 once the first are known', async () => {
  const keys = Array.from({ length: 31 }, (_, i) => `${i}.00000,2.00000`);
  localStorage.setItem('infralert.roadnames', JSON.stringify(Object.fromEntries(keys.slice(0, 30).map((k) => [k, 'Elm St']))));
  vi.mocked(reverseRoadName).mockClear();
  renderHook(() => useRoadNames(keys));
  await waitFor(() => expect(reverseRoadName).toHaveBeenCalledWith(30, 2, expect.anything()));
  localStorage.clear();
});
