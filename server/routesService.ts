import type { Coordinates, FuelConfig, RouteFuelResult } from '../src/domain/types.ts';
import { calculateFuelSplit, estimateRoadDistanceFallbackKm } from '../src/domain/matchmaking.ts';

interface CachedRoute {
  oneWayDistanceKm: number;
  estimatedDurationMinutes: number;
  encodedPolyline?: string;
  routeSource: 'google_routes_api' | 'road_estimate_fallback';
}

const routeCache: Record<string, CachedRoute> = {};

function makeRouteKey(origin: Coordinates, dest: Coordinates): string {
  return `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${dest.lat.toFixed(4)},${dest.lng.toFixed(4)}`;
}

export interface RouteCalculationResponse {
  result: RouteFuelResult;
  quotaExceeded: boolean;
}

/**
 * Calls Google Maps Platform Routes API v2 (computeRoutes) with travelMode: "DRIVE"
 * so light trucks/pickups strictly follow drivable roads (PRD Section 6).
 * Includes mandatory attribution header X-Goog-Maps-Solution-ID: gmp_mcp_codeassist_v1_aistudio
 * and request deduplication to conserve Demo Key quota.
 */
export async function computeRoadRouteAndFuel(
  origin: Coordinates,
  dest: Coordinates,
  fuelConfig: FuelConfig
): Promise<RouteCalculationResponse> {
  const cacheKey = makeRouteKey(origin, dest);
  const cached = routeCache[cacheKey];
  if (cached) {
    return {
      result: calculateFuelSplit(
        cached.oneWayDistanceKm,
        fuelConfig,
        cached.estimatedDurationMinutes,
        cached.routeSource,
        cached.encodedPolyline
      ),
      quotaExceeded: false,
    };
  }

  const apiKey = process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_API_KEY;
  if (apiKey && apiKey !== 'MY_GOOGLE_MAPS_API_KEY') {
    try {
      const response = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline',
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
        body: JSON.stringify({
          origin: {
            location: {
              latLng: {
                latitude: origin.lat,
                longitude: origin.lng,
              },
            },
          },
          destination: {
            location: {
              latLng: {
                latitude: dest.lat,
                longitude: dest.lng,
              },
            },
          },
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_AWARE',
          computeAlternativeRoutes: false,
          routeModifiers: {
            avoidTolls: false,
            avoidHighways: false,
            avoidFerries: true,
          },
          languageCode: 'id-ID',
          units: 'METRIC',
        }),
      });

      if (response.status === 429) {
        const fallbackKm = estimateRoadDistanceFallbackKm(origin, dest);
        return {
          result: calculateFuelSplit(fallbackKm, fuelConfig, undefined, 'road_estimate_fallback'),
          quotaExceeded: true,
        };
      }

      if (response.ok) {
        const payload = (await response.json()) as {
          routes?: Array<{
            distanceMeters?: number;
            duration?: string;
            polyline?: { encodedPolyline?: string };
          }>;
          error?: { status?: string };
        };

        if (payload.error?.status === 'RESOURCE_EXHAUSTED') {
          const fallbackKm = estimateRoadDistanceFallbackKm(origin, dest);
          return {
            result: calculateFuelSplit(fallbackKm, fuelConfig, undefined, 'road_estimate_fallback'),
            quotaExceeded: true,
          };
        }

        const primaryRoute = payload.routes?.[0];
        if (primaryRoute && typeof primaryRoute.distanceMeters === 'number' && primaryRoute.distanceMeters > 0) {
          const oneWayDistanceKm = Math.round((primaryRoute.distanceMeters / 1000) * 10) / 10;
          const seconds = primaryRoute.duration
            ? parseInt(primaryRoute.duration.replace('s', ''), 10)
            : Math.round((oneWayDistanceKm / 48) * 3600);
          const estimatedDurationMinutes = Math.max(5, Math.round(seconds / 60));
          const encodedPolyline = primaryRoute.polyline?.encodedPolyline;

          routeCache[cacheKey] = {
            oneWayDistanceKm,
            estimatedDurationMinutes,
            encodedPolyline,
            routeSource: 'google_routes_api',
          };

          return {
            result: calculateFuelSplit(
              oneWayDistanceKm,
              fuelConfig,
              estimatedDurationMinutes,
              'google_routes_api',
              encodedPolyline
            ),
            quotaExceeded: false,
          };
        }
      }
    } catch (err) {
      console.warn('Routes API request failed, falling back to calibrated road estimate:', err);
    }
  }

  const fallbackKm = estimateRoadDistanceFallbackKm(origin, dest);
  routeCache[cacheKey] = {
    oneWayDistanceKm: fallbackKm,
    estimatedDurationMinutes: Math.max(10, Math.round((fallbackKm / 48) * 60)),
    routeSource: 'road_estimate_fallback',
  };
  return {
    result: calculateFuelSplit(fallbackKm, fuelConfig, undefined, 'road_estimate_fallback'),
    quotaExceeded: false,
  };
}
