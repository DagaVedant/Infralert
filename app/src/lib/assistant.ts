import type { Hazard } from '../data/types';
import { strings } from '../strings';
import type { CachedHazards } from './hazardCache';
import { minutesAgo } from './useHazards';

/**
 * Offline search over the cached hazard list, the app help and the city claim pages.
 * Search results are quotes of stored texts with their source. The optional model on the
 * phone may only rewrite those quotes, and is not asked when search finds nothing.
 */

/** Claim pages, in the order of strings.assistant.cities. Kept here because strings hold no punctuation like this. */
export const CITY_URLS = [
  'https://comptroller.nyc.gov/services/for-the-public/claims/property-damage-claim-faqs/',
  'https://chicityclerk.com/claims',
  'https://clerk.lacity.gov/clerk-services/council-and-public-services/claim-damage',
  'https://houstontx.gov/legal/fileclaim',
];

/** Accents are often left out when typing on a phone, so they do not count when comparing words. */
const fold = (word: string) => word.normalize('NFD').replace(/\p{M}/gu, '');

/** Share of the question words a text must contain before it counts as an answer. */
const MIN_COVERAGE = 0.6;
const MAX_HITS = 3;
const STOP_WORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'what', 'which', 'where', 'when', 'how', 'of', 'on',
  'in', 'to', 'at', 'and', 'or', 'it', 'do', 'does', 'i', 'my', 'me', 'about', 'there', 'any', 'be',
  'have', 'long', 'can', 'will',
  // Spanish, the app's other language
  'el', 'la', 'los', 'las', 'lo', 'un', 'una', 'unos', 'unas', 'es', 'son', 'está', 'están', 'hay', 'qué', 'que',
  'cuál', 'dónde', 'donde', 'cuándo', 'cuando', 'cómo', 'como', 'de', 'del', 'al', 'en', 'por', 'para', 'con', 'se',
  'mi', 'mis', 'sobre', 'cuánto', 'cuanto', 'cuánta', 'cuanta', 'tiempo', 'tengo', 'puedo', 'puede',
]);

export type AssistantDoc = {
  text: string;
  sourceLabel: string;
  simulated: boolean;
  fromCache: boolean;
};

export type AssistantHit = AssistantDoc & { score: number };

export type AssistantAnswer = {
  hits: AssistantHit[];
  /** How old the cached hazard list is, when hazards were searched. Null when there is no cache. */
  cacheNote: string | null;
};

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t.length > 1 && !STOP_WORDS.has(t));
}

export function isSimulatedHazard(h: Hazard): boolean {
  return /^Simulated\b/.test(h.title);
}

function hazardDoc(h: Hazard): AssistantDoc {
  return {
    text: `${h.title}. ${strings.category[h.category]}. ${strings.status[h.status]}.`
      + (h.severity ? ` ${strings.hazard.severityOnly(strings.severity[h.severity])}.` : ''),
    sourceLabel: strings.assistant.sourceHazards,
    simulated: isSimulatedHazard(h),
    fromCache: true,
  };
}

function helpDocs(): AssistantDoc[] {
  return strings.howItWorks.sections.flatMap((section) =>
    section.paragraphs.map((text) => ({
      text,
      sourceLabel: `${strings.howItWorks.title}, ${section.heading}`,
      simulated: false,
      fromCache: false,
    })),
  );
}

function cityDocs(): AssistantDoc[] {
  return strings.assistant.cities.flatMap((city) =>
    city.facts.map((text) => ({
      text,
      sourceLabel: `${city.city}, ${strings.assistant.cityNote}`,
      simulated: false,
      fromCache: false,
    })),
  );
}

/** The question and the found texts, the only thing the model is given. */
export function modelMessages(query: string, hits: AssistantHit[]) {
  const sources = hits.map((hit) => `[${hit.sourceLabel}] ${hit.text}`).join('\n');
  return [
    { role: 'system' as const, content: strings.assistant.prompt },
    { role: 'user' as const, content: `Sources\n${sources}\n\nQuestion\n${query}` },
  ];
}

/** Scores each text by the share of distinct question words it contains. Keeps only texts that clear the bar. */
export function search(query: string, docs: AssistantDoc[]): AssistantHit[] {
  const wanted = [...new Set(tokens(query).map(fold))];
  if (wanted.length === 0) return [];
  const hits: AssistantHit[] = [];
  for (const doc of docs) {
    const have = new Set(tokens(doc.text).map(fold));
    const matched = wanted.filter((t) => have.has(t)).length;
    const coverage = matched / wanted.length;
    if (matched > 0 && coverage >= MIN_COVERAGE) hits.push({ ...doc, score: coverage });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, MAX_HITS);
}

export function answer(query: string, cache: CachedHazards | null, now = Date.now()): AssistantAnswer {
  const hazardDocs = (cache?.hazards ?? []).map(hazardDoc);
  const hits = search(query, [...hazardDocs, ...cityDocs(), ...helpDocs()]);
  const cacheNote = cache && hits.some((h) => h.fromCache)
    ? strings.map.cachedAge(minutesAgo(cache.savedAt, now))
    : null;
  return { hits, cacheNote };
}
