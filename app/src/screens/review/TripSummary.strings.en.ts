import { smoothnessFormulaText } from '../../lib/smoothness';

export const tripSummaryEn = {
  heading: 'Trip summary',
  distance: 'Distance',
  hazardsPassed: 'Hazards passed',
  hardHits: 'Hard hits',
  score: 'Smoothness score',
  formula: smoothnessFormulaText(),
  distanceMissing: 'Not recorded',
  distanceZero: '0 km',
  scoreNeedsDistance: 'Needs distance',
};
export type TripSummaryStrings = typeof tripSummaryEn;
