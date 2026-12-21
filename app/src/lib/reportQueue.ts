import type { HazardCategory } from '../data/types';
import { backendConfigured, submitReport } from './backend';
import { isRefused } from './requestError';
import { uuid } from './uuid';

const DRAFT_KEY = 'infralert.report.draft';
const QUEUE_KEY = 'infralert.report.queue';
const SENT_KEY = 'infralert.report.sent';
const SENT_MAX = 50;

export type ReportPayload = {
  category: HazardCategory;
  lat: number;
  lon: number;
  approxLocation: boolean;
  notes: string;
  sameAsHazardId?: number;
  recurrenceOf?: number;
  /** Same id on every retry, so the server never stores a queued report twice. */
  clientId?: string;
};

export type ReportDraft = {
  category: HazardCategory | null;
  lat: number;
  lon: number;
  approx: boolean;
  notes: string;
};

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveReportDraft(draft: ReportDraft): void {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
}

export function loadReportDraft(): ReportDraft | null {
  return readJson<ReportDraft | null>(DRAFT_KEY, null);
}

export function clearReportDraft(): void {
  localStorage.removeItem(DRAFT_KEY);
}

export function clearReportStorage(): void {
  localStorage.removeItem(DRAFT_KEY);
  localStorage.removeItem(QUEUE_KEY);
  localStorage.removeItem(SENT_KEY);
}

export type QueuedReport = ReportPayload & {
  queuedAt: string;
  /** Why the server refused it. It is not sent again until the person asks. */
  error?: string;
};

export const QUEUE_CHANGED = 'infralert:queue';

export function enqueueReport(payload: ReportPayload): void {
  const queue = pendingReports();
  queue.push({ ...payload, clientId: payload.clientId ?? uuid(), queuedAt: new Date().toISOString() });
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  window.dispatchEvent(new Event(QUEUE_CHANGED));
}

/** Reports the server took, kept on this phone so My reports lists them even offline. */
export type SentReport = {
  reportId: string;
  category: HazardCategory;
  notes: string;
  sentAt: string;
};

export function recordSentReport(report: Omit<SentReport, 'sentAt'>): void {
  const sent = [{ ...report, sentAt: new Date().toISOString() }, ...sentReports()].slice(0, SENT_MAX);
  try {
    localStorage.setItem(SENT_KEY, JSON.stringify(sent));
  } catch {
    // the server list still shows it when online
  }
}

export function sentReports(): SentReport[] {
  return readJson<SentReport[]>(SENT_KEY, []);
}

/** True when a send failed because the phone could not reach the server, not because the server said no. */
export function isConnectionError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (error instanceof TypeError) return true;
  return error instanceof Error && /timed out|network|failed to fetch/i.test(error.message);
}

export function pendingReports(): QueuedReport[] {
  return readJson<QueuedReport[]>(QUEUE_KEY, []);
}

/**
 * Replaces one waiting report, or removes it with null. The queue is read again each time, because
 * reports can be added or deleted while one is sending. False when the report is no longer there.
 */
function updateQueued(item: QueuedReport, next: QueuedReport | null): boolean {
  const queue = pendingReports();
  const index = queue.findIndex((queued) => queued.clientId === item.clientId && queued.queuedAt === item.queuedAt);
  if (index < 0) return false;
  queue.splice(index, 1, ...(next ? [next] : []));
  if (queue.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  else localStorage.removeItem(QUEUE_KEY);
  return true;
}

let flushing = false;

export async function flushReportQueue(): Promise<void> {
  if (flushing || !backendConfigured || !navigator.onLine) return;
  const queue = pendingReports().filter((item) => !item.error);
  if (queue.length === 0) return;
  flushing = true;
  try {
    for (const item of queue) {
      const { queuedAt: _queuedAt, ...payload } = item;
      try {
        const result = await submitReport(payload);
        // deleted while it was sending: leave no trace of it here
        if (!updateQueued(item, null)) continue;
        recordSentReport({ reportId: result.reportId, category: payload.category, notes: payload.notes });
      } catch (error) {
        if (isRefused(error)) updateQueued(item, { ...item, error: (error as Error).message });
      }
    }
  } finally {
    flushing = false;
  }
  window.dispatchEvent(new Event(QUEUE_CHANGED));
}

/** Sends one refused report again because the person asked. */
export async function retryReport(clientId: string): Promise<void> {
  const item = pendingReports().find((queued) => queued.clientId === clientId);
  if (!item) return;
  const { error: _error, ...again } = item;
  updateQueued(item, again);
  window.dispatchEvent(new Event(QUEUE_CHANGED));
  await flushReportQueue();
}

let listening = false;

export function startReportQueueListener(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  const flush = () => {
    void flushReportQueue();
  };
  window.addEventListener('online', flush);
  flush();
}
