import { copyText } from './serviceRequestText';

export type ShareResult = 'shared' | 'copied' | 'failed' | 'cancelled';

/** Link to one hazard. It carries only the id, never reporter or device data. */
export function hazardShareUrl(id: string, origin: string): string {
  return `${origin}/hazard/${encodeURIComponent(id)}`;
}

/** Opens the share sheet when the phone has one, otherwise copies the link. */
export async function shareHazardLink(title: string, url: string): Promise<ShareResult> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, url });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(url)) ? 'copied' : 'failed';
}
