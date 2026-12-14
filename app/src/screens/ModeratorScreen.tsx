import { useEffect, useState, type FormEvent } from 'react';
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
} from '../data/mock';
import type { HazardStatus } from '../data/types';
import {
  backendConfigured,
  createModeratorZone,
  dismissModeratorHazard,
  fetchModeratorQueue,
  removeModeratorZone,
  setModeratorDeviceBlocked,
  type FeatureZoneReason,
  type ModeratorQueue,
} from '../lib/backend';
import { formatRelativeDate } from '../lib/format';
import { isEmpty, isError, isLive, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { severityLabel, strings } from '../strings';
import './ModeratorScreen.css';

type ConfirmKind =
  | { type: 'delete_zone'; zoneId: number }
  | { type: 'device'; deviceId: string; blocked: boolean }
  | { type: 'dismiss'; hazardId: number; reason: FeatureZoneReason };

const zoneReasons: FeatureZoneReason[] = ['speed bump', 'rail crossing', 'manhole or drain', 'other'];
const dismissibleStatuses: HazardStatus[] = ['candidate', 'confirmed', 'possibly_fixed'];

function demoQueue(): ModeratorQueue {
  return {
    hazards: mockDismissed.map((hazard, index) => ({
      id: index + 1,
      category: hazard.category,
      status: 'dismissed',
      severity: hazard.severity,
      statusNote: hazard.reason,
      statusChangedAt: hazard.dismissed_at,
    })),
    zones: mockZones.map((zone, index) => ({
      id: index + 1,
      reason: zone.kind.replaceAll('_', ' '),
      underReview: true,
      createdBy: 'votes',
      createdAt: zone.last_seen,
    })),
    devices: mockDevices.map((device) => ({ id: device.id, blocked: false })),
    truncated: { hazards: false, zones: false, devices: false },
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Request failed. Please try again.';
}

function deviceLabel(id: string): string {
  return `Device ${id}`;
}

export function ModeratorScreen() {
  const demoState = useDemoState();
  const live = isLive(demoState);
  const navigate = useNavigate();
  const [queue, setQueue] = useState<ModeratorQueue | null>(() =>
    backendConfigured ? null : live ? null : demoQueue(),
  );
  const [loading, setLoading] = useState(backendConfigured);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [pendingAction, setPendingAction] = useState(false);
  const [pendingZone, setPendingZone] = useState(false);

  const loadQueue = async (showLoading = true) => {
    if (!backendConfigured) return;
    if (showLoading) setLoading(true);
    try {
      setQueue(await fetchModeratorQueue());
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  useEffect(() => {
    if (backendConfigured) void loadQueue();
  }, []);

  const demoLoading = !live && isLoading(demoState);
  const demoEmpty = !live && isEmpty(demoState);
  const demoError = !live && isError(demoState);
  const demoOffline = !live && isOffline(demoState);
  const backendUnavailable = live && !backendConfigured;
  const openHazards = (queue?.hazards ?? []).filter((hazard) =>
    dismissibleStatuses.includes(hazard.status),
  );
  const dismissedHazards = (queue?.hazards ?? []).filter((hazard) => hazard.status === 'dismissed');

  const performConfirmedAction = async () => {
    if (!confirm || !queue) return;
    setPendingAction(true);
    setActionError(null);
    setNotice(null);
    try {
      if (confirm.type === 'delete_zone') {
        if (backendConfigured) {
          await removeModeratorZone(confirm.zoneId);
        } else {
          setQueue({ ...queue, zones: queue.zones.filter((zone) => zone.id !== confirm.zoneId) });
        }
        setNotice(backendConfigured ? 'Zone removed.' : 'Demo: zone removed from sample data.');
      } else if (confirm.type === 'device') {
        if (backendConfigured) {
          await setModeratorDeviceBlocked(confirm.deviceId, confirm.blocked);
        } else {
          setQueue({
            ...queue,
            devices: queue.devices.map((device) =>
              device.id === confirm.deviceId ? { ...device, blocked: confirm.blocked } : device,
            ),
          });
        }
        setNotice(
          backendConfigured
            ? confirm.blocked ? 'Device blocked.' : 'Device unblocked.'
            : `Demo: device ${confirm.blocked ? 'blocked' : 'unblocked'} in sample data.`,
        );
      } else {
        if (backendConfigured) {
          await dismissModeratorHazard(confirm.hazardId, confirm.reason);
        } else {
          setQueue({
            ...queue,
            hazards: queue.hazards.map((hazard) =>
              hazard.id === confirm.hazardId
                ? { ...hazard, status: 'dismissed', statusNote: 'moderator' }
                : hazard,
            ),
          });
        }
        setNotice(backendConfigured ? 'Hazard dismissed.' : 'Demo: hazard dismissed in sample data.');
      }
      setConfirm(null);
      if (backendConfigured) await loadQueue(false);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setPendingAction(false);
    }
  };

  const submitZone = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const lat = Number(values.get('lat'));
    const lon = Number(values.get('lon'));
    const reason = values.get('reason');
    if (
      !Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lon) || lon < -180 || lon > 180 ||
      typeof reason !== 'string' || !zoneReasons.includes(reason as FeatureZoneReason)
    ) {
      setActionError('Enter valid coordinates and choose a zone type.');
      return;
    }

    setPendingZone(true);
    setActionError(null);
    setNotice(null);
    try {
      if (backendConfigured) {
        await createModeratorZone({ lat, lon, reason: reason as FeatureZoneReason });
      } else if (queue) {
        setQueue({
          ...queue,
          zones: [
            {
              id: Math.max(0, ...queue.zones.map((zone) => zone.id)) + 1,
              reason,
              underReview: false,
              createdBy: 'moderator',
              createdAt: new Date().toISOString(),
            },
            ...queue.zones,
          ],
        });
      }
      setNotice(backendConfigured ? 'Feature zone created.' : 'Demo: zone added to sample data.');
      form.reset();
      if (backendConfigured) await loadQueue(false);
    } catch (error) {
      setActionError(errorMessage(error));
    } finally {
      setPendingZone(false);
    }
  };

  if (demoLoading || loading) {
    return (
      <div className="screen moderator-screen">
        <AppBar title={strings.moderator.title} showBack />
        <div className="screen-scroll">
          <Skeleton rows={7} />
        </div>
      </div>
    );
  }

  if (demoError || backendUnavailable || (backendConfigured && loadError && !queue)) {
    const message = backendUnavailable
      ? strings.common.backendUnavailableBody
      : backendConfigured ? loadError : strings.moderator.errorBody;
    return (
      <div className="screen moderator-screen">
        <AppBar title={strings.moderator.title} showBack />
        <div className="screen-scroll">
          <Banner variant="error">
            <strong>{backendUnavailable ? strings.common.backendUnavailableTitle : 'Moderator data unavailable'}</strong>
            <div>{message}</div>
          </Banner>
          <EmptyState
            icon="error"
            title={backendUnavailable ? strings.common.backendUnavailableTitle : 'Could not load moderator data'}
            body={message ?? 'Check your connection, then try again.'}
            actionLabel={backendConfigured ? 'Retry' : strings.common.retry}
            onAction={() => backendConfigured ? void loadQueue() : navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (demoEmpty) {
    return (
      <div className="screen moderator-screen">
        <AppBar title={strings.moderator.title} showBack />
        <div className="screen-scroll">
          <Banner variant="offline">Demo mode is active; no live moderator data is being shown.</Banner>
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
        {!backendConfigured ? (
          <Banner variant="offline">
            <strong>Demo mode</strong>
            <div>Sample data only. Changes on this page are not sent to a server.</div>
          </Banner>
        ) : null}
        <p className="moderator-note">
          {backendConfigured ? 'Moderator access is verified by the server.' : strings.moderator.teamOnly}
        </p>
        {demoOffline ? (
          <Banner variant="offline">
            <strong>Offline demo preview</strong>
            <div>This is sample data, not a cached server queue.</div>
          </Banner>
        ) : null}
        {loadError ? (
          <Banner variant="error">
            <strong>Moderator queue may be stale</strong>
            <div>{loadError}</div>
            <Button variant="secondary" size="sm" onClick={() => void loadQueue()}>
              Retry
            </Button>
          </Banner>
        ) : null}
        {actionError ? (
          <Banner variant="error">
            <strong>Action failed</strong>
            <div>{actionError}</div>
          </Banner>
        ) : null}
        {notice ? <div className="moderator-toast" role="status">{notice}</div> : null}
        {queue && Object.values(queue.truncated).some(Boolean) ? (
          <Banner variant="offline">
            A queue is limited to the newest 200 entries. Some records are not shown.
          </Banner>
        ) : null}

        <Group heading="Hazards to review">
          {openHazards.length === 0 ? (
            <Row title="No hazards awaiting dismissal" subtitle="Eligible hazards will appear here." />
          ) : (
            openHazards.map((hazard) => (
              <Row
                key={hazard.id}
                leading={<HazardGlyph category={hazard.category} status={hazard.status} severity={hazard.severity} />}
                title={`#${hazard.id} · ${strings.category[hazard.category]}, ${severityLabel(hazard.severity)}`}
                subtitle={`${hazard.status.replace('_', ' ')} · ${formatRelativeDate(hazard.statusChangedAt)}`}
                trailing={
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setConfirm({
                      type: 'dismiss',
                      hazardId: hazard.id,
                      reason: 'other',
                    })}
                  >
                    Dismiss
                  </Button>
                }
              />
            ))
          )}
        </Group>

        <Group heading={strings.moderator.dismissedTitle}>
          {dismissedHazards.length === 0 ? (
            <Row title="No dismissed hazards" subtitle="Dismissed hazards are retained here for review." />
          ) : (
            dismissedHazards.map((hazard) => (
              <Row
                key={hazard.id}
                leading={<HazardGlyph category={hazard.category} status="dismissed" severity={hazard.severity} />}
                title={`#${hazard.id} · ${strings.category[hazard.category]}, ${severityLabel(hazard.severity)}`}
                subtitle={`${hazard.statusNote ?? 'Dismissed'} · ${formatRelativeDate(hazard.statusChangedAt)}`}
              />
            ))
          )}
        </Group>

        <Group heading="Create feature zone">
          <p className="moderator-note">Enter the exact WGS84 decimal-degree point to mark as a feature zone.</p>
          <form className="moderator-zone-form" onSubmit={(event) => void submitZone(event)}>
            <label>
              Latitude
              <input name="lat" type="number" min="-90" max="90" step="any" required />
            </label>
            <label>
              Longitude
              <input name="lon" type="number" min="-180" max="180" step="any" required />
            </label>
            <label>
              Zone type
              <select name="reason" defaultValue="other">
                {zoneReasons.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
              </select>
            </label>
            <Button type="submit" loading={pendingZone}>Create zone at these coordinates</Button>
          </form>
        </Group>

        <Group heading="Feature zones">
          {(queue?.zones.length ?? 0) === 0 ? (
            <Row title="No feature zones" subtitle="Created zones will appear here." />
          ) : (
            queue?.zones.map((zone) => (
              <Row
                key={zone.id}
                title={`Zone #${zone.id} · ${zone.reason}`}
                subtitle={`${zone.underReview ? 'Under review' : 'Active'}, ${zone.createdBy}, ${formatRelativeDate(zone.createdAt)}`}
                trailing={
                  <Button
                    variant="destructive"
                    size="sm"
                    onClick={() => setConfirm({ type: 'delete_zone', zoneId: zone.id })}
                  >
                    {strings.moderator.deleteZone}
                  </Button>
                }
              />
            ))
          )}
        </Group>

        <Group heading="Devices">
          {(queue?.devices.length ?? 0) === 0 ? (
            <Row title="No devices" subtitle="Registered devices will appear here." />
          ) : (
            queue?.devices.map((device) => (
              <Row
                key={device.id}
                title={deviceLabel(device.id)}
                subtitle={device.blocked ? 'Blocked' : 'Active'}
                trailing={
                  <Button
                    variant={device.blocked ? 'secondary' : 'destructive'}
                    size="sm"
                    onClick={() => setConfirm({
                      type: 'device',
                      deviceId: device.id,
                      blocked: !device.blocked,
                    })}
                  >
                    {device.blocked ? 'Unblock device' : strings.moderator.blockDevice}
                  </Button>
                }
              />
            ))
          )}
        </Group>
      </div>

      {confirm ? (
        <div className="moderator-sheet" role="dialog" aria-modal="true" aria-labelledby="moderator-confirm-title">
          <div className="moderator-sheet__panel">
            <h2 id="moderator-confirm-title" className="moderator-sheet__title">
              {confirm.type === 'delete_zone'
                ? 'Remove this feature zone?'
                : confirm.type === 'device'
                  ? `${confirm.blocked ? 'Block' : 'Unblock'} this device?`
                  : 'Dismiss this hazard?'}
            </h2>
            <p className="moderator-sheet__body">
              {confirm.type === 'delete_zone'
                ? 'This removes the zone from the map. This action cannot be undone.'
                : confirm.type === 'device'
                  ? confirm.blocked
                    ? 'New uploads from this device will be rejected.'
                    : 'This device will be allowed to submit uploads again.'
                  : 'The hazard status will be changed to dismissed. This action cannot be undone here.'}
            </p>
            {confirm.type === 'dismiss' ? (
                <label className="moderator-zone-form__field">
                  Feature-zone reason
                  <select
                    value={confirm.reason}
                    onChange={(event) => {
                      const reason = event.target.value as FeatureZoneReason;
                      setConfirm((current) =>
                        current?.type === 'dismiss' ? { ...current, reason } : current,
                      );
                    }}
                  >
                    {zoneReasons.map((reason) => (
                      <option key={reason} value={reason}>{reason}</option>
                    ))}
                  </select>
                </label>
            ) : null}
            {actionError ? <p className="moderator-action-error" role="alert">{actionError}</p> : null}
            <div className="moderator-sheet__actions">
              <Button variant="destructive" loading={pendingAction} onClick={() => void performConfirmedAction()}>
                {confirm.type === 'delete_zone'
                  ? 'Remove zone'
                  : confirm.type === 'device'
                    ? confirm.blocked ? 'Block device' : 'Unblock device'
                    : 'Dismiss hazard'}
              </Button>
              <Button variant="secondary" disabled={pendingAction} onClick={() => setConfirm(null)}>
                {strings.moderator.cancel}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
