import { useMemo, useState } from 'react';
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
import type { EventShape, TripEvent } from '../data/types';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { strings } from '../strings';
import { ClipPlayer } from './review/ClipPlayer';
import './TripReviewScreen.css';

const EVENT_PHOTOS = [photos.overpass, photos.dirtRoad, photos.lane] as const;
const DETECTION_AT_S = 9;

function shapeName(shape: EventShape): string {
  if (shape === 'pothole') return strings.category.pothole;
  if (shape === 'bump') return 'Bump';
  return 'Spike';
}

function eventPhotoLabel(event: TripEvent): string {
  if (event.model_class && event.model_conf != null) {
    return `${event.model_class} ${event.model_conf.toFixed(2)}`;
  }
  if (event.shape === 'pothole') return 'pothole 0.82';
  return event.shape;
}

function sensorsFor(event: TripEvent): string {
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
  const trip = getTrip(id) ?? getTrip('t1');

  const loading = isLoading(demo);
  const empty = isEmpty(demo) || (!loading && !trip);
  const error = isError(demo);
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

  const events = trip?.events ?? [];
  const active = events.find((e) => e.id === activeId) ?? events[0];
  const keptCount = useMemo(
    () => events.filter((e) => keeps[e.id]).length,
    [events, keeps],
  );
  const minutes = trip ? Math.max(1, Math.round(trip.duration_s / 60)) : 0;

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
            body={strings.tripReview.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty || !trip || events.length === 0) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.tripReview.title} />
        <div className="screen-scroll">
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

  const upload = () => {
    if (keptCount === 0 || uploading || uploaded) return;
    setUploading(true);
    window.setTimeout(() => {
      setUploading(false);
      setUploaded(true);
    }, 1100);
  };

  return (
    <div className="screen">
      <AppBar
        showBack
        trailing={
          <button type="button" className="icon-btn" aria-label={strings.tripReview.share}>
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

        <SignPanel
          title={strings.tripReview.title}
          subtitle={strings.tripReview.subtitle(events.length, minutes)}
        />

        {active ? (
          <ClipPlayer
            samples={active.imu_samples}
            shape={active.shape}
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
            onTogglePlay={() => setPlaying((p) => !p)}
            onSeek={setTimeS}
          />
        ) : null}

        <Group heading={strings.tripReview.eventsHeading}>
          {events.map((event) => {
            const selected = keeps[event.id] ? 'keep' : 'discard';
            const isActive = event.id === active?.id;
            return (
              <div
                key={event.id}
                className={`review-event${isActive ? ' is-active' : ''}`}
                role="listitem"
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
                  {strings.tripReview.eventMeta(
                    shapeName(event.shape),
                    strings.severity[event.severity],
                    sensorsFor(event),
                  )}
                </button>
                <Segmented
                  label={strings.tripReview.eventMeta(
                    shapeName(event.shape),
                    strings.severity[event.severity],
                    sensorsFor(event),
                  )}
                  value={selected}
                  options={[
                    { value: 'keep', label: strings.tripReview.keep },
                    { value: 'discard', label: strings.tripReview.discard },
                  ]}
                  onChange={(v) => {
                    setKeeps((prev) => ({ ...prev, [event.id]: v === 'keep' }));
                    setActiveId(event.id);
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
          {uploaded ? (
            <p className="review-success" role="status">
              {strings.tripReview.uploaded(keptCount)}
            </p>
          ) : (
            <Button
              variant="primary"
              loading={uploading}
              disabled={keptCount === 0}
              onClick={upload}
            >
              <Icon name="cloud_upload" size={22} />
              {uploading ? strings.tripReview.uploading : strings.tripReview.upload(keptCount)}
            </Button>
          )}
          <p className="review-privacy">{strings.tripReview.privacy}</p>
        </div>
      </div>
    </div>
  );
}
