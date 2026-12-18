import { getSettings } from '../lib/settings';
import { driveQualityEn, type DriveQualityStrings } from './driveQuality.strings.en';
import { driveQualityEs } from './driveQuality.strings.es';

export const driveQualityStrings: DriveQualityStrings =
  getSettings().language === 'es' ? driveQualityEs : driveQualityEn;
