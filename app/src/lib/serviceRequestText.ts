import { localDay } from './format';
import type { Hazard } from '../data/types';

const categoryNames: Record<Hazard['category'], string> = {
  pothole: 'Pothole',
  crack: 'Road crack',
  debris: 'Debris in the road',
  signal: 'Traffic signal problem',
  animal: 'Animal in the road',
  other: 'Road hazard',
};

type RequestHazard = Pick<Hazard, 'category' | 'title' | 'lat' | 'lon' | 'severity' | 'first_seen'>;

export function buildServiceRequestText(hazard: RequestHazard): string {
  const lines = [`Service request: ${categoryNames[hazard.category]}`];
  if (hazard.title.trim()) lines.push(`Road: ${hazard.title.trim()}`);
  if (Number.isFinite(hazard.lat) && Number.isFinite(hazard.lon)) {
    lines.push(`Location: ${hazard.lat.toFixed(5)}, ${hazard.lon.toFixed(5)}`);
    lines.push(`Map: https://www.google.com/maps?q=${hazard.lat.toFixed(5)},${hazard.lon.toFixed(5)}`);
  }
  if (hazard.severity) lines.push(`Severity: ${hazard.severity}`);
  const first = new Date(hazard.first_seen);
  if (!Number.isNaN(first.getTime())) lines.push(`First seen: ${localDay(first)}`);
  lines.push('Reported with Infralert. Please inspect and repair.');
  return lines.join('\n');
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}
