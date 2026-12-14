import type { HazardCategory } from '../data/types';
import { backendConfigured, submitReport } from './backend';

const DRAFT_KEY = 'infralert.report.draft';
const QUEUE_KEY = 'infralert.report.queue';

export type ReportPayload = {
  category: HazardCategory;
  lat: number;
  lon: number;
  approxLocation: boolean;
  notes: string;
  sameAsHazardId?: number;
  recurrenceOf?: number;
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
}

export function enqueueReport(payload: ReportPayload): void {
  const queue = readJson<ReportPayload[]>(QUEUE_KEY, []);
  queue.push(payload);
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
}

export function pendingReports(): ReportPayload[] {
  return readJson<ReportPayload[]>(QUEUE_KEY, []);
}

let flushing = false;

export async function flushReportQueue(): Promise<void> {
  if (flushing || !backendConfigured || !navigator.onLine) return;
  const queue = pendingReports();
  if (queue.length === 0) return;
  flushing = true;
  const remaining: ReportPayload[] = [];
  for (const item of queue) {
    try {
      await submitReport(item);
    } catch {
      remaining.push(item);
    }
  }
  // keep anything queued while this was sending
  remaining.push(...pendingReports().slice(queue.length));
  flushing = false;
  if (remaining.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  else localStorage.removeItem(QUEUE_KEY);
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
