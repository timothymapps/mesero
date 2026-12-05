// Restaurant location rules (T1500), shared by the owner form, the Server Actions and the worker's "Cómo llegar".
// Pure values only: no database, no session. Who may SEE a location is decided in server/authz (revealLocation).
import { townName } from '@mesero/contracts';

/**
 * Puerto Rico's bounding box: the main island, Vieques and Culebra (and the small islands off the west coast), with a
 * small margin. A pin outside it is refused.
 */
export const PR_BOUNDS = { minLat: 17.8, maxLat: 18.6, minLng: -67.35, maxLng: -65.15 } as const;

/** PR ZIP codes are 006xx, 007xx and 009xx; ZIP+4 is accepted. */
export const PR_ZIP = /^00[679]\d{2}(-\d{4})?$/;

export function isInPuertoRico(lat: number, lng: number): boolean {
  return lat >= PR_BOUNDS.minLat && lat <= PR_BOUNDS.maxLat && lng >= PR_BOUNDS.minLng && lng <= PR_BOUNDS.maxLng;
}

/** A coordinate typed or pasted by the owner: '' or missing → null; anything not a finite number → NaN. */
export function parseCoordinate(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : Number.NaN;
  if (typeof value !== 'string') return Number.NaN;
  const text = value.trim().replace(/°/g, '');
  if (!text) return null;
  if (!/^-?\d{1,3}(\.\d+)?$/.test(text)) return Number.NaN;
  return Number(text);
}

/** "18.4655, -66.1057" (as Google Maps copies it) → both numbers; anything else → null. */
export function splitCoordinatePair(text: string): { latitude: string; longitude: string } | null {
  const m = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?\s*$/.exec(text);
  return m ? { latitude: m[1]!, longitude: m[2]! } : null;
}

export type LocationField = 'addressLine' | 'addressLine2' | 'zipCode' | 'latitude' | 'longitude';
export type LocationIssue = { field: LocationField; code: 'required' | 'zipRequired' | 'zipCode' | 'pinIncomplete' | 'pinOutside' };

export interface LocationInput {
  addressLine?: string | null;
  zipCode?: string | null;
  latitude?: unknown;
  longitude?: unknown;
}

/**
 * The owner must give a full address (address line + PR ZIP) or a pin inside Puerto Rico; both is fine. Returns the
 * problems found (empty when the location is valid).
 */
export function locationIssues(input: LocationInput): LocationIssue[] {
  const issues: LocationIssue[] = [];
  const address = (input.addressLine ?? '').trim();
  const zip = (input.zipCode ?? '').trim();
  const lat = parseCoordinate(input.latitude);
  const lng = parseCoordinate(input.longitude);

  if (zip && !PR_ZIP.test(zip)) issues.push({ field: 'zipCode', code: 'zipCode' });

  let pin = false;
  if (lat !== null || lng !== null) {
    if (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng)) {
      issues.push({ field: lat === null || Number.isNaN(lat) ? 'latitude' : 'longitude', code: 'pinIncomplete' });
    } else if (!isInPuertoRico(lat, lng)) {
      issues.push({ field: 'latitude', code: 'pinOutside' });
    } else {
      pin = true;
    }
  }
  const fullAddress = address !== '' && PR_ZIP.test(zip);
  if (!pin && !fullAddress && issues.length === 0) {
    issues.push(address && !zip ? { field: 'zipCode', code: 'zipRequired' } : { field: 'addressLine', code: 'required' });
  }
  return issues;
}

export interface MapsLocation {
  townCode: string;
  addressLine: string | null;
  addressLine2: string | null;
  zipCode: string | null;
  latitude: number | null;
  longitude: number | null;
}

/** The address as one line: "Calle Luna 12, Local 3, San Juan, PR 00901". Null without an address line. */
export function addressText(loc: MapsLocation): string | null {
  if (!loc.addressLine) return null;
  const town = townName(loc.townCode) ?? loc.townCode;
  return [loc.addressLine, loc.addressLine2, town, loc.zipCode ? `PR ${loc.zipCode}` : 'PR'].filter(Boolean).join(', ');
}

/**
 * "Abrir en mapas": a Google Maps search URL (opens the Maps app on phones that have it). The pin wins when there is
 * one (more exact than a street address); otherwise the address text. Null when there is neither.
 */
export function mapsUrl(loc: MapsLocation): string | null {
  const base = 'https://www.google.com/maps/search/?api=1&query=';
  if (loc.latitude !== null && loc.longitude !== null && Number.isFinite(loc.latitude) && Number.isFinite(loc.longitude)) {
    return `${base}${loc.latitude.toFixed(6)},${loc.longitude.toFixed(6)}`;
  }
  const text = addressText(loc);
  return text ? `${base}${encodeURIComponent(text)}` : null;
}
