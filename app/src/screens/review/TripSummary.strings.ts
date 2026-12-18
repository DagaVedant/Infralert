import { getSettings } from '../../lib/settings';
import { tripSummaryEn, type TripSummaryStrings } from './TripSummary.strings.en';
import { tripSummaryEs } from './TripSummary.strings.es';

export const tripSummaryStrings: TripSummaryStrings =
  getSettings().language === 'es' ? tripSummaryEs : tripSummaryEn;
