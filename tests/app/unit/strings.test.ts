// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { en } from '../../../app/src/strings.en';
import { es } from '../../../app/src/strings.es';
import { getSettings, saveSettings } from '../../../app/src/lib/settings';

/** Every key path with its value kind, so a missing or extra key in either language fails. */
function shape(value: unknown, path = ''): string[] {
  if (typeof value === 'function') return [`${path}:fn`];
  if (typeof value === 'string') return [`${path}:str`];
  if (Array.isArray(value)) return value.flatMap((item, i) => shape(item, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, item]) => shape(item, path ? `${path}.${key}` : key));
  }
  return [`${path}:${typeof value}`];
}

function stringLeaves(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringLeaves);
  if (value && typeof value === 'object') return Object.values(value).flatMap(stringLeaves);
  return [];
}

beforeEach(() => {
  localStorage.clear();
});

describe('languages', () => {
  it('give Spanish the same keys as English', () => {
    expect(shape(es)).toEqual(shape(en));
  });

  it('keep Spanish text free of colons, semicolons and emoji', () => {
    for (const text of stringLeaves(es)) {
      expect(text).not.toMatch(/[:;]/);
      expect(text).not.toMatch(/\p{Extended_Pictographic}/u);
    }
  });

  it('persist the chosen language and fall back to English for unknown values', () => {
    expect(getSettings().language).toBe('en');
    saveSettings({ language: 'es' });
    expect(getSettings().language).toBe('es');
    localStorage.setItem('infralert.settings', JSON.stringify({ language: 'fr' }));
    expect(getSettings().language).toBe('en');
  });

  it('load Spanish strings when Spanish is saved', async () => {
    saveSettings({ language: 'es' });
    vi.resetModules();
    const { strings } = await import('../../../app/src/strings');
    expect(strings.tabs.map).toBe('Mapa');
    expect(strings.severity.notRated).toBe('Sin calificar');
  });

  it('speak with the Spanish tag when Spanish is chosen', async () => {
    class FakeUtterance {
      lang = '';
      voice = null;
      constructor(public text: string) {}
    }
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    try {
      saveSettings({ language: 'es' });
      const { makeSpeechUtterance } = await import('../../../app/src/lib/navigation/speech');
      expect(makeSpeechUtterance('En 200 metros').lang).toBe('es-ES');
      saveSettings({ language: 'en' });
      expect(makeSpeechUtterance('In 200 meters').lang).toBe('en-US');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
