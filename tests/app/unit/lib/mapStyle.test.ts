import { expect, it } from 'vitest';
import { withNumbers } from '../../../../app/src/lib/mapStyle';

it('gives a missing number a value that fails the comparison', () => {
  expect(withNumbers(['all', ['>=', ['get', 'rank'], 7], ['<', ['get', 'rank'], 20], ['==', ['get', 'class'], 'bar']])).toEqual([
    'all',
    ['>=', ['coalesce', ['get', 'rank'], -1e9], 7],
    ['<', ['coalesce', ['get', 'rank'], 1e9], 20],
    ['==', ['get', 'class'], 'bar'],
  ]);
  expect(withNumbers([{ id: 'a', minzoom: 3, filter: ['<=', ['zoom'], 6] }])).toEqual([
    { id: 'a', minzoom: 3, filter: ['<=', ['zoom'], 6] },
  ]);
});
