import { getSettings } from './lib/settings';
import { en, type Strings } from './strings.en';
import { es } from './strings.es';

export type { Strings };

/**
 * The strings for the language saved in Settings, read once at load. Changing
 * the language reloads the app, so every screen reads the new set.
 */
export const strings: Strings = getSettings().language === 'es' ? es : en;

export function severityLabel(severity: 'low' | 'medium' | 'high' | null): string {
  return severity === null ? strings.severity.notRated : strings.severity[severity];
}
