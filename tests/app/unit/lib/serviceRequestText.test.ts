import { describe, expect, it } from 'vitest';
import { buildServiceRequestText } from '../../../../app/src/lib/serviceRequestText';

const base = {
  category: 'pothole' as const,
  title: 'Pothole on Main St',
  lat: 40.123456,
  lon: -75.5,
  severity: 'high' as const,
  first_seen: '2026-12-01T10:00:00Z',
};

describe('buildServiceRequestText', () => {
  it('includes road, location, severity and first seen', () => {
    const text = buildServiceRequestText(base);
    expect(text).toContain('Road: Pothole on Main St');
    expect(text).toContain('Location: 40.12346, -75.50000');
    expect(text).toContain('Severity: high');
    expect(text).toContain('First seen: 2026-12-01');
  });

  it('skips missing fields', () => {
    const text = buildServiceRequestText({ ...base, title: ' ', severity: null, first_seen: 'bad' });
    expect(text).not.toContain('Road:');
    expect(text).not.toContain('Severity:');
    expect(text).not.toContain('First seen:');
  });
});
