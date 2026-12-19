// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { useRoadNames } from '../src/lib/roadNames';

vi.mock('../src/lib/photon', () => ({ reverseRoadName: vi.fn().mockRejectedValue(new Error('down')) }));

it('shows a failed road lookup as unknown without caching it', async () => {
  const { result } = renderHook(() => useRoadNames(['1.00000,2.00000']));
  await waitFor(() => expect(result.current['1.00000,2.00000']).toBeNull());
  expect(localStorage.getItem('infralert.roadnames')).toBeNull();
});
