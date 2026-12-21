import { DEFAULT_TRAVEL_SPEED_KMPH } from "./constants.js";

export interface GeoPoint {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Computes great-circle distance between two lat/lng points using the Haversine formula.
 */
export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Number((EARTH_RADIUS_KM * c).toFixed(2));
}

export interface EtaInput {
  restaurant: GeoPoint;
  user: GeoPoint;
  prepMinutesList: readonly number[];
  totalItemCount?: number;
  travelSpeedKmph?: number;
}

export interface EtaBreakdown {
  distanceKm: number;
  travelMinutes: number;
  prepMinutes: number;
  multiItemBufferMinutes: number;
  etaMinutes: number;
  travelSpeedKmph: number;
}

/**
 * Shared deterministic ETA calculation used consistently across search, menu, cart, preview, and order tracking.
 *
 * Formula:
 * - prepMinutes = max(prep_minutes across items; default 15 if empty)
 * - multiItemBufferMinutes = min(max(0, totalItemCount - 1) * 1, 8) (small parallel-kitchen overhead)
 * - travelMinutes = max(1, ceil((distanceKm / travelSpeedKmph) * 60)) (0 if same exact point)
 * - etaMinutes = prepMinutes + multiItemBufferMinutes + travelMinutes
 */
export function calculateEta(input: EtaInput): EtaBreakdown {
  const speed = input.travelSpeedKmph ?? DEFAULT_TRAVEL_SPEED_KMPH;
  const distanceKm = haversineDistanceKm(input.restaurant, input.user);
  const travelMinutes =
    distanceKm <= 0 ? 0 : Math.max(1, Math.ceil((distanceKm / speed) * 60));
  const prepMinutes =
    input.prepMinutesList.length > 0 ? Math.max(...input.prepMinutesList) : 15;
  const totalItems = input.totalItemCount ?? input.prepMinutesList.length;
  const multiItemBufferMinutes = Math.min(Math.max(0, totalItems - 1), 8);

  return {
    distanceKm,
    travelMinutes,
    prepMinutes,
    multiItemBufferMinutes,
    etaMinutes: prepMinutes + multiItemBufferMinutes + travelMinutes,
    travelSpeedKmph: speed,
  };
}
