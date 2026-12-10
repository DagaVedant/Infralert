import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { DetectionPhoto } from '../components/DetectionPhoto';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { CategoryIcon } from '../components/HazardGlyph';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { photos } from '../data/photos';
import { hazards, ORIGIN, REPORT_DEMO_PIN, SUCCESS_REPORT_ID } from '../data/mock';
import type { Hazard, HazardCategory } from '../data/types';
import { backendConfigured, fetchHazards, submitReport } from '../lib/backend';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { strings } from '../strings';
import { LocationPicker } from './report/LocationPicker';
import './ReportScreen.css';

const NOTES_MAX = 500;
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

function haversineM(
  a: { lat: number; lon: number },
  b: { lat: number; lon: number },
): number {
  const toR = (d: number) => (d * Math.PI) / 180;
  const dLat = toR(b.lat - a.lat);
  const dLon = toR(b.lon - a.lon);
  const lat1 = toR(a.lat);
  const lat2 = toR(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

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
): Hazard | undefined {
  if (!category) return undefined;
  return candidates.find(
    (h) => h.category === category && haversineM({ lat, lon }, h) <= 25,
  );
}

export function ReportScreen() {
  const state = useDemoState();
  const navigate = useNavigate();
  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);
  const offline = isOffline(state);

  const [step, setStep] = useState(1);
  const [category, setCategory] = useState<HazardCategory | null>(null);
  const [lat, setLat] = useState(REPORT_DEMO_PIN.lat);
  const [lon, setLon] = useState(REPORT_DEMO_PIN.lon);
  const [approx, setApprox] = useState(false);
  const [locationConfirmed, setLocationConfirmed] = useState(!backendConfigured);
  const [locationError, setLocationError] = useState(false);
  const [hasPhoto, setHasPhoto] = useState(false);
  const [notes, setNotes] = useState('');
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
    if (!backendConfigured || state !== 'default') return;
    let active = true;
    setRemoteHazardError(false);
    fetchHazards().then((items) => {
      if (active) setRemoteHazards(items);
    }).catch(() => {
      if (active) setRemoteHazardError(true);
    });
    return () => {
      active = false;
    };
  }, [state, hazardRefresh]);

  const duplicate = useMemo(
    () => findDuplicate(
      backendConfigured && state === 'default' ? remoteHazards ?? [] : hazards,
      category,
      lat,
      lon,
    ),
    [category, lat, lon, remoteHazards, state],
  );

  useEffect(() => {
    if (phase !== 'form') return;
    if (!draftReady.current) {
      draftReady.current = true;
      return;
    }
    setDraftSaved(false);
    const t = window.setTimeout(() => setDraftSaved(true), 400);
    return () => window.clearTimeout(t);
  }, [category, lat, lon, hasPhoto, notes, phase]);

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
            title={strings.report.errorTitle}
            body={strings.report.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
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

  const canNext =
    (step === 1 && category !== null) ||
    (step === 2 && locationConfirmed) ||
    step === 3 ||
    (step === 4 && (!duplicate || dupChoice !== null));

  const submit = async () => {
    setSubmitError(null);
    if (offline) {
      setPhase('queued');
      return;
    }
    if (backendConfigured && category) {
      setSubmitting(true);
      try {
        const result = await submitReport({
          category,
          lat,
          lon,
          approxLocation: approx,
          notes: notes.trim(),
          ...(duplicate && dupChoice === 'same' ? { sameAsHazardId: Number(duplicate.id) } : {}),
          ...(duplicate && dupChoice === 'new' ? { recurrenceOf: Number(duplicate.id) } : {}),
        });
        setReportId(result.reportId);
        setPhase('success');
      } catch (error) {
        setSubmitError(error instanceof Error ? error.message : strings.report.submitError);
      } finally {
        setSubmitting(false);
      }
      return;
    }
    setPhase('success');
  };

  const useMyLocation = () => {
    if (!backendConfigured || state !== 'default') {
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
      <div className="screen-scroll">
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
          </>
        ) : null}

        {step === 3 ? (
          <>
            <h2 className="report-step-heading">{strings.report.photoHeading}</h2>
            {backendConfigured ? (
              <p className="report-privacy">{strings.report.livePhotoUnavailable}</p>
            ) : (
              <>
                <div className="report-photo-row">
                  <Button variant="secondary" size="sm" onClick={() => setHasPhoto(true)}>
                    {strings.report.addCamera}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => setHasPhoto(true)}>
                    {strings.report.addLibrary}
                  </Button>
                </div>
                {hasPhoto ? (
                  <div className="report-photo-preview">
                    <DetectionPhoto photo={photos.patch} />
                    <Button variant="plain" size="sm" onClick={() => setHasPhoto(false)}>
                      Remove photo
                    </Button>
                  </div>
                ) : null}
              </>
            )}
            {!backendConfigured ? <p className="report-privacy">{strings.report.photoPrivacy}</p> : null}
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
                title={strings.report.reviewPhoto}
                trailing={
                  hasPhoto ? strings.report.reviewPhotoYes : strings.report.reviewPhotoNo
                }
              />
              <Row
                title={strings.report.reviewNotes}
                trailing={notes.trim() ? notes.trim() : strings.report.reviewNotesEmpty}
              />
            </Group>
            <p className="report-dest">{strings.report.destinationLine}</p>
            {duplicate ? (
              <div className="report-actions">
                <Banner variant="info">
                  <strong>{strings.report.duplicateTitle}</strong>
                  <div>{strings.report.duplicateBody(duplicate.title)}</div>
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
            {backendConfigured && state === 'default' && remoteHazardError ? (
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
            {backendConfigured && state === 'default' && remoteHazards === null && !remoteHazardError ? (
              <p role="status">{strings.report.duplicateCheckLoading}</p>
            ) : null}
          </>
        ) : null}

        <div className="report-actions">
          {submitError ? <Banner variant="error">{submitError}</Banner> : null}
          <div className="report-actions__row">
            {step > 1 ? (
              <Button variant="secondary" onClick={() => setStep((s) => s - 1)}>
                {strings.report.back}
              </Button>
            ) : null}
            {step < STEPS ? (
              <Button
                variant="primary"
                disabled={!canNext}
                onClick={() => setStep((s) => s + 1)}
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
