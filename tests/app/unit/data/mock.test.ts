import { expect, it } from 'vitest';
import { PARAMS } from '../../../../packages/core/params.ts';
import { hazards } from '../../../../app/src/data/mock';

it('gives every confirmed sample hazard a score that confirms it', () => {
  // reports without a camera check are confirmed by votes and have no score
  const low = hazards.filter((h) => h.status === 'confirmed' && h.ai_verified && h.score < PARAMS.confirmationScore);
  expect(low.map((h) => h.id)).toEqual([]);
});
