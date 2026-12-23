import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { ArcGauge } from '../components/ArcGauge';
import { Banner } from '../components/Banner';
import { SampleNote } from '../components/SampleNote';
import { Button } from '../components/Button';
import { DetectionPhoto } from '../components/DetectionPhoto';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { SignPanel } from '../components/SignPanel';
import { Skeleton } from '../components/Skeleton';
import { areaSample, isAreaSample } from '../data/areaSamples';
import { getHazard, hazards } from '../data/mock';
import type { Hazard } from '../data/types';
import { photos } from '../data/photos';
import { backendConfigured, fetchHazard, submitVote } from '../lib/backend';
import { isEmpty, isError, isLoading, isOffline, useDemoState, isLive } from '../lib/demoState';
import { formatNumber, formatRelativeDate } from '../lib/format';
import { hazardShareUrl, shareHazardLink, type ShareResult } from '../lib/hazardShare';
import { buildHazardTimeline, formatTimelineDate, type TimelineKind } from '../lib/hazardTimeline';
import { buildServiceRequestText, copyText } from '../lib/serviceRequestText';
import { loadHazardCache } from '../lib/hazardCache';
import { getTodaysVote, saveVote, voteErrorMessage, voteLabel, type VoteChoice } from '../lib/votes';
import { severityLabel, strings } from '../strings';

const PHOTO_LIST = Object.values(photos);

const TIMELINE_LABELS: Record<TimelineKind, string> = {
  first_seen: strings.hazard.timelineFirstSeen,
  confirmed: strings.hazard.timelineConfirmed,
  fixed: strings.hazard.timelineFixed,
  reopened: strings.hazard.timelineReopened,
};

function photoForHazardId(id: string) {
  const index = hazards.findIndex((h) => h.id === id);
  const safe = index >= 0 ? index : 0;
  return PHOTO_LIST[safe % PHOTO_LIST.length];
}

export function HazardDetailScreen() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const state = useDemoState();
  // a sample for another area lives on the phone, so nothing is asked or sent for it
  const live = isLive(state) && backendConfigured && !isAreaSample(id);
  const driving = params.get('mode') === 'driving' || state === 'driving';
  const navigate = useNavigate();
  const [remoteHazard, setRemoteHazard] = useState<Hazard | null>(null);
  const [remoteError, setRemoteError] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [voted, setVoted] = useState<VoteChoice | null>(() => getTodaysVote(id));
  const [voteError, setVoteError] = useState<string | null>(null);
  const [votePending, setVotePending] = useState(false);
  const [requestCopied, setRequestCopied] = useState<boolean | null>(null);
  const [shareResult, setShareResult] = useState<ShareResult | null>(null);
  const activeId = useRef(id);
  activeId.current = id;

  useEffect(() => {
    if (!live) return;
    let active = true;
    setRemoteHazard(null);
    setRemoteError(false);
    setFromCache(false);
    setVoted(getTodaysVote(id));
    setVoteError(null);
    setVotePending(false);
    setRequestCopied(null);
    fetchHazard(id).then((item) => {
      if (active) setRemoteHazard(item);
    }).catch(() => {
      if (!active) return;
      // offline: show what the map last saved for this hazard
      const cached = loadHazardCache()?.hazards.find((h) => h.id === id);
      if (cached) {
        setRemoteHazard(cached);
        setFromCache(true);
      } else {
        setRemoteError(true);
      }
    });
    return () => {
      active = false;
    };
  }, [id, live]);

  const loading = isLoading(state) ||
    (live && remoteHazard === null && !remoteError);
  const error = isError(state) || remoteError;
  const hazard = live ? remoteHazard : getHazard(id) ?? areaSample(id);
  const empty = isEmpty(state) || (!loading && !hazard);
  const offline = isOffline(state) || fromCache;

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

  const photo = live ? null : photoForHazardId(hazard.id);
  const timeline = buildHazardTimeline(hazard);
  const photoLabel = `${strings.category[hazard.category].toLowerCase()} ${hazard.score_parts.model.toFixed(2)}`;

  const vote = async (choice: VoteChoice) => {
    const voteId = id;
    setVotePending(true);
    setVoteError(null);
    try {
      if (live) {
        const updated = await submitVote(Number(hazard.id), choice);
        if (activeId.current === voteId) {
          setRemoteHazard((current) => current && {
            ...current,
            status: updated.status ?? current.status,
            trips: updated.trips ?? current.trips,
            devices: updated.devices ?? current.devices,
            last_seen: updated.lastSeen ?? current.last_seen,
          });
        }
      }
      saveVote(voteId, choice);
      if (activeId.current === voteId) setVoted(choice);
    } catch (error) {
      if (activeId.current === voteId) setVoteError(voteErrorMessage(error));
    } finally {
      if (activeId.current === voteId) setVotePending(false);
    }
  };

  return (
    <div className="screen">
      <AppBar
        showBack
        trailing={
          <button
            type="button"
            className="icon-btn"
            aria-label={strings.hazard.share}
            onClick={() => {
              void shareHazardLink(hazard.title, hazardShareUrl(id, window.location.origin)).then(setShareResult);
            }}
          >
            <Icon name="share" />
          </button>
        }
      />
      <div className="screen-scroll">
        <SampleNote />
        {shareResult === 'copied' || shareResult === 'failed' ? (
          <p className="vote-note" role="status">
            {shareResult === 'copied' ? strings.hazard.shareCopied : strings.hazard.shareFailed}
          </p>
        ) : null}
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
              {strings.hazard.severityAndStatus[0]}
              <strong>{severityLabel(hazard.severity)}</strong>
              {strings.hazard.severityAndStatus[1]}
              <strong>{statusText}</strong>
              {strings.hazard.severityAndStatus[2]}
            </>
          }
        />

        {hazard.photo_url ? (
          <div className="photo-frame">
            <img crossOrigin="anonymous" className="photo-frame__image" src={hazard.photo_url} alt={photoLabel} />
          </div>
        ) : photo ? (
          <div className="photo-frame">
            <DetectionPhoto photo={photo} label={photoLabel} />
          </div>
        ) : null}

        <div className="score-block">
          <div className="score-block__head">
            <h2>{strings.hazard.scoreTitle}</h2>
            <span className="score-block__total">
              {strings.hazard.scoreTotal(formatNumber(hazard.score), '0.70')}
            </span>
          </div>
          <div className="score-list">
            <ArcGauge
              value={hazard.score_parts.model}
              label={strings.hazard.scoreLabels.model}
              explanation={strings.hazard.scoreExpl.model}
            />
            <ArcGauge
              value={hazard.score_parts.crowd}
              label={strings.hazard.scoreLabels.crowd}
              explanation={`${strings.hazard.scoreExpl.crowd}: ${hazard.trips}`}
            />
            <ArcGauge
              value={hazard.score_parts.shape}
              label={strings.hazard.scoreLabels.shape}
              explanation={strings.hazard.scoreExpl.shape}
            />
            <ArcGauge
              value={hazard.score_parts.recency}
              label={strings.hazard.scoreLabels.recency}
              explanation={strings.hazard.scoreExpl.recency}
            />
          </div>
        </div>

        <Group>
          <Row
            title={strings.hazard.severity}
            trailing={strings.hazard.severityValue(severityLabel(hazard.severity), hazard.severity_score)}
          />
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

        <div className="score-block">
          <div className="score-block__head">
            <h2>{strings.hazard.timelineTitle}</h2>
            {live ? null : <span className="score-block__total">{strings.hazard.timelineSimulated}</span>}
          </div>
        </div>
        <Group>
          {timeline.length ? (
            timeline.map((entry) => (
              <Row
                key={`${entry.kind}-${entry.at}`}
                title={TIMELINE_LABELS[entry.kind]}
                trailing={formatTimelineDate(entry.at)}
              />
            ))
          ) : (
            <Row title={strings.hazard.timelineEmpty} />
          )}
        </Group>

        <p className="vote-note">{strings.hazard.requestNote}</p>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            void copyText(buildServiceRequestText(hazard)).then(setRequestCopied);
          }}
        >
          {strings.hazard.requestCopy}
        </Button>
        {requestCopied !== null ? (
          <p className="vote-note" role="status">
            {requestCopied ? strings.hazard.requestCopied : strings.hazard.requestCopyFailed}
          </p>
        ) : null}

        {voted ? (
          <p className="vote-success" role="status">
            {strings.hazard.voteRecordedAs(voteLabel(voted), statusText.toLowerCase())}
          </p>
        ) : (
          <>
            <p className="vote-note">{driving ? strings.hazard.voteDriving : strings.hazard.voteNote}</p>
            {voteError ? <Banner variant="error">{voteError}</Banner> : null}
            <div className="vote-row">
              <Button
                variant="primary"
                size="sm"
                disabled={driving || votePending || fromCache}
                loading={votePending}
                onClick={() => void vote('still_there')}
              >
                {strings.hazard.stillThere}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={driving || votePending || fromCache}
                onClick={() => void vote('fixed')}
              >
                {strings.hazard.fixed}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={driving || votePending || fromCache}
                onClick={() => void vote('not_pothole')}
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
