import { getSettings } from '../../lib/settings';
import { privacyPolicyEn, type PrivacyPolicyStrings } from './PrivacyPolicyScreen.strings.en';
import { privacyPolicyEs } from './PrivacyPolicyScreen.strings.es';

export const privacyPolicyStrings: PrivacyPolicyStrings =
  getSettings().language === 'es' ? privacyPolicyEs : privacyPolicyEn;
