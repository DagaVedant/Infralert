import { Group } from '../../components/Group';
import { Row } from '../../components/Row';
import type { Trip } from '../../data/types';
import { formatRouteDistance } from '../../lib/navigation/format';
import { getSettings } from '../../lib/settings';
import { smoothnessFromTrip, type SmoothnessScore } from '../../lib/smoothness';
import { tripSummaryStrings } from './TripSummary.strings';
import './TripSummary.css';

function formatDistance(distanceM: number | null): string {
  if (distanceM === null || !Number.isFinite(distanceM)) return tripSummaryStrings.distanceMissing;
  if (getSettings().distanceUnit === 'imperial') return formatRouteDistance(distanceM);
  if (distanceM === 0) return tripSummaryStrings.distanceZero;
  if (distanceM < 1000) {
    if (distanceM < 10) {
      const rounded = Math.round(distanceM * 10) / 10;
      if (!Number.isFinite(rounded)) return tripSummaryStrings.distanceMissing;
      const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
      return `${text} m`;
    }
    return `${Math.round(distanceM)} m`;
  }
  const km = Math.round((distanceM / 1000) * 10) / 10;
  if (!Number.isFinite(km)) return tripSummaryStrings.distanceMissing;
  const text = Number.isInteger(km) ? String(km) : km.toFixed(1);
  return `${text} km`;
}

function formatCount(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 10) / 10;
  if (!Number.isFinite(rounded)) return '0';
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatScore(score: number | null): string | null {
  if (score === null || !Number.isFinite(score)) return null;
  const rounded = Math.round(Math.min(100, Math.max(0, score)) * 10) / 10;
  if (!Number.isFinite(rounded)) return null;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function TripSummary({ trip }: { trip: Trip }) {
  const result: SmoothnessScore = smoothnessFromTrip(trip);
  const scoreText = formatScore(result.score);

  return (
    <div className="trip-summary">
      <Group heading={tripSummaryStrings.heading}>
        <Row title={tripSummaryStrings.distance} trailing={formatDistance(result.distanceM)} />
        <Row title={tripSummaryStrings.hazardsPassed} trailing={formatCount(result.hazardsPassed)} />
        <Row title={tripSummaryStrings.hardHits} trailing={formatCount(result.hardHits)} />
        <Row
          title={tripSummaryStrings.score}
          subtitle={scoreText === null ? tripSummaryStrings.scoreNeedsDistance : undefined}
          trailing={
            scoreText === null ? undefined : <span className="trip-summary__score">{scoreText}</span>
          }
        />
      </Group>
      <p className="trip-summary__formula">{tripSummaryStrings.formula}</p>
    </div>
  );
}
