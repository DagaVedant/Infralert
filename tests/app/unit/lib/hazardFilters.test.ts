// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { hazardBadgeSvg } from '../../../../app/src/components/hazardIcons';
import { hazards } from '../../../../app/src/data/mock';
import { strings } from '../../../../app/src/strings';
import { activeFilterCount, filterHazards, getHazardFilters, NO_FILTERS, RECENCY_CHIPS, saveHazardFilters, SEVERITY_CHIPS, STATUS_CHIPS, TYPE_CHIPS } from '../../../../app/src/lib/hazardFilters';
import { byDistance, minutesAgo, withDistances } from '../../../../app/src/lib/useHazards';

describe('hazard filters', () => {
  it('filters by type and severity together', () => {
    const result = filterHazards(hazards, { ...NO_FILTERS, category: 'pothole', severity: 'high' });
    expect(result.length).toBeGreaterThan(0);
    expect(result.every((h) => h.category === 'pothole' && h.severity === 'high')).toBe(true);
    expect(filterHazards(hazards, NO_FILTERS)).toHaveLength(hazards.length);
  });

  it('has a chip for every hazard type', () => {
    expect(TYPE_CHIPS.map(([, value]) => value).sort()).toEqual(['all', ...Object.keys(strings.category)].sort());
  });

  it('names the choice that shows everything after what it does', () => {
    const all = [TYPE_CHIPS, SEVERITY_CHIPS, STATUS_CHIPS, RECENCY_CHIPS].map(([first]) => first![2]);
    const headings = [strings.list.filterCategory, strings.list.filterSeverity, strings.list.filterStatus, strings.list.filterRecency];
    expect(all.filter((text) => headings.includes(text))).toEqual([]);
  });

  it('drops hazards not seen within the recency window', () => {
    const now = new Date(hazards[0]!.last_seen).getTime() + 8 * 86_400_000;
    const ids = filterHazards(hazards, { ...NO_FILTERS, recency: '7d' }, now).map((h) => h.id);
    expect(ids).not.toContain(hazards[0]!.id);
  });

  it('counts active filters and keeps them for the map and the list', () => {
    const filters = { ...NO_FILTERS, category: 'crack' as const, severity: 'low' as const };
    expect(activeFilterCount(filters)).toBe(2);
    saveHazardFilters(filters);
    expect(getHazardFilters()).toEqual(filters);
  });
});

describe('distance from the phone', () => {
  it('fills and sorts by real distance', () => {
    const here = { lat: hazards[2]!.lat, lon: hazards[2]!.lon };
    const sorted = withDistances(hazards, here).sort(byDistance);
    expect(sorted[0]!.id).toBe(hazards[2]!.id);
    expect(sorted[0]!.distance_m).toBe(0);
  });

  it('keeps the given distances when the location is unknown', () => {
    expect(withDistances(hazards, null)).toBe(hazards);
    expect(minutesAgo(new Date(Date.now() - 5 * 60_000).toISOString())).toBe(5);
  });
});

describe('map markers', () => {
  it('fills confirmed hazards and leaves the rest hollow', () => {
    expect(hazardBadgeSvg('pothole', 'confirmed', 'high')).toContain('data-fill="filled"');
    expect(hazardBadgeSvg('pothole', 'candidate', 'high')).toContain('data-fill="hollow"');
    expect(hazardBadgeSvg('pothole', 'candidate', 'high')).toContain('stroke-dasharray');
    expect(hazardBadgeSvg('pothole', 'possibly_fixed', 'medium')).toContain('data-fill="hollow"');
  });
});
