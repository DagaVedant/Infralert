import { describe, expect, it } from 'vitest';
import type { Hazard } from '../../../../app/src/data/types';
import { strings } from '../../../../app/src/strings';
import { answer, search, tokens, type AssistantDoc } from '../../../../app/src/lib/assistant';

function hazard(id: string, title: string, category: Hazard['category'] = 'pothole'): Hazard {
  return {
    id,
    category,
    lat: 0,
    lon: 0,
    heading: null,
    status: 'confirmed',
    score: 1,
    score_parts: { model: 1, crowd: 1, shape: 1, recency: 1 },
    severity: 'high',
    severity_score: 3,
    trips: 1,
    devices: 1,
    hits: 1,
    first_seen: '2026-12-01T00:00:00.000Z',
    last_seen: '2026-12-02T00:00:00.000Z',
    confirmed_at: null,
    status_note: null,
    ai_verified: false,
    title,
  };
}

const NOW = Date.parse('2026-12-17T12:00:00.000Z');
const cache = {
  hazards: [
    hazard('1', 'Pothole on Ridge Rd'),
    hazard('2', 'Simulated crack #2', 'crack'),
  ],
  savedAt: new Date(NOW - 5 * 60_000).toISOString(),
};

describe('offline assistant retrieval', () => {
  it('ignores punctuation and stop words in questions', () => {
    expect(tokens('What is the pothole, on Ridge?')).toEqual(['pothole', 'ridge']);
  });

  it('quotes a cached hazard with its source, cache age and simulated label', () => {
    const result = answer('pothole ridge', cache, NOW);
    expect(result.hits[0].text).toBe(
      `Pothole on Ridge Rd. ${strings.category.pothole}. ${strings.status.confirmed}. ${strings.severity.high} severity.`,
    );
    expect(result.hits[0].sourceLabel).toBe(strings.assistant.sourceHazards);
    expect(result.hits[0].simulated).toBe(false);
    expect(result.cacheNote).toBe(strings.map.cachedAge(5));

    const simulated = answer('simulated crack', cache, NOW);
    expect(simulated.hits[0].simulated).toBe(true);
  });

  it('quotes app help text from the how it works page', () => {
    const result = answer('camera frames uploaded', null, NOW);
    expect(result.hits.length).toBeGreaterThan(0);
    expect(result.hits[0].sourceLabel).toContain(strings.howItWorks.title);
    expect(result.hits[0].fromCache).toBe(false);
    expect(result.cacheNote).toBeNull();
  });

  it('answers nothing when no text matches well enough', () => {
    const result = answer('bridge toll schedule', cache, NOW);
    expect(result.hits).toEqual([]);
  });

  it('says it does not know when only part of a question matches', () => {
    // "pothole" alone matches, but "pothole" plus two unrelated words does not reach the bar
    const docs: AssistantDoc[] = [
      { text: 'Pothole on Ridge Rd.', sourceLabel: 'x', simulated: false, fromCache: true },
    ];
    expect(search('pothole zebra quarry', docs)).toEqual([]);
    expect(search('pothole ridge', docs)).toHaveLength(1);
  });

  it('does not search hazards when no list is saved on this phone', () => {
    const result = answer('pothole ridge', null, NOW);
    expect(result.hits).toEqual([]);
    expect(strings.assistant.noCache).toBeTruthy();
  });
});

describe('Spanish questions', () => {
  it('ignores how long and can I words', () => {
    const doc = { text: 'En Nueva York, el reclamo se debe presentar en los 90 días.', sourceLabel: 'x', simulated: false, fromCache: false };
    expect(search('¿Cuánto tiempo tengo para reclamar en Nueva York?', [doc])).toHaveLength(1);
  });
});
