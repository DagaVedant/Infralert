import { strings } from '../strings';

/** Votes this phone sent, so a hazard page shows the vote again after a reload (one vote a day per hazard). */
export type VoteChoice = 'still_there' | 'fixed' | 'not_pothole';

const KEY = 'infralert.votes';
const DAY_MS = 86_400_000;

type SavedVote = { choice: VoteChoice; at: string };

function readAll(): Record<string, SavedVote> {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, SavedVote>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getTodaysVote(hazardId: string, now = Date.now()): VoteChoice | null {
  const saved = readAll()[hazardId];
  if (!saved || now - new Date(saved.at).getTime() > DAY_MS) return null;
  return saved.choice;
}

export function saveVote(hazardId: string, choice: VoteChoice, now = Date.now()): void {
  const all = readAll();
  // keep only the last day so the list does not grow forever
  for (const [id, vote] of Object.entries(all)) {
    if (now - new Date(vote.at).getTime() > DAY_MS) delete all[id];
  }
  all[hazardId] = { choice, at: new Date(now).toISOString() };
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // the phone is full: the server still blocks a second vote today
  }
}

export function clearVotes(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

export function voteLabel(choice: VoteChoice): string {
  if (choice === 'still_there') return strings.hazard.stillThere;
  if (choice === 'fixed') return strings.hazard.fixed;
  return strings.hazard.notPothole;
}

/** Plain words for the errors the vote function sends back. */
export function voteErrorMessage(error: unknown): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return strings.hazard.voteOffline;
  const message = error instanceof Error ? error.message : '';
  if (message.includes('already submitted') || message.includes('one vote per hazard')) {
    return strings.hazard.voteAlready;
  }
  if (message.includes('not votable')) return strings.hazard.voteNotVotable;
  if (message.includes('rate limit')) return strings.hazard.voteLimit;
  return strings.hazard.voteError;
}
