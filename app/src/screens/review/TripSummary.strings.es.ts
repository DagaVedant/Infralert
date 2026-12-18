import { smoothnessFormulaText } from '../../lib/smoothness';
import type { TripSummaryStrings } from './TripSummary.strings.en';

export const tripSummaryEs: TripSummaryStrings = {
  heading: 'Resumen del viaje',
  distance: 'Distancia',
  hazardsPassed: 'Peligros pasados',
  hardHits: 'Golpes fuertes',
  score: 'Puntuación de suavidad',
  formula: smoothnessFormulaText('es'),
  distanceMissing: 'No registrada',
  distanceZero: '0 km',
  scoreNeedsDistance: 'Necesita distancia',
};
