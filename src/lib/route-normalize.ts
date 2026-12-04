import { decode } from '@googlemaps/polyline-codec';
import type {
  LatLng,
  NormalizedRoute,
  NormalizedRouteStep,
  TravelMode,
} from '@/types/navigation';

function cleanInstruction(raw: string | undefined): string {
  if (!raw) return 'Continue straight';
  return raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' — ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodePath(encoded: string | undefined): [number, number][] {
  if (!encoded) return [];
  // decode returns [lat, lng]; Turf needs [lng, lat]
  return decode(encoded).map(([lat, lng]) => [lng, lat] as [number, number]);
}

function parseDurationSeconds(duration: string | undefined): number {
  if (!duration) return 0;
  const match = duration.match(/^(\d+(?:\.\d+)?)s$/);
  return match ? Math.round(Number(match[1])) : 0;
}

interface GoogleStep {
  distanceMeters?: number;
  staticDuration?: string;
  polyline?: { encodedPolyline?: string };
  startLocation?: { latLng?: LatLng };
  endLocation?: { latLng?: LatLng };
  navigationInstruction?: {
    maneuver?: string;
    instructions?: string;
  };
  localizedValues?: {
    distance?: { text?: string };
  };
}

interface GoogleRoute {
  distanceMeters?: number;
  duration?: string;
  polyline?: { encodedPolyline?: string };
  legs?: Array<{ steps?: GoogleStep[] }>;
}

export function normalizeGoogleRoute(
  googleRoute: GoogleRoute,
  travelMode: TravelMode,
  destinationName: string,
  destination: LatLng
): NormalizedRoute {
  const steps: NormalizedRouteStep[] = [];
  let stepIndex = 0;

  for (const leg of googleRoute.legs ?? []) {
    for (const step of leg.steps ?? []) {
      const encoded = step.polyline?.encodedPolyline ?? '';
      steps.push({
        stepIndex,
        distanceMeters: step.distanceMeters ?? 0,
        staticDurationSeconds: parseDurationSeconds(step.staticDuration),
        encodedPolyline: encoded,
        decodedPath: decodePath(encoded),
        startLocation: step.startLocation?.latLng ?? {
          latitude: 0,
          longitude: 0,
        },
        endLocation: step.endLocation?.latLng ?? {
          latitude: 0,
          longitude: 0,
        },
        maneuver: step.navigationInstruction?.maneuver ?? 'STRAIGHT',
        rawInstruction: cleanInstruction(
          step.navigationInstruction?.instructions
        ),
        localizedDistanceText:
          step.localizedValues?.distance?.text ??
          `${step.distanceMeters ?? 0} m`,
        announcedThresholds: { far: false, near: false, final: false },
      });
      stepIndex += 1;
    }
  }

  const encodedPolyline = googleRoute.polyline?.encodedPolyline ?? '';

  return {
    routeId: `route-${Date.now()}`,
    totalDistanceMeters: googleRoute.distanceMeters ?? 0,
    totalDurationSeconds: parseDurationSeconds(googleRoute.duration),
    encodedPolyline,
    decodedPath: decodePath(encodedPolyline),
    steps,
    destinationName,
    travelMode,
    destination,
  };
}
