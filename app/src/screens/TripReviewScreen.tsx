import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Icon } from '../components/Icon';
import { Segmented } from '../components/Segmented';
import { SignPanel } from '../components/SignPanel';
import { Skeleton } from '../components/Skeleton';
import { getTrip, TRIP_CLIP_DURATION_S } from '../data/mock';
import { photos } from '../data/photos';
import type { EventShape, Trip, TripEvent } from '../data/types';
import { isEmpty, isError, isLoading, isOffline, isLive, useDemoState } from '../lib/demoState';
import { getLocalTrip } from '../lib/localDriveTrips';
import { backendConfigured, simulatedData } from '../lib/backend';
import { shareSummary, type ShareResult } from '../lib/hazardShare';
import { deletePhoto } from '../lib/hazardPhotos';
import { buildIngestBody, uploadRoadSegments, uploadTrip } from '../lib/tripUpload';
import { ingestPasses } from '../lib/passes';
import { tripSegmentCells } from '../lib/roadSegments';
import { deleteTripClip, getTripClip } from '../lib/tripClips';
import { strings } from '../strings';
import { ClipPlayer } from './review/ClipPlayer';
import { DetectionExplain } from './review/DetectionExplain';
import { TripSummary } from './review/TripSummary';
import './TripReviewScreen.css';

const EVENT_PHOTOS = [photos.overpass, photos.dirtRoad, photos.lane] as const;
const DETECTION_AT_S = 9;

function shapeName(shape: EventShape): string {
  if (shape === 'pothole') return strings.category.pothole;
  if (shape === 'bump') return strings.tripReview.bump;
  return strings.tripReview.spike;
}

/** The camera model's own class name, in the language of the app when it is one of ours. */
function modelName(modelClass: string): string {
  return (strings.category as Record<string, string>)[modelClass]?.toLowerCase() ?? modelClass;
}

function eventPhotoLabel(event: TripEvent): string {
  if (event.model_class && event.model_conf != null) {
    return `${modelName(event.model_class)} ${event.model_conf.toFixed(2)}`;
  }
  return eventName(event);
}

function eventName(event: TripEvent): string {
  return event.category ? strings.category[event.category] : shapeName(event.shape);
}

function sensorsFor(event: TripEvent): string {
  if (event.kind === 'manual') return strings.tripReview.sensorsVoice;
  const cam = event.model_class !== null;
  const motion = event.imu_samples.length > 0;
  if (cam && motion) return strings.tripReview.sensorsBoth;
  if (cam) return strings.tripReview.sensorsCamera;
  return strings.tripReview.sensorsMotion;
}

export function TripReviewScreen() {
  const { id = 't1' } = useParams();
  const demo = useDemoState();
  const navigate = useNavigate();
  const demoMode = !isLive(demo);
  const [localTrip, setLocalTrip] = useState<Trip | null>(null);
  const [localTripLoading, setLocalTripLoading] = useState(!demoMode);
  const [localTripError, setLocalTripError] = useState(false);

  useEffect(() => {
    if (demoMode) {
      setLocalTripLoading(false);
      setLocalTripError(false);
      return;
    }
    setLocalTripLoading(true);
    setLocalTripError(false);
    try {
      setLocalTrip(getLocalTrip(id));
    } catch {
      setLocalTrip(null);
      setLocalTripError(true);
    } finally {
      setLocalTripLoading(false);
    }
  }, [demoMode, id]);

  const trip = demoMode
    ? getTrip(id)
    : localTrip ?? (!backendConfigured || simulatedData ? getTrip(id) : null);

  const loading = isLoading(demo) || (!demoMode && localTripLoading);
  const empty = isEmpty(demo) || (!loading && !trip);
  const error = isError(demo) || localTripError;
  const offline = isOffline(demo);

  const [keeps, setKeeps] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    trip?.events.forEach((e) => {
      init[e.id] = e.keep;
    });
    return init;
  });
  const [activeId, setActiveId] = useState(trip?.events[0]?.id ?? '');
  const [timeS, setTimeS] = useState(9);
  const [playing, setPlaying] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploaded, setUploaded] = useState(false);
  const [queuedUpload, setQueuedUpload] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [roadState, setRoadState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [shareResult, setShareResult] = useState<ShareResult | null>(null);
  const [storedClip, setStoredClip] = useState<Blob | null>(null);
  const [clipError, setClipError] = useState<string | null>(null);
  const [deletingClip, setDeletingClip] = useState(false);
  const handleClipError = useCallback(
    () => setClipError(strings.tripReview.clipPlaybackError),
    [],
  );

  const events = trip?.events ?? [];
  const active = events.find((e) => e.id === activeId) ?? events[0];
  const keptCount = useMemo(
    () => events.filter((e) => keeps[e.id]).length,
    [events, keeps],
  );
  const minutes = trip ? Math.max(1, Math.round(trip.duration_s / 60)) : 0;
  const isKept = (event: TripEvent) => Boolean(keeps[event.id]);
  // hazards driven over can be sent even when nothing was felt, which is how repairs are noticed
  const passCount = trip ? ingestPasses(trip, isKept).length : 0;
  const roadCellCount = trip ? tripSegmentCells(trip, isKept).length : 0;

  useEffect(() => {
    if (!trip) {
      setKeeps({});
      setActiveId('');
      return;
    }
    const initial: Record<string, boolean> = {};
    trip.events.forEach((event) => {
      initial[event.id] = event.keep;
    });
    setKeeps(initial);
    setActiveId(trip.events[0]?.id ?? '');
    setTimeS(9);
  }, [trip?.id]);

  useEffect(() => {
    if (!active) {
      setStoredClip(null);
      return;
    }
    let current = true;
    setStoredClip(null);
    setClipError(null);
    getTripClip(active.id)
      .then((clip) => {
        if (current) setStoredClip(clip);
      })
      .catch(() => {
        if (current) setClipError(strings.tripReview.clipLoadError);
      });
    return () => {
      current = false;
    };
  }, [active?.id]);

  if (loading) {
    return (
      <div className="screen">
        <AppBar showBack />
        <div className="screen-scroll">
          <Skeleton rows={8} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.tripReview.title} />
        <div className="screen-scroll">
          <EmptyState
            icon="error"
            title={strings.tripReview.errorTitle}
            body={localTripError ? strings.tripReview.localTripError : strings.tripReview.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty || !trip) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.tripReview.title} />
        <div className="screen-scroll">
          <EmptyState
            icon="videocam_off"
            title={trip ? strings.tripReview.emptyTitle : strings.tripReview.missingTitle}
            body={trip ? strings.tripReview.emptyBody : strings.tripReview.missingBody}
            actionLabel={strings.tripReview.emptyAction}
            onAction={() => navigate('/drive')}
          />
        </div>
      </div>
    );
  }

  // a discarded event keeps no video (#186)
  const discardClip = async (eventId: string) => {
    try {
      await deleteTripClip(eventId);
      if (eventId === active?.id) setStoredClip(null);
    } catch {
      setClipError(strings.tripReview.clipDeleteError);
    }
  };

  const upload = () => {
    if ((keptCount === 0 && passCount === 0) || uploading || uploaded) return;
    setUploading(true);
    setUploadError(null);
    if (demoMode || !trip) {
      window.setTimeout(() => {
        setUploading(false);
        setUploaded(true);
      }, 1100);
      return;
    }
    const kept = new Set(events.filter((e) => keeps[e.id]).map((e) => e.id));
    // Photos of events the person chose not to send never leave the phone.
    for (const event of events) if (!kept.has(event.id)) void deletePhoto(event.id);
    uploadTrip(buildIngestBody(trip, kept))
      .then((outcome) => {
        if (outcome.status === 'queued') setQueuedUpload(true);
        else setUploaded(true);
      })
      .catch((error: unknown) => {
        setUploadError(error instanceof Error ? error.message : strings.tripReview.uploadError);
      })
      .finally(() => setUploading(false));
  };

  const shareRoad = () => {
    if (!trip || roadState === 'sending') return;
    setRoadState('sending');
    uploadRoadSegments(trip, isKept)
      .then(() => setRoadState('sent'))
      .catch(() => setRoadState('error'));
  };

  const uploadBlock = (
    <>
      {uploadError ? <Banner variant="error">{uploadError}</Banner> : null}
      {!demoMode && (!backendConfigured || !localTrip) ? (
        <p className="review-privacy">{strings.tripReview.localOnly}</p>
      ) : queuedUpload ? (
        <p className="review-success" role="status">
          {keptCount === 0 ? strings.tripReview.passesQueued : strings.tripReview.queued(keptCount)}
        </p>
      ) : uploaded ? (
        <p className="review-success" role="status">
          {keptCount === 0 ? strings.tripReview.passesUploaded : strings.tripReview.uploaded(keptCount)}
        </p>
      ) : (
        <>
          <Button
            variant="primary"
            loading={uploading}
            disabled={keptCount === 0 && passCount === 0}
            onClick={upload}
          >
            <Icon name="cloud_upload" size={22} />
            {uploading
              ? strings.tripReview.uploading
              : keptCount === 0 && passCount > 0
                ? strings.tripReview.uploadPasses(passCount)
                : strings.tripReview.upload(keptCount)}
          </Button>
          {passCount > 0 ? <p className="review-privacy">{strings.tripReview.passesNote}</p> : null}
        </>
      )}
    </>
  );

  if (events.length === 0) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.tripReview.title} />
        <div className="screen-scroll">
          <TripSummary trip={trip} />
          {backendConfigured && localTrip && passCount > 0 ? uploadBlock : null}
          <EmptyState
            icon="videocam_off"
            title={strings.tripReview.emptyTitle}
            body={strings.tripReview.emptyBody}
            actionLabel={strings.tripReview.emptyAction}
            onAction={() => navigate('/drive')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <AppBar
        showBack
        trailing={
          <button
            type="button"
            className="icon-btn"
            aria-label={strings.tripReview.share}
            onClick={() => {
              const text = `${strings.tripReview.title}. ${strings.tripReview.subtitle(events.length, minutes)}`;
              void shareSummary(strings.tripReview.title, text).then(setShareResult);
            }}
          >
            <Icon name="share" />
          </button>
        }
      />
      <div className="screen-scroll">
        {offline ? (
          <Banner variant="offline">
            <strong>{strings.tripReview.offlineTitle}</strong>
            <div>{strings.tripReview.offlineBody}</div>
          </Banner>
        ) : null}

        {shareResult === 'copied' || shareResult === 'failed' ? (
          <Banner variant={shareResult === 'copied' ? 'info' : 'error'}>
            {shareResult === 'copied' ? strings.tripReview.shareCopied : strings.tripReview.shareFailed}
          </Banner>
        ) : null}

        <SignPanel
          title={strings.tripReview.title}
          subtitle={strings.tripReview.subtitle(events.length, minutes)}
        />

        <TripSummary trip={trip} />

        {active ? (
          <ClipPlayer
            samples={active.imu_samples}
            shape={active.shape}
            shapeText={
              active.model_class === 'crack' && active.peak_g === undefined ? strings.category.crack : undefined
            }
            clip={storedClip}
            illustrativePreview={demoMode || !localTrip}
            photo={
              EVENT_PHOTOS[
                Math.max(0, events.findIndex((e) => e.id === active.id)) % EVENT_PHOTOS.length
              ]
            }
            label={
              Math.abs(timeS - DETECTION_AT_S) <= 0.5 ? eventPhotoLabel(active) : undefined
            }
            durationS={TRIP_CLIP_DURATION_S}
            timeS={timeS}
            playing={playing}
            deletingClip={deletingClip}
            onTogglePlay={() => setPlaying((p) => !p)}
            onSeek={setTimeS}
            onDeleteClip={async () => {
              if (!active || deletingClip) return;
              setDeletingClip(true);
              setClipError(null);
              try {
                await deleteTripClip(active.id);
                setStoredClip(null);
              } catch {
                setClipError(strings.tripReview.clipDeleteError);
              } finally {
                setDeletingClip(false);
              }
            }}
            onClipError={handleClipError}
          />
        ) : null}
        {active && active.kind !== 'manual' ? (
          <DetectionExplain
            modelClass={active.model_class}
            modelConf={active.model_conf}
            box={active.detection_box}
            sizeBand={active.size_band}
          />
        ) : null}
        {clipError ? (
          <p className="review-clip-error" role="alert">
            {clipError}
          </p>
        ) : null}

        <Group heading={strings.tripReview.eventsHeading}>
          {events.map((event) => {
            const selected = keeps[event.id] ? 'keep' : 'discard';
            const isActive = event.id === active?.id;
            const meta = strings.tripReview.eventMeta(eventName(event), strings.severity[event.severity], sensorsFor(event));
            return (
              <div
                key={event.id}
                className={`review-event${isActive ? ' is-active' : ''}`}
              >
                <button
                  type="button"
                  className="review-event__text"
                  onClick={() => {
                    setActiveId(event.id);
                    setPlaying(false);
                    setTimeS(9);
                  }}
                >
                  {meta}
                </button>
                <Segmented
                  label={meta}
                  value={selected}
                  options={[
                    { value: 'keep', label: strings.tripReview.keep },
                    { value: 'discard', label: strings.tripReview.discard },
                  ]}
                  onChange={(v) => {
                    setKeeps((prev) => ({ ...prev, [event.id]: v === 'keep' }));
                    setActiveId(event.id);
                    if (v === 'discard') void discardClip(event.id);
                  }}
                />
              </div>
            );
          })}
        </Group>

        <Button
        variant="secondary"
        onClick={() => {
          const next: Record<string, boolean> = {};
          events.forEach((e) => {
            next[e.id] = true;
          });
          setKeeps(next);
        }}
        >
        {strings.tripReview.keepAll}
        </Button>

        <div className="review-footer">
        {roadState === 'error' ? <Banner variant="error">{strings.tripReview.roadShareError}</Banner> : null}
          {uploadBlock}
          {!demoMode && backendConfigured && localTrip && roadCellCount > 0 ? (
            roadState === 'sent' ? (
              <p className="review-success" role="status">
                {strings.tripReview.roadShared}
              </p>
            ) : (
              <>
                <Button variant="secondary" loading={roadState === 'sending'} onClick={shareRoad}>
                  <Icon name="route" size={22} />
                  {roadState === 'sending' ? strings.tripReview.roadSharing : strings.tripReview.roadShare}
                </Button>
                <p className="review-privacy">{strings.tripReview.roadPrivacy}</p>
              </>
            )
          ) : null}
          <p className="review-privacy">{strings.tripReview.privacy}</p>
        </div>
      </div>
    </div>
  );
}
