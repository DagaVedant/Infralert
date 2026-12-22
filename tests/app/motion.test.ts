import { expect, it } from 'vitest';
import { moveBetween } from '../../app/src/lib/motion';

it('moves forward into a detail screen and back out of it', () => {
  expect(moveBetween('/map', '/hazard/1', false, false)).toBe('forward');
  expect(moveBetween('/hazard/1', '/map', true, false)).toBe('back');
  expect(moveBetween('/settings/terms', '/settings', false, false)).toBe('back');
});

it('has no direction between tabs and stays still after a swipe back', () => {
  expect(moveBetween('/map', '/list', false, false)).toBe('tab');
  expect(moveBetween('/hazard/1', '/list', true, true)).toBe('none');
});
