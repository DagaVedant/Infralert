import { copyText } from './serviceRequestText';

export type ShareResult = 'shared' | 'copied' | 'failed' | 'cancelled';

/** Link to one hazard. It carries only the id, never reporter or device data. */
export function hazardShareUrl(id: string, origin: string): string {
  return `${origin}/hazard/${encodeURIComponent(id)}`;
}

/** Opens the share sheet when the phone has one, otherwise copies the link. */
export function shareHazardLink(title: string, url: string): Promise<ShareResult> {
  return share({ title, url }, url);
}

/** Shares words only. A trip stays on the phone, so there is no link to it. */
export function shareSummary(title: string, text: string): Promise<ShareResult> {
  return share({ title, text }, text);
}

async function share(data: ShareData, copy: string): Promise<ShareResult> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(copy)) ? 'copied' : 'failed';
}
