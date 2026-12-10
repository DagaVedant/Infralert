import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { HazardGlyph } from '../components/HazardGlyph';
import { Row } from '../components/Row';
import { Skeleton } from '../components/Skeleton';
import {
  activeDevices as mockDevices,
  dismissedHazards as mockDismissed,
  zonesUnderReview as mockZones,
  type ActiveDevice,
  type DismissedHazard,
  type ZoneUnderReview,
} from '../data/mock';
import { formatRelativeDate } from '../lib/format';
import { isEmpty, isError, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { severityLabel, strings } from '../strings';
import './ModeratorScreen.css';

type ConfirmKind =
  | { type: 'delete_zone'; zone: ZoneUnderReview }
  | { type: 'block'; device: ActiveDevice };

type Toast = {
  message: string;
  undo: () => void;
};

export function ModeratorScreen() {
  const state = useDemoState();
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState<DismissedHazard[]>(() => [...mockDismissed]);
  const [zones, setZones] = useState<ZoneUnderReview[]>(() => [...mockZones]);
  const [devices, setDevices] = useState<ActiveDevice[]>(() => [...mockDevices]);
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);
  const offline = isOffline(state);

  const showToast = (message: string, undo: () => void) => {
    setToast({ message, undo });
  };

  if (loading) {
    return (
      <div className="screen moderator-screen">
        <AppBar title={strings.moderator.title} showBack />
        <div className="screen-scroll">
          <Skeleton rows={7} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen moderator-screen">
        <AppBar title={strings.moderator.title} showBack />
        <div className="screen-scroll">
          <Banner variant="error">
            <strong>{strings.moderator.errorTitle}</strong>
            <div>{strings.moderator.errorBody}</div>
          </Banner>
          <EmptyState
            icon="error"
            title={strings.moderator.errorTitle}
            body={strings.moderator.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty) {
    return (
      <div className="screen moderator-screen">
        <AppBar title={strings.moderator.title} showBack />
        <div className="screen-scroll">
          <EmptyState
            icon="admin_panel_settings"
            title={strings.moderator.emptyTitle}
            body={strings.moderator.emptyBody}
            actionLabel={strings.common.emptyAction}
            onAction={() => navigate('/map')}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="screen moderator-screen">
      <AppBar title={strings.moderator.title} showBack />
      <div className="screen-scroll">
        <p className="moderator-note">{strings.moderator.teamOnly}</p>

        {offline ? (
          <Banner variant="offline">
            <strong>{strings.moderator.offlineTitle}</strong>
            <div>{strings.moderator.offlineBody}</div>
          </Banner>
        ) : null}

        {toast ? (
          <div className="moderator-toast" role="status">
            <span>{toast.message}</span>
            <Button
              variant="plain"
              size="sm"
              onClick={() => {
                toast.undo();
                setToast(null);
              }}
            >
              {strings.moderator.undo}
            </Button>
          </div>
        ) : null}

        <Group heading={strings.moderator.dismissedTitle}>
          {dismissed.length === 0 ? (
            <Row title={strings.moderator.emptyTitle} subtitle={strings.moderator.emptyBody} />
          ) : (
            dismissed.map((h) => (
              <Row
                key={h.id}
                leading={<HazardGlyph category={h.category} status="dismissed" severity={h.severity} />}
                title={`${strings.category[h.category]}, ${severityLabel(h.severity)}`}
                subtitle={`${h.title}. ${h.reason}. ${formatRelativeDate(h.dismissed_at)}`}
                trailing={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      const prev = dismissed;
                      setDismissed((list) => list.filter((x) => x.id !== h.id));
                      showToast(strings.moderator.reopened, () => setDismissed(prev));
                    }}
                  >
                    {strings.moderator.reopen}
                  </Button>
                }
              />
            ))
          )}
        </Group>

        <Group heading={strings.moderator.zonesTitle}>
          {zones.length === 0 ? (
            <Row title={strings.moderator.emptyTitle} subtitle={strings.moderator.emptyBody} />
          ) : (
            zones.map((z) => (
              <Row
                key={z.id}
                title={z.name}
                subtitle={`${z.kind.replace('_', ' ')}, ${z.reports} reports, ${formatRelativeDate(z.last_seen)}`}
                trailing={
                  <span className="moderator-actions">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => showToast(strings.moderator.zoneKept, () => undefined)}
                    >
                      {strings.moderator.keepZone}
                    </Button>
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() => setConfirm({ type: 'delete_zone', zone: z })}
                    >
                      {strings.moderator.deleteZone}
                    </Button>
                  </span>
                }
              />
            ))
          )}
        </Group>

        <Group heading={strings.moderator.devicesTitle}>
          {devices.map((d) => (
            <Row
              key={d.id}
              title={d.label}
              subtitle={`${strings.moderator.uploads(d.uploads)}, ${formatRelativeDate(d.last_upload)}`}
              trailing={
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setConfirm({ type: 'block', device: d })}
                >
                  {strings.moderator.blockDevice}
                </Button>
              }
            />
          ))}
        </Group>
      </div>

      {confirm ? (
        <div
          className="moderator-sheet"
          role="dialog"
          aria-modal="true"
          aria-labelledby="moderator-confirm-title"
        >
          <div className="moderator-sheet__panel">
            <h2 id="moderator-confirm-title" className="moderator-sheet__title">
              {confirm.type === 'delete_zone'
                ? strings.moderator.deleteZoneTitle
                : strings.moderator.blockTitle}
            </h2>
            <p className="moderator-sheet__body">
              {confirm.type === 'delete_zone'
                ? strings.moderator.deleteZoneBody
                : strings.moderator.blockBody}
            </p>
            <div className="moderator-sheet__actions">
              <Button
                variant="destructive"
                onClick={() => {
                  if (confirm.type === 'delete_zone') {
                    const prev = zones;
                    setZones((list) => list.filter((x) => x.id !== confirm.zone.id));
                    showToast(strings.moderator.zoneDeleted, () => setZones(prev));
                  } else {
                    const prev = devices;
                    setDevices((list) => list.filter((x) => x.id !== confirm.device.id));
                    showToast(strings.moderator.deviceBlocked, () => setDevices(prev));
                  }
                  setConfirm(null);
                }}
              >
                {confirm.type === 'delete_zone'
                  ? strings.moderator.deleteZoneAction
                  : strings.moderator.blockAction}
              </Button>
              <Button variant="secondary" onClick={() => setConfirm(null)}>
                {strings.moderator.cancel}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
