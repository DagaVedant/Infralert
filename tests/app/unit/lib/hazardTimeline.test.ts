import { describe, expect, it } from 'vitest';
import { buildHazardTimeline } from '../../../../app/src/lib/hazardTimeline';

const base = { first_seen: '2026-01-05', confirmed_at: '2026-01-09' };

describe('buildHazardTimeline', () => {
  it('lists first seen and confirmed in order', () => {
    expect(buildHazardTimeline({ ...base, status_history: undefined })).toEqual([
      { kind: 'first_seen', at: '2026-01-05' },
      { kind: 'confirmed', at: '2026-01-09' },
    ]);
  });

  it('adds fixed and reopened from the stored status changes', () => {
    const timeline = buildHazardTimeline({
      ...base,
      status_history: [
        { from: 'confirmed', to: 'possibly_fixed', note: 'clean_passes', changed_at: '2026-02-01T10:00:00Z' },
        { from: 'possibly_fixed', to: 'confirmed', note: null, changed_at: '2026-03-01T10:00:00Z' },
        { from: 'confirmed', to: 'archived', note: 'fixed_vote', changed_at: '2026-04-01T10:00:00Z' },
      ],
    });
    expect(timeline.map((e) => e.kind)).toEqual([
      'first_seen',
      'confirmed',
      'fixed',
      'reopened',
      'fixed',
    ]);
  });

  it('ignores status changes that are not a fix or a reopen', () => {
    const timeline = buildHazardTimeline({
      ...base,
      status_history: [
        { from: 'possibly_fixed', to: 'archived', note: 'possibly_fixed_expired', changed_at: '2026-02-01T10:00:00Z' },
        { from: 'candidate', to: 'confirmed', note: null, changed_at: '2026-02-02T10:00:00Z' },
      ],
    });
    expect(timeline.map((e) => e.kind)).toEqual(['first_seen', 'confirmed']);
  });

  it('omits steps whose time is missing or not a date', () => {
    const timeline = buildHazardTimeline({
      first_seen: '',
      confirmed_at: null,
      status_history: [{ from: 'confirmed', to: 'possibly_fixed', note: null, changed_at: 'not a date' }],
    });
    expect(timeline).toEqual([]);
  });
});
