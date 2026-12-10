import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { ArcGauge } from '../components/ArcGauge';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { DetectionPhoto } from '../components/DetectionPhoto';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { SignPanel } from '../components/SignPanel';
import { Skeleton } from '../components/Skeleton';
import { getHazard, hazards } from '../data/mock';
import { photos } from '../data/photos';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { formatNumber, formatRelativeDate } from '../lib/format';
import { strings } from '../strings';

const PHOTO_LIST = Object.values(photos);

function photoForHazardId(id: string) {
  const index = hazards.findIndex((h) => h.id === id);
  const safe = index >= 0 ? index : 0;
  return PHOTO_LIST[safe % PHOTO_LIST.length];
}

export function HazardDetailScreen() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const state = useDemoState();
  const driving = params.get('mode') === 'driving' || state === 'driving';
  const navigate = useNavigate();
  const hazard = getHazard(id);
  const [voted, setVoted] = useState(false);

  const loading = isLoading(state);
  const empty = isEmpty(state) || (!loading && !hazard);
  const error = isError(state);
  const offline = isOffline(state);

  if (loading) {
    return (
      <div className="screen">
        <AppBar showBack />
        <div className="screen-scroll">
          <Skeleton rows={7} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen">
        <AppBar showBack title={strings.hazard.errorTitle} />
        <div className="screen-scroll">
          <EmptyState
            icon="error"
            title={strings.hazard.errorTitle}
            body={strings.hazard.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty || !hazard) {
    return (
      <div className="screen">
        <AppBar showBack />
        <div className="screen-scroll">
          <EmptyState
            icon="search_off"
            title={strings.hazard.emptyTitle}
            body={strings.hazard.emptyBody}
            actionLabel={strings.common.emptyAction}
            onAction={() => navigate('/map')}
          />
        </div>
      </div>
    );
  }

  const statusText =
    hazard.mine && hazard.status === 'candidate'
      ? strings.status.candidate
      : strings.status[hazard.status];

  const photo = photoForHazardId(hazard.id);
  const photoLabel = `pothole ${hazard.score_parts.model.toFixed(2)}`;

  return (
    <div className="screen">
      <AppBar
        showBack
        trailing={
          <button type="button" className="icon-btn" aria-label={strings.hazard.share}>
            <Icon name="share" />
          </button>
        }
      />
      <div className="screen-scroll">
        {offline ? (
          <Banner variant="offline">
            <strong>{strings.hazard.offlineTitle}</strong>
            <div>{strings.hazard.offlineBody}</div>
          </Banner>
        ) : null}

        <SignPanel
          title={hazard.title}
          subtitle={
            <>
              <strong>{strings.severity[hazard.severity]}</strong> severity,{' '}
              <strong>{statusText}</strong> status
            </>
          }
        />

        <div className="photo-frame">
          <DetectionPhoto photo={photo} label={photoLabel} />
        </div>

        <div className="score-block">
          <div className="score-block__head">
            <h3>{strings.hazard.scoreTitle}</h3>
            <span className="score-block__total">
              {strings.hazard.scoreTotal(formatNumber(hazard.score), '0.70')}
            </span>
          </div>
          <div className="score-list">
            <ArcGauge
              value={hazard.score_parts.model}
              label="Model"
              explanation={strings.hazard.scoreExpl.model}
            />
            <ArcGauge
              value={hazard.score_parts.crowd}
              label="Crowd"
              explanation={`${strings.hazard.scoreExpl.crowd}: ${hazard.trips}`}
            />
            <ArcGauge
              value={hazard.score_parts.shape}
              label="Shape match"
              explanation={strings.hazard.scoreExpl.shape}
            />
            <ArcGauge
              value={hazard.score_parts.recency}
              label="Recency"
              explanation={strings.hazard.scoreExpl.recency}
            />
          </div>
        </div>

        <Group>
          <Row
            title={strings.hazard.firstSeen}
            trailing={formatRelativeDate(hazard.first_seen)}
          />
          <Row title={strings.hazard.lastSeen} trailing={formatRelativeDate(hazard.last_seen)} />
          <Row
            title={strings.hazard.trips}
            trailing={strings.hazard.tripsValue(hazard.trips, hazard.devices)}
          />
          <Row
            title={strings.hazard.history}
            trailing={hazard.merge_history ?? hazard.status_note ?? '-'}
          />
        </Group>

        {voted ? (
          <p className="vote-success" role="status">
            {strings.hazard.voteRecorded}
          </p>
        ) : (
          <>
            <p className="vote-note">{driving ? strings.hazard.voteDriving : strings.hazard.voteNote}</p>
            <div className="vote-row">
              <Button
                variant="primary"
                size="sm"
                disabled={driving}
                onClick={() => setVoted(true)}
              >
                {strings.hazard.stillThere}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={driving}
                onClick={() => setVoted(true)}
              >
                {strings.hazard.fixed}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={driving}
                onClick={() => setVoted(true)}
              >
                {strings.hazard.notPothole}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
