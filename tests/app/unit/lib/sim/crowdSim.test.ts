import { describe, expect, it } from 'vitest';
import { demoRoute } from '../../../../../app/src/data/mock';
import { CrowdSim } from '../../../../../app/src/lib/sim/crowdSim';

const START = Date.parse('2026-12-01T10:00:00Z');

function run(seed: number, vehicles: number, minutes: number) {
  const sim = new CrowdSim({ seed, vehiclesPerRoute: vehicles, route: demoRoute, startMs: START });
  sim.advance(minutes * 60);
  return sim;
}

describe('crowd demo simulator', () => {
  it('confirms the real potholes through the production scoring code', () => {
    const sim = run(42, 3, 3);
    const confirmed = sim.hazards.filter((h) => h.status === 'confirmed');
    expect(confirmed.some((h) => h.category === 'pothole')).toBe(true);
    expect(sim.tally.confirmed).toBeGreaterThan(0);
    expect(sim.log.some((entry) => entry.text.includes('new spot waiting for more trips'))).toBe(true);
  });

  it('never confirms a rock, a bump or a weak false detection', () => {
    const sim = run(7, 4, 15);
    for (const hazard of sim.hazards.filter((h) => h.status !== 'candidate')) {
      expect(hazard.events.some((e) => e.shape === 'pothole' || e.modelClass === 'crack')).toBe(true);
    }
    expect(sim.tally.bumps).toBeGreaterThan(0);
    const bumpHazards = sim.hazards.filter((h) => h.events.every((e) => e.shape === 'bump'));
    expect(bumpHazards).toHaveLength(0);
  });

  it('calls a repaired pothole possibly fixed after 5 clean passes from 5 vehicles', () => {
    const sim = run(42, 6, 12);
    expect(sim.log.some((entry) => entry.text.startsWith('Crew repaired a pothole'))).toBe(true);
    expect(sim.tally.possiblyFixed).toBeGreaterThan(0);
    expect(sim.hazards.some((h) => h.status === 'possibly_fixed')).toBe(true);
  });

  it('gives the same run for the same seed', () => {
    const a = run(11, 3, 4);
    const b = run(11, 3, 4);
    expect(a.tally).toEqual(b.tally);
    expect(a.hazards.map((h) => [h.id, h.status, h.trips])).toEqual(b.hazards.map((h) => [h.id, h.status, h.trips]));
  });
});
