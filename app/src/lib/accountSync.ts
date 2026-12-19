import type { VehicleType } from '../data/types';
import {
  backendConfigured,
  getAccount,
  onAccountChange,
  pullUserSettings,
  pushUserSettings,
  type SyncedSettings,
} from './backend';
import { getSettings, saveSettings, SETTINGS_CHANGED, type AppSettings } from './settings';
import { getVehicleType, isVehicleType, setVehicleType, VEHICLE_CHANGED } from './vehicleProfile';

/**
 * Keeps the vehicle type and settings with a signed-in account, so they follow the
 * person to a new phone (issue #9). My reports need nothing extra: they belong to
 * the account id, which stays the same when an anonymous account adds an email.
 */
const AGE_KEY = 'infralert.account.ageConfirmedAt';
const SYNCED_USER_KEY = 'infralert.account.syncedUser';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // private mode: the value lasts until the page closes
  }
}

/** Sign-up asks the person to confirm they are 13 or older. Kept with the account. */
export function confirmAge(now = new Date()): void {
  write(AGE_KEY, now.toISOString());
}

export function ageConfirmedAt(): string | null {
  return read(AGE_KEY);
}

/** What this phone sends to the account. */
export function localSnapshot(): Omit<SyncedSettings, 'updatedAt'> {
  return { vehicleType: getVehicleType(), settings: { ...getSettings() }, ageConfirmedAt: ageConfirmedAt() };
}

let applying = false;

/** Puts an account's stored settings on this phone. Unknown values are ignored. */
export function applySynced(row: Pick<SyncedSettings, 'vehicleType' | 'settings' | 'ageConfirmedAt'>): void {
  applying = true;
  try {
    if (isVehicleType(row.vehicleType)) setVehicleType(row.vehicleType as VehicleType);
    saveSettings(row.settings as Partial<AppSettings>);
    if (row.ageConfirmedAt && !ageConfirmedAt()) write(AGE_KEY, row.ageConfirmedAt);
  } finally {
    applying = false;
  }
}

/**
 * After a sign-in: the first time an account is used on this phone, an account
 * that already has settings (from another phone) wins; otherwise this phone's
 * settings are saved to it. Later changes are pushed as they happen.
 */
export async function syncAccount(): Promise<void> {
  const account = await getAccount();
  if (!account.email || !account.userId) return;
  if (read(SYNCED_USER_KEY) !== account.userId) {
    const stored = await pullUserSettings();
    write(SYNCED_USER_KEY, account.userId);
    if (stored) {
      applySynced(stored);
      if (stored.ageConfirmedAt || !ageConfirmedAt()) return;
    }
  }
  await pushUserSettings(localSnapshot());
}

let pushTimer: number | null = null;

function schedulePush(): void {
  if (applying) return;
  if (pushTimer !== null) window.clearTimeout(pushTimer);
  pushTimer = window.setTimeout(() => {
    pushTimer = null;
    void getAccount()
      .then((account) => (account.email ? pushUserSettings(localSnapshot()) : undefined))
      .catch(() => undefined);
  }, 1_000);
}

let started = false;

export function startAccountSync(): void {
  if (started || !backendConfigured || typeof window === 'undefined') return;
  started = true;
  onAccountChange(() => void syncAccount().catch(() => undefined));
  window.addEventListener(SETTINGS_CHANGED, schedulePush);
  window.addEventListener(VEHICLE_CHANGED, schedulePush);
  void syncAccount().catch(() => undefined);
}

/** Delete my data and sign-out forget which account this phone synced with. */
export function forgetAccountSync(): void {
  write(SYNCED_USER_KEY, null);
  write(AGE_KEY, null);
}
