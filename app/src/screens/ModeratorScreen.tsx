import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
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
const m = strings.moderator;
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
  return error instanceof Error ? error.message : m.requestFailed;
}

function deviceLabel(id: string): string {
  return m.deviceLabel(id);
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
        setNotice(backendConfigured ? m.zoneRemoved : m.zoneRemovedDemo);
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
            ? confirm.blocked ? m.deviceBlocked : m.deviceUnblocked
            : m.deviceBlockedDemo(confirm.blocked),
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
        setNotice(backendConfigured ? m.hazardDismissed : m.hazardDismissedDemo);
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
      setActionError(m.invalidZone);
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
      setNotice(backendConfigured ? m.zoneCreated : m.zoneCreatedDemo);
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
            <strong>{backendUnavailable ? strings.common.backendUnavailableTitle : m.unavailableTitle}</strong>
            <div>{message}</div>
          </Banner>
          <EmptyState
            icon="error"
            title={backendUnavailable ? strings.common.backendUnavailableTitle : m.loadFailedTitle}
            body={message ?? m.errorBody}
            actionLabel={backendUnavailable ? strings.common.openDemo : backendConfigured ? m.retry : strings.common.retry}
            onAction={() => {
              if (backendUnavailable) navigate('/demo');
              else if (backendConfigured) void loadQueue();
              else navigate(0);
            }}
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
          <Banner variant="offline">{m.demoBanner}</Banner>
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
            <strong>{m.demoTitle}</strong>
            <div>{m.demoBody}</div>
          </Banner>
        ) : null}
        <p className="moderator-note">
          {backendConfigured ? m.verifiedNote : strings.moderator.teamOnly}
        </p>
        {demoOffline ? (
          <Banner variant="offline">
            <strong>{m.offlineDemoTitle}</strong>
            <div>{m.offlineDemoBody}</div>
          </Banner>
        ) : null}
        {loadError ? (
          <Banner variant="error">
            <strong>{m.staleTitle}</strong>
            <div>{loadError}</div>
            <Button variant="secondary" size="sm" onClick={() => void loadQueue()}>
              {m.retry}
            </Button>
          </Banner>
        ) : null}
        {actionError ? (
          <Banner variant="error">
            <strong>{m.actionFailed}</strong>
            <div>{actionError}</div>
          </Banner>
        ) : null}
        {notice ? <div className="moderator-toast" role="status">{notice}</div> : null}
        {queue && Object.values(queue.truncated).some(Boolean) ? (
          <Banner variant="offline">
            {m.truncatedNote}
          </Banner>
        ) : null}

        <Group heading={m.hazardsToReview}>
          {openHazards.length === 0 ? (
            <Row title={m.noHazardsToReview} subtitle={m.noHazardsHint} />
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
                    {m.dismiss}
                  </Button>
                }
              />
            ))
          )}
        </Group>

        <Group heading={strings.moderator.dismissedTitle}>
          {dismissedHazards.length === 0 ? (
            <Row title={m.noDismissed} subtitle={m.noDismissedHint} />
          ) : (
            dismissedHazards.map((hazard) => (
              <Row
                key={hazard.id}
                leading={<HazardGlyph category={hazard.category} status="dismissed" severity={hazard.severity} />}
                title={`#${hazard.id} · ${strings.category[hazard.category]}, ${severityLabel(hazard.severity)}`}
                subtitle={`${hazard.statusNote ?? m.dismissedFallback} - ${formatRelativeDate(hazard.statusChangedAt)}`}
              />
            ))
          )}
        </Group>

        <Group heading={m.createZoneHeading}>
          <p className="moderator-note">{m.zoneNote}</p>
          <form className="moderator-zone-form" onSubmit={(event) => void submitZone(event)}>
            <label>
              {m.latitude}
              <input name="lat" type="number" min="-90" max="90" step="any" required />
            </label>
            <label>
              {m.longitude}
              <input name="lon" type="number" min="-180" max="180" step="any" required />
            </label>
            <label>
              {m.zoneType}
              <select name="reason" defaultValue="other">
                {zoneReasons.map((reason) => <option key={reason} value={reason}>{m.zoneReasons[reason]}</option>)}
              </select>
            </label>
            <Button type="submit" loading={pendingZone}>{m.createZoneAction}</Button>
          </form>
        </Group>

        <Group heading={m.zonesHeading}>
          {(queue?.zones.length ?? 0) === 0 ? (
            <Row title={m.noZones} subtitle={m.noZonesHint} />
          ) : (
            queue?.zones.map((zone) => (
              <Row
                key={zone.id}
                title={m.zoneTitle(zone.id, zone.reason)}
                subtitle={`${zone.underReview ? m.underReview : m.active}, ${zone.createdBy}, ${formatRelativeDate(zone.createdAt)}`}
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

        <Group heading={m.devicesHeading}>
          {(queue?.devices.length ?? 0) === 0 ? (
            <Row title={m.noDevices} subtitle={m.noDevicesHint} />
          ) : (
            queue?.devices.map((device) => (
              <Row
                key={device.id}
                title={deviceLabel(device.id)}
                subtitle={device.blocked ? m.blockedState : m.active}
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
                    {device.blocked ? m.unblockDevice : strings.moderator.blockDevice}
                  </Button>
                }
              />
            ))
          )}
        </Group>
      </div>

      {confirm ? (
        <Dialog className="moderator-sheet" labelledBy="moderator-confirm-title" onClose={() => { if (!pendingAction) setConfirm(null); }}>
          <div className="moderator-sheet__panel">
            <h2 id="moderator-confirm-title" className="moderator-sheet__title">
              {confirm.type === 'delete_zone'
                ? m.confirmRemoveZone
                : confirm.type === 'device'
                  ? m.confirmDevice(confirm.blocked)
                  : m.confirmDismiss}
            </h2>
            <p className="moderator-sheet__body">
              {confirm.type === 'delete_zone'
                ? m.removeZoneBody
                : confirm.type === 'device'
                  ? confirm.blocked
                    ? m.deviceBlockBody
                    : m.deviceUnblockBody
                  : m.dismissBody}
            </p>
            {confirm.type === 'dismiss' ? (
                <label className="moderator-zone-form__field">
                  {m.zoneReasonField}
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
                      <option key={reason} value={reason}>{m.zoneReasons[reason]}</option>
                    ))}
                  </select>
                </label>
            ) : null}
            {actionError ? <p className="moderator-action-error" role="alert">{actionError}</p> : null}
            <div className="moderator-sheet__actions">
              <Button variant="destructive" loading={pendingAction} onClick={() => void performConfirmedAction()}>
                {confirm.type === 'delete_zone'
                  ? m.removeZoneAction
                  : confirm.type === 'device'
                    ? confirm.blocked ? strings.moderator.blockDevice : m.unblockDevice
                    : m.dismissAction}
              </Button>
              <Button variant="secondary" autoFocus disabled={pendingAction} onClick={() => setConfirm(null)}>
                {strings.moderator.cancel}
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
