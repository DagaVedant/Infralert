import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { CategoryIcon } from '../components/HazardGlyph';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { hazards, ORIGIN, REPORT_DEMO_PIN, SUCCESS_REPORT_ID } from '../data/mock';
import type { Hazard, HazardCategory } from '../data/types';
import { backendConfigured, submitReport } from '../lib/backend';
import { formatAccuracy, formatDistance } from '../lib/format';
import { haversineM } from '../lib/geo';
import { fetchHazardsCached } from '../lib/hazardCache';
import { isEmpty, isError, isLoading, isOffline, useDemoState, isLive } from '../lib/demoState';
import {
  clearReportDraft,
  enqueueReport,
  isConnectionError,
  loadReportDraft,
  recordSentReport,
  saveReportDraft,
  type ReportPayload,
} from '../lib/reportQueue';
import type { Move } from '../lib/motion';
import { strings } from '../strings';
import { LocationPicker } from './report/LocationPicker';
import './ReportScreen.css';

const NOTES_MAX = 500;
const DUPLICATE_RADIUS_M = 25;
const STEPS = 4;
const CATEGORIES: HazardCategory[] = [
  'pothole',
  'crack',
  'debris',
  'signal',
  'animal',
  'other',
];

type DupChoice = 'same' | 'new' | null;

function categoryIcon(category: HazardCategory) {
  return (
    <span className="report-category-icon">
      <CategoryIcon category={category} />
    </span>
  );
}

function findDuplicate(
  candidates: Hazard[],
  category: HazardCategory | null,
  lat: number,
  lon: number,
): (Hazard & { distance_m: number }) | undefined {
  if (!category) return undefined;
  // the closest open hazard of the same type, so the user sees the one they most likely mean
  return candidates
    .filter((h) => h.category === category && h.status !== 'dismissed' && h.status !== 'archived')
    .map((h) => ({ ...h, distance_m: Math.round(haversineM({ lat, lon }, h)) }))
    .filter((h) => h.distance_m <= DUPLICATE_RADIUS_M)
    .sort((a, b) => a.distance_m - b.distance_m)[0];
}

export function ReportScreen() {
  const state = useDemoState();
  const live = isLive(state);
  const backendUnavailable = live && !backendConfigured;
  const navigate = useNavigate();
  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state) || backendUnavailable;
  const offline = isOffline(state);

  const [step, setStep] = useState(1);
  const [move, setMove] = useState<Move>('tab');
  const goTo = (next: number) => {
    setMove(next > step ? 'forward' : 'back');
    setStep(next);
  };
  const [draft] = useState(loadReportDraft);
  const [category, setCategory] = useState<HazardCategory | null>(draft?.category ?? null);
  const [lat, setLat] = useState(draft?.lat ?? REPORT_DEMO_PIN.lat);
  const [lon, setLon] = useState(draft?.lon ?? REPORT_DEMO_PIN.lon);
  const [approx, setApprox] = useState(draft?.approx ?? false);
  const [locationConfirmed, setLocationConfirmed] = useState(!backendConfigured);
  const [locationError, setLocationError] = useState(false);
  const [notes, setNotes] = useState(draft?.notes ?? '');
  const [draftSaved, setDraftSaved] = useState(false);
  const [dupChoice, setDupChoice] = useState<DupChoice>(null);
  const [phase, setPhase] = useState<'form' | 'success' | 'queued'>('form');
  const [reportId, setReportId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [remoteHazards, setRemoteHazards] = useState<Hazard[] | null>(null);
  const [remoteHazardError, setRemoteHazardError] = useState(false);
  const [hazardRefresh, setHazardRefresh] = useState(0);
  const draftReady = useRef(false);

  useEffect(() => {
    if (!backendConfigured || !live) return;
    let active = true;
    setRemoteHazardError(false);
    // the cached list still finds nearby hazards when offline
    fetchHazardsCached().then(({ hazards: items }) => {
      if (active) setRemoteHazards(items);
    }).catch(() => {
      if (active) setRemoteHazardError(true);
    });
    return () => {
      active = false;
    };
  }, [live, hazardRefresh]);

  const duplicate = useMemo(
    () => findDuplicate(
      backendConfigured && live ? remoteHazards ?? [] : hazards,
      category,
      lat,
      lon,
    ),
    [category, lat, lon, remoteHazards, live],
  );

  useEffect(() => {
    if (phase !== 'form') return;
    if (!draftReady.current) {
      draftReady.current = true;
      return;
    }
    setDraftSaved(false);
    const t = window.setTimeout(() => {
      saveReportDraft({ category, lat, lon, approx, notes });
      setDraftSaved(true);
    }, 400);
    return () => window.clearTimeout(t);
  }, [category, lat, lon, approx, notes, phase]);

  if (loading) {
    return (
      <div className="screen">
        <AppBar title={strings.report.title} centerTitle />
        <div className="screen-scroll">
          <Skeleton rows={6} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <AppBar title={strings.report.title} centerTitle />
        <div className="screen-scroll">
          <EmptyState
            icon="error"
            title={backendUnavailable ? strings.common.backendUnavailableTitle : strings.report.errorTitle}
            body={backendUnavailable ? strings.common.backendUnavailableBody : strings.report.errorBody}
            actionLabel={backendUnavailable ? strings.common.openDemo : strings.common.retry}
            onAction={() => backendUnavailable ? navigate('/demo') : navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty) {
    return (
      <div className="screen">
        <AppBar title={strings.report.title} centerTitle />
        <div className="screen-scroll">
          <EmptyState
            icon="add_location"
            title={strings.report.emptyTitle}
            body={strings.report.emptyBody}
            actionLabel={strings.report.emptyAction}
            onAction={() => navigate('/report')}
          />
        </div>
      </div>
    );
  }

  if (phase === 'success' || phase === 'queued') {
    const queued = phase === 'queued';
    return (
      <div className="screen">
        <AppBar title={strings.report.title} centerTitle />
        <div className="screen-scroll">
          <div className="report-success">
            {!queued ? <Icon name="check_circle" filled size={56} className="report-success__check" /> : null}
            <h2 className="report-success__id">
              {queued ? strings.report.queuedTitle : strings.report.successTitle}
            </h2>
            {!queued ? (
              <p role="status">{strings.report.successId(reportId ?? SUCCESS_REPORT_ID)}</p>
            ) : null}
            <p>{queued ? strings.report.queuedBody : strings.report.successBody}</p>
            <Button variant="primary" onClick={() => navigate('/reports')}>
              {strings.report.openMyReports}
            </Button>
            <Button variant="secondary" onClick={() => navigate('/map')}>
              {strings.report.openMap}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  // wait for the nearby hazards, or a duplicate could be shown only after this step is over
  const checkingNearby = backendConfigured && live && remoteHazards === null && !remoteHazardError;
  const canNext =
    (step === 1 && category !== null) ||
    (step === 2 && locationConfirmed && !checkingNearby && (!duplicate || dupChoice !== null)) ||
    step === 3 ||
    step === 4;

  const buildPayload = (): ReportPayload | null => {
    if (!category) return null;
    return {
      category,
      lat,
      lon,
      approxLocation: approx,
      notes: notes.trim(),
      ...(duplicate && dupChoice === 'same' ? { sameAsHazardId: Number(duplicate.id) } : {}),
      ...(duplicate && dupChoice === 'new' ? { recurrenceOf: Number(duplicate.id) } : {}),
    };
  };

  const submit = async () => {
    setSubmitError(null);
    const payload = buildPayload();
    if (!payload) return;
    const queue = () => {
      enqueueReport(payload);
      clearReportDraft();
      setPhase('queued');
    };
    if (offline || (live && !navigator.onLine)) {
      queue();
      return;
    }
    if (backendConfigured) {
      setSubmitting(true);
      const withId = { ...payload, clientId: crypto.randomUUID() };
      try {
        const result = await submitReport(withId);
        recordSentReport({ reportId: result.reportId, category: withId.category, notes: withId.notes });
        clearReportDraft();
        setReportId(result.reportId);
        setPhase('success');
      } catch (error) {
        if (isConnectionError(error)) {
          // the connection dropped: keep the same id so a late arrival is not stored twice
          enqueueReport(withId);
          clearReportDraft();
          setPhase('queued');
        } else {
          setSubmitError(error instanceof Error ? error.message : strings.report.submitError);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }
    clearReportDraft();
    setPhase('success');
  };

  const useMyLocation = () => {
    if (!backendConfigured || !live) {
      setLat(ORIGIN.lat);
      setLon(ORIGIN.lon);
      setApprox(false);
      setLocationConfirmed(true);
      setLocationError(false);
      setDupChoice(null);
      return;
    }
    if (!navigator.geolocation) {
      setLocationError(true);
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLat(coords.latitude);
        setLon(coords.longitude);
        setApprox(coords.accuracy > 25);
        setLocationConfirmed(true);
        setLocationError(false);
        setDupChoice(null);
      },
      () => setLocationError(true),
      { enableHighAccuracy: true, maximumAge: 30_000, timeout: 10_000 },
    );
  };

  return (
    <div className="screen">
      <AppBar
        title={strings.report.title}
        centerTitle
        trailing={
          draftSaved ? (
            <span className="report-draft" role="status">
              {strings.report.draftSaved}
            </span>
          ) : undefined
        }
      />
      <div className="screen-scroll" data-move={move}>
        {offline ? <Banner variant="offline">{strings.report.offlineBanner}</Banner> : null}

        <p className="report-step">{strings.report.stepOf(step, STEPS)}</p>

        {step === 1 ? (
          <>
            <h2 className="report-step-heading">{strings.report.categoriesHeading}</h2>
            <Group>
              {CATEGORIES.map((c) => (
                <Row
                  key={c}
                  leading={categoryIcon(c)}
                  title={strings.report.categoryLabels[c]}
                  trailing={
                    category === c ? <Icon name="check" size={20} /> : undefined
                  }
                  onClick={() => {
                    setCategory(c);
                    setDupChoice(null);
                  }}
                />
              ))}
            </Group>
          </>
        ) : null}

        {step === 2 ? (
          <>
            <h2 className="report-step-heading">{strings.report.locationHeading}</h2>
            {backendConfigured && !locationConfirmed ? (
              <p className="report-privacy">{strings.report.locationMustBeConfirmed}</p>
            ) : null}
            {approx ? <p className="report-approx">{strings.report.approximate}</p> : null}
            <LocationPicker
              lat={lat}
              lon={lon}
              onMove={(nextLat, nextLon) => {
                setLat(nextLat);
                setLon(nextLon);
                setApprox(true);
                setLocationConfirmed(true);
                setLocationError(false);
                setDupChoice(null);
              }}
            />
            <Button
              variant="secondary"
              onClick={useMyLocation}
            >
              {strings.report.useMyLocation}
            </Button>
            {locationError ? <Banner variant="error">{strings.report.locationError}</Banner> : null}
            {duplicate && locationConfirmed ? (
              <div className="report-actions">
                <Banner variant="info">
                  <strong>{strings.report.duplicateTitle}</strong>
                  <div>{strings.report.duplicateBody(duplicate.title, formatAccuracy(DUPLICATE_RADIUS_M))}</div>
                  <div>{strings.report.duplicateDistance(formatDistance(duplicate.distance_m))}</div>
                </Banner>
                <Segmented
                  label={strings.report.duplicateTitle}
                  value={dupChoice ?? ''}
                  options={[
                    { value: 'same', label: strings.report.sameHazard },
                    { value: 'new', label: strings.report.newOrWorse },
                  ]}
                  onChange={(v) => setDupChoice(v as DupChoice)}
                />
              </div>
            ) : null}
            {locationConfirmed && backendConfigured && live && remoteHazardError ? (
              <Banner
                variant="error"
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setRemoteHazards(null);
                      setHazardRefresh((value) => value + 1);
                    }}
                  >
                    {strings.common.retry}
                  </Button>
                }
              >
                <strong>{strings.report.duplicateCheckFailed}</strong>
                <div>{strings.report.duplicateCheckFailedBody}</div>
              </Banner>
            ) : null}
            {locationConfirmed && checkingNearby ? (
              <p role="status">{strings.report.duplicateCheckLoading}</p>
            ) : null}
          </>
        ) : null}

        {step === 3 ? (
          <>
            <h2 className="report-step-heading">{strings.report.notesHeading}</h2>
            <div className="report-notes">
              <label htmlFor="report-notes">{strings.report.notesLabel}</label>
              <textarea
                id="report-notes"
                value={notes}
                maxLength={NOTES_MAX}
                placeholder={strings.report.notesPlaceholder}
                onChange={(e) => setNotes(e.target.value.slice(0, NOTES_MAX))}
              />
              <span className="report-notes__count">
                {strings.report.notesCount(notes.length, NOTES_MAX)}
              </span>
            </div>
          </>
        ) : null}

        {step === 4 ? (
          <>
            <h2 className="report-step-heading">{strings.report.reviewHeading}</h2>
            <Group>
              <Row
                title={strings.report.reviewCategory}
                trailing={
                  category ? strings.report.categoryLabels[category] : '-'
                }
              />
              <Row
                title={strings.report.reviewLocation}
                trailing={
                  approx
                    ? strings.report.approximate
                    : `${lat.toFixed(5)}, ${lon.toFixed(5)}`
                }
              />
              <Row
                title={strings.report.reviewNotes}
                trailing={notes.trim() ? notes.trim() : strings.report.reviewNotesEmpty}
              />
            </Group>
            <p className="report-dest">{strings.report.destinationLine}</p>
            {duplicate && dupChoice ? (
              <p className="report-dest">
                {dupChoice === 'same' ? strings.report.reviewSame(duplicate.title) : strings.report.reviewNewOrWorse}
              </p>
            ) : null}
          </>
        ) : null}

        <div className="report-actions">
          {submitError ? <Banner variant="error">{submitError}</Banner> : null}
          <div className="report-actions__row">
            {step > 1 ? (
              <Button variant="secondary" onClick={() => goTo(step - 1)}>
                {strings.report.back}
              </Button>
            ) : null}
            {step < STEPS ? (
              <Button
                variant="primary"
                disabled={!canNext}
                onClick={() => goTo(step + 1)}
              >
                {strings.report.next}
              </Button>
            ) : (
              <Button variant="primary" disabled={!canNext} loading={submitting} onClick={() => void submit()}>
                {strings.report.submit}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
