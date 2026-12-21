import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AppBar } from '../components/AppBar';
import { Banner } from '../components/Banner';
import { Button } from '../components/Button';
import { Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { Group } from '../components/Group';
import { Icon } from '../components/Icon';
import { Row } from '../components/Row';
import { Segmented } from '../components/Segmented';
import { Skeleton } from '../components/Skeleton';
import { Toggle } from '../components/Toggle';
import { VehiclePicker } from '../components/VehiclePicker';
import { settingsSnapshot, type PermissionStatus } from '../data/mock';
import { loadModel } from '../lib/voice/client';
import {
  backendConfigured,
  deleteMyData,
  downloadCommunityExport,
  downloadMyData,
  getAccount,
  onAccountChange,
  sendSignInLink,
  signOutAccount,
  type Account,
} from '../lib/backend';
import { confirmAge, forgetAccountSync } from '../lib/accountSync';
import { clearPhotos } from '../lib/hazardPhotos';
import { formatNumber } from '../lib/format';
import { isEmpty, isError, isLive, isLoading, isOffline, useDemoState } from '../lib/demoState';
import { clearLocalKeys } from '../lib/clearLocalKeys';
import { clearLocalTrips } from '../lib/localDriveTrips';
import { clearReportStorage } from '../lib/reportQueue';
import { clearAllTripClips } from '../lib/tripClips';
import { clearIncidents } from '../lib/incidentReports';
import { clearTripOutbox } from '../lib/tripUpload';
import { clearHazardCache } from '../lib/hazardCache';
import { clearVotes } from '../lib/votes';
import { clearRuns } from '../lib/runs/runStore';
import { REPLAY_CAP_OPTIONS, SETTING_LIMITS, useSettings, type Language } from '../lib/settings';
import { usePermissionStates } from '../lib/permissions';
import { getVehicleProfile, getVehicleType, setVehicleType } from '../lib/vehicleProfile';
import type { VehicleType } from '../data/types';
import { strings } from '../strings';
import './SettingsScreen.css';

async function clearLocalDriveData(): Promise<void> {
  try {
    clearLocalTrips();
    clearIncidents();
    clearTripOutbox();
    clearHazardCache();
    clearVotes();
    await clearRuns().catch(() => undefined);
    await clearAllTripClips();
    await clearPhotos();
    forgetAccountSync();
  } finally {
    // saved routes, looked-up places and road names, the vehicle and unsent reports
    clearLocalKeys();
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function permissionStatusText(status: PermissionStatus): string {
  if (status === 'allowed') return strings.settings.statusAllowed;
  if (status === 'off') return strings.settings.statusOff;
  return strings.settings.actionAskInContext;
}

function Stepper({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <span className="settings-stepper" role="group" aria-label={label}>
      <button
        type="button"
        className="icon-btn"
        aria-label={strings.settings.decrease(label)}
        disabled={value <= min}
        onClick={() => onChange(Math.max(min, value - step))}
      >
        <Icon name="remove" size={20} />
      </button>
      <button
        type="button"
        className="icon-btn"
        aria-label={strings.settings.increase(label)}
        disabled={value >= max}
        onClick={() => onChange(Math.min(max, value + step))}
      >
        <Icon name="add" size={20} />
      </button>
    </span>
  );
}

export function SettingsScreen() {
  const state = useDemoState();
  const navigate = useNavigate();
  const snap = settingsSnapshot;
  const [settings, updateSettings] = useSettings();
  const realPermissions = usePermissionStates(isLive(state));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [photoCreditsOpen, setPhotoCreditsOpen] = useState(false);
  const [vehicle, setVehicle] = useState<VehicleType>(getVehicleType);
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [account, setAccount] = useState<Account | null>(null);
  const [signInOpen, setSignInOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [sendingLink, setSendingLink] = useState(false);
  const [signInError, setSignInError] = useState<string | null>(null);

  useEffect(() => {
    if (!backendConfigured) return;
    const refresh = () => void getAccount().then(setAccount).catch(() => setAccount(null));
    refresh();
    return onAccountChange(refresh);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(null), 4_000);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  const loading = isLoading(state);
  const empty = isEmpty(state);
  const error = isError(state);
  const offline = isOffline(state);

  if (loading) {
    return (
      <div className="screen settings-screen">
        <AppBar title={strings.settings.title} centerTitle />
        <div className="screen-scroll">
          <Skeleton rows={8} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="screen settings-screen">
        <AppBar title={strings.settings.title} centerTitle />
        <div className="screen-scroll">
          <EmptyState
            icon="error"
            title={strings.settings.errorTitle}
            body={strings.settings.errorBody}
            actionLabel={strings.common.retry}
            onAction={() => navigate(0)}
          />
        </div>
      </div>
    );
  }

  if (empty) {
    return (
      <div className="screen settings-screen">
        <AppBar title={strings.settings.title} centerTitle />
        <div className="screen-scroll">
          <EmptyState
            icon="settings"
            title={strings.settings.emptyTitle}
            body={strings.settings.emptyBody}
            actionLabel={strings.common.emptyAction}
            onAction={() => navigate('/map')}
          />
        </div>
      </div>
    );
  }

  const perms: { key: keyof typeof snap.permissions; label: string }[] = [
    { key: 'camera', label: strings.settings.camera },
    { key: 'motion', label: strings.settings.motion },
    { key: 'location', label: strings.settings.location },
    { key: 'wake_lock', label: strings.settings.wakeLock },
  ];

  return (
    <div className="screen settings-screen">
      <AppBar title={strings.settings.title} centerTitle />
      <div className="screen-scroll">
        {settingsError ? <Banner variant="error">{settingsError}</Banner> : null}
        {offline ? (
          <Banner variant="offline">
            <strong>{strings.settings.offlineTitle}</strong>
            <div>{strings.settings.offlineBody}</div>
          </Banner>
        ) : null}

        {toast ? (
          <div className="settings-toast" role="status">
            <span>{toast}</span>
          </div>
        ) : null}

        <Group heading={strings.settings.groupPermissions}>
          {perms.map(({ key, label }) => {
            const status = isLive(state) && realPermissions ? realPermissions[key] : snap.permissions[key];
            return (
              <Row
                key={key}
                title={label}
                subtitle={status === 'off' ? strings.settings.permissionChangeHint : undefined}
                trailing={permissionStatusText(status)}
              />
            );
          })}
        </Group>

        <Group heading={strings.settings.groupDrive}>
          <Row
            title={strings.vehicle.settingsRow}
            subtitle={strings.vehicle.alertsFrom[getVehicleProfile(vehicle).alertsFrom]}
            trailing={strings.vehicle.types[vehicle]}
            chevron
            onClick={() => setVehicleOpen(true)}
          />
          <Row
            title={strings.settings.spokenAlerts}
            trailing={
              <Toggle
                label={strings.settings.spokenAlerts}
                checked={settings.spokenAlerts}
                onChange={(spokenAlerts) => updateSettings({ spokenAlerts })}
              />
            }
          />
          <Row
            title={strings.settings.voiceMarking}
            subtitle={strings.settings.voiceMarkingDescription}
            trailing={
              <Toggle
                label={strings.settings.voiceMarking}
                checked={settings.voiceMarking}
                onChange={(voiceMarking) => {
                  updateSettings({ voiceMarking });
                  if (voiceMarking) loadModel('transcribe');
                }}
              />
            }
          />
          <Row
            title={strings.settings.pocketMode}
            subtitle={strings.settings.pocketModeDescription}
            trailing={
              <Toggle
                label={strings.settings.pocketMode}
                checked={settings.pocketMode}
                onChange={(pocketMode) => updateSettings({ pocketMode })}
              />
            }
          />
          <Row
            title={strings.settings.distanceUnit}
            trailing={
              <Segmented
                label={strings.settings.distanceUnit}
                value={settings.distanceUnit}
                options={[
                  { value: 'metric', label: strings.settings.unitMetric },
                  { value: 'imperial', label: strings.settings.unitImperial },
                ]}
                onChange={(v) => updateSettings({ distanceUnit: v as 'metric' | 'imperial' })}
              />
            }
          />
          <Row
            title={strings.settings.language}
            trailing={
              <Segmented
                label={strings.settings.language}
                value={settings.language}
                options={[
                  { value: 'en', label: strings.settings.languageEnglish },
                  { value: 'es', label: strings.settings.languageSpanish },
                ]}
                onChange={(v) => {
                  if (v === settings.language) return;
                  updateSettings({ language: v as Language });
                  // strings are read at load, so a reload applies the new language everywhere
                  window.location.reload();
                }}
              />
            }
          />
          <Row
            title={strings.settings.mountHeight}
            subtitle={strings.settings.mountHeightValue(formatNumber(settings.mountHeightCm, 0))}
            trailing={
              <Stepper
                label={strings.settings.mountHeight}
                value={settings.mountHeightCm}
                {...SETTING_LIMITS.mountHeightCm}
                onChange={(mountHeightCm) => updateSettings({ mountHeightCm })}
              />
            }
          />
          <Row
            title={strings.settings.cameraFov}
            subtitle={strings.settings.cameraFovValue(formatNumber(settings.cameraFovDeg, 0))}
            trailing={
              <Stepper
                label={strings.settings.cameraFov}
                value={settings.cameraFovDeg}
                {...SETTING_LIMITS.cameraFovDeg}
                onChange={(cameraFovDeg) => updateSettings({ cameraFovDeg })}
              />
            }
          />
        </Group>

        <Group heading={strings.settings.groupStorage}>
          <Row
            title={strings.settings.replayCap}
            trailing={
              <Segmented
                label={strings.settings.replayCap}
                value={String(settings.replayCapMb)}
                options={REPLAY_CAP_OPTIONS.map((mb) => ({
                  value: String(mb),
                  label: strings.settings.replayCapValue(String(mb)),
                }))}
                onChange={(v) => updateSettings({ replayCapMb: Number(v) })}
              />
            }
          />
        </Group>

        {backendConfigured && isLive(state) ? (
          <Group heading={strings.settings.groupAccount}>
            {account?.email ? (
              <>
                <Row title={strings.settings.accountSignedIn(account.email)} />
                <Row
                  title={strings.settings.accountSignOut}
                  chevron
                  onClick={() => {
                    signOutAccount().then(() => {
                      forgetAccountSync();
                      setToast(strings.settings.accountSignedOut);
                    }).catch((error: unknown) => {
                      setSettingsError(error instanceof Error ? error.message : strings.settings.accountError);
                    });
                  }}
                />
              </>
            ) : (
              <Row
                title={strings.settings.accountSignIn}
                subtitle={account?.pendingEmail
                  ? strings.settings.accountPending(account.pendingEmail)
                  : strings.settings.accountSignInNote}
                chevron
                onClick={() => {
                  setSignInError(null);
                  setSignInOpen(true);
                }}
              />
            )}
          </Group>
        ) : null}

        <Group heading={strings.settings.groupYourData}>
          <Row
            title={strings.settings.sharePhotos}
            subtitle={strings.settings.sharePhotosNote}
            trailing={
              <Toggle
                label={strings.settings.sharePhotos}
                checked={settings.sharePhotos}
                onChange={(sharePhotos) => {
                  updateSettings({ sharePhotos });
                  if (!sharePhotos) void clearPhotos();
                }}
              />
            }
          />
          {backendConfigured ? (
            <Row
              title={downloading ? strings.settings.downloadingMyData : strings.settings.downloadMyData}
              subtitle={strings.settings.downloadMyDataNote}
              chevron
              onClick={() => {
                if (downloading) return;
                setDownloading(true);
                setSettingsError(null);
                downloadMyData().then(() => {
                  setToast(strings.settings.downloadMyDataFinished);
                }).catch((error: unknown) => {
                  setSettingsError(error instanceof Error ? error.message : strings.settings.downloadMyDataError);
                }).finally(() => setDownloading(false));
              }}
            />
          ) : null}
          <Row
            title={backendConfigured
              ? exporting ? strings.settings.exporting : strings.settings.exportCommunityData
              : strings.settings.exportData}
            chevron
            onClick={() => {
              if (!backendConfigured) {
                setSettingsError(strings.common.backendUnavailableBody);
                return;
              }
              setExporting(true);
              setSettingsError(null);
              downloadCommunityExport().then(() => {
                setToast(strings.settings.exportFinished);
              }).catch((error: unknown) => {
                setSettingsError(error instanceof Error ? error.message : strings.settings.exportError);
              }).finally(() => setExporting(false));
            }}
          />
          <Row title={strings.priority.settingsRow} chevron to="/priority" />
          <Row title={strings.priority.streetsRow} chevron to="/priority?view=streets" />
          <Row
            title={<span className="settings-danger">{strings.settings.deleteMyData}</span>}
            chevron
            onClick={() => setConfirmDelete(true)}
          />
        </Group>

        {import.meta.env.DEV ? (
          <Group heading={strings.settings.groupDeveloper}>
            <Row title={strings.settings.recorder} chevron to="/settings/recorder" />
            <Row title={strings.settings.bench} chevron to="/settings/bench" />
            {backendConfigured || (!isLive(state) && snap.is_team_account) ? (
              <Row
                title={strings.settings.moderator}
                subtitle={backendConfigured ? strings.settings.moderatorAccessRequired : strings.settings.teamAccount}
                chevron
                to="/settings/moderator"
              />
            ) : null}
          </Group>
        ) : backendConfigured || (!isLive(state) && snap.is_team_account) ? (
          <Group heading={strings.settings.groupDeveloper}>
            <Row
              title={strings.settings.moderator}
              subtitle={backendConfigured ? strings.settings.moderatorAccessRequired : strings.settings.teamAccount}
              chevron
              to="/settings/moderator"
            />
          </Group>
        ) : null}

        <Group heading={strings.settings.groupAbout}>
          <Row title={strings.howItWorks.title} chevron to="/settings/how-it-works" />
          <Row title={strings.settings.crowdDemo} subtitle={strings.settings.crowdDemoNote} chevron to="/demo" />
          <Row title={strings.assistant.title} chevron to="/settings/assistant" />
          <Row title={strings.settings.privacyPolicy} chevron to="/settings/privacy" />
          <Row title={strings.settings.licenses} chevron to="/settings/licenses" />
          <Row title={strings.settings.termsOfUse} chevron to="/settings/terms" />
          <Row title={strings.settings.version} trailing={snap.version} />
          <button
            type="button"
            className="row"
            aria-expanded={photoCreditsOpen}
            onClick={() => setPhotoCreditsOpen((open) => !open)}
          >
            <span className="row__body">
              <span className="row__title">{strings.settings.photoCredits}</span>
            </span>
            <span className="row__chevron" aria-hidden="true">
              <Icon name={photoCreditsOpen ? 'expand_less' : 'expand_more'} size={20} />
            </span>
          </button>
          {photoCreditsOpen ? (
            <div
              style={{
                padding: '0 var(--s4) var(--s3)',
                font: 'var(--t-foot)',
                color: 'var(--muted)',
              }}
            >
              {strings.settings.photoCreditsBody}{' '}
              <a
                href="https://github.com/sekilab/RoadDamageDetector"
                target="_blank"
                rel="noopener"
                style={{ color: 'var(--accent)', textDecoration: 'underline' }}
              >
                {strings.settings.photoCreditsDataset}
              </a>
              {' · '}
              <a
                href="https://creativecommons.org/licenses/by-sa/4.0/"
                target="_blank"
                rel="noopener"
                style={{ color: 'var(--accent)', textDecoration: 'underline' }}
              >
                {strings.settings.photoCreditsLicense}
              </a>
            </div>
          ) : null}
        </Group>
      </div>

      {vehicleOpen ? (
        <Dialog
          className="settings-sheet"
          labelledBy="settings-vehicle-title"
          onClose={() => setVehicleOpen(false)}
        >
          <div className="settings-sheet__panel">
            <h2 id="settings-vehicle-title" className="settings-sheet__title">
              {strings.vehicle.title}
            </h2>
            <VehiclePicker
              name="settings-vehicle-type"
              value={vehicle}
              onChange={(type) => {
                setVehicle(type);
                setVehicleType(type);
              }}
            />
            <p className="settings-sheet__body">{strings.vehicle.untunedNote}</p>
            <div className="settings-sheet__actions">
              <Button
                variant="secondary"
                onClick={() => {
                  setVehicleOpen(false);
                  setToast(strings.vehicle.saved(strings.vehicle.types[vehicle]));
                }}
              >
                {strings.vehicle.done}
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}

      {signInOpen ? (
        <Dialog
          className="settings-sheet"
          labelledBy="settings-signin-title"
          onClose={() => setSignInOpen(false)}
        >
          <form
            className="settings-sheet__panel"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const address = email.trim();
              if (!EMAIL_PATTERN.test(address)) {
                setSignInError(strings.settings.accountInvalidEmail);
                return;
              }
              if (!ageConfirmed) {
                setSignInError(strings.settings.accountAgeRequired);
                return;
              }
              setSendingLink(true);
              setSignInError(null);
              confirmAge();
              sendSignInLink(address).then((result) => {
                setSignInOpen(false);
                setToast(result === 'linked'
                  ? strings.settings.accountSent(address)
                  : strings.settings.accountExisting(address));
                void getAccount().then(setAccount).catch(() => undefined);
              }).catch((error: unknown) => {
                setSignInError(error instanceof Error ? error.message : strings.settings.accountError);
              }).finally(() => setSendingLink(false));
            }}
          >
            <h2 id="settings-signin-title" className="settings-sheet__title">
              {strings.settings.accountSignIn}
            </h2>
            <p className="settings-sheet__body">{strings.settings.accountSheetBody}</p>
            <label className="settings-field">
              <span>{strings.settings.accountEmailLabel}</span>
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="settings-check">
              <input
                type="checkbox"
                checked={ageConfirmed}
                onChange={(event) => setAgeConfirmed(event.target.checked)}
              />
              <span>{strings.settings.accountAge}</span>
            </label>
            {signInError ? <Banner variant="error">{signInError}</Banner> : null}
            <div className="settings-sheet__actions">
              <Button type="submit" loading={sendingLink}>
                {strings.settings.accountSend}
              </Button>
              <Button variant="secondary" onClick={() => setSignInOpen(false)}>
                {strings.settings.accountCancel}
              </Button>
            </div>
          </form>
        </Dialog>
      ) : null}

      {confirmDelete ? (
        <Dialog
          className="settings-sheet"
          labelledBy="settings-delete-title"
          onClose={() => setConfirmDelete(false)}
        >
          <div className="settings-sheet__panel">
            <h2 id="settings-delete-title" className="settings-sheet__title">
              {strings.settings.deleteConfirmTitle}
            </h2>
            <p className="settings-sheet__body">{strings.settings.deleteConfirmBody}</p>
            {deleteError ? <Banner variant="error">{deleteError}</Banner> : null}
            <div className="settings-sheet__actions">
              <Button
                variant="destructive"
                loading={deleting}
                onClick={() => {
                  setDeleting(true);
                  setDeleteError(null);
                  if (!backendConfigured) {
                    clearLocalDriveData().then(() => {
                      setVehicle(getVehicleType());
                      // everything there is lives on this phone, so nothing is left to delete
                      setConfirmDelete(false);
                      setToast(strings.settings.deleteSuccess);
                    }).catch((error: unknown) => {
                      setDeleteError(error instanceof Error ? error.message : strings.settings.deleteError);
                    }).finally(() => setDeleting(false));
                    return;
                  }
                  deleteMyData().then(async ({ signedOut }) => {
                    clearReportStorage();
                    await clearLocalDriveData();
                    setVehicle(getVehicleType());
                    if (!signedOut) {
                      setDeleteError(strings.settings.deleteSignOutFailed);
                      return;
                    }
                    setConfirmDelete(false);
                    setToast(strings.settings.deleteSuccess);
                  }).catch((error: unknown) => {
                    setDeleteError(error instanceof Error ? error.message : strings.settings.deleteError);
                  }).finally(() => setDeleting(false));
                }}
              >
                {strings.settings.deleteConfirmAction}
              </Button>
              <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                {strings.settings.deleteCancel}
              </Button>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  );
}
