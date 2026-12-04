import * as turf from '@turf/turf';
import type { LatLng, NormalizedRoute, SimulatorSpeed } from '@/types/navigation';
import { offsetPerpendicular, toLatLng, toTurfPoint } from '@/lib/spatial-engine';

const BASE_SPEED_MPS: Record<SimulatorSpeed, number> = {
  1: 40 / 3.6, // 40 km/h
  2: 80 / 3.6, // 80 km/h
  5: 160 / 3.6, // fast test
};

export interface SimulatorState {
  progressMeters: number;
  location: LatLng;
  headingDegrees: number;
  speedMps: number;
  isOffRouteDrift: boolean;
}

export interface SimulatorTickInput {
  route: NormalizedRoute;
  progressMeters: number;
  speed: SimulatorSpeed;
  playing: boolean;
  deltaSeconds: number;
  offRouteDriftActive: boolean;
  driftHeading: number | null;
}

/**
 * Advances a virtual GPS puck along the decoded route polyline.
 */
export function tickSimulator(input: SimulatorTickInput): SimulatorState {
  const {
    route,
    speed,
    playing,
    deltaSeconds,
    offRouteDriftActive,
    driftHeading,
  } = input;

  let progressMeters = input.progressMeters;
  const speedMps = BASE_SPEED_MPS[speed];

  if (playing && !offRouteDriftActive) {
    progressMeters += speedMps * deltaSeconds;
  }

  const totalLength = turf.length(
    turf.lineString(
      route.decodedPath.length >= 2
        ? route.decodedPath
        : [
            [route.destination.longitude, route.destination.latitude],
            [route.destination.longitude, route.destination.latitude],
          ]
    ),
    { units: 'meters' }
  );

  progressMeters = Math.min(progressMeters, Math.max(0, totalLength));

  const line = turf.lineString(
    route.decodedPath.length >= 2
      ? route.decodedPath
      : [
          [0, 0],
          [0.0001, 0],
        ]
  );

  const along = turf.along(line, progressMeters / 1000, { units: 'kilometers' });
  let location = toLatLng(along.geometry.coordinates as [number, number]);

  // Estimate heading from a small look-ahead
  const lookAhead = Math.min(progressMeters + 15, totalLength);
  const ahead = turf.along(line, lookAhead / 1000, { units: 'kilometers' });
  const aheadLoc = toLatLng(ahead.geometry.coordinates as [number, number]);
  let headingDegrees = turf.bearing(toTurfPoint(location), toTurfPoint(aheadLoc));
  if (Number.isNaN(headingDegrees)) headingDegrees = 0;

  if (offRouteDriftActive) {
    const heading = driftHeading ?? headingDegrees;
    location = offsetPerpendicular(location, heading, 80);
  }

  return {
    progressMeters,
    location,
    headingDegrees,
    speedMps: playing ? speedMps : 0,
    isOffRouteDrift: offRouteDriftActive,
  };
}

export function getSimulatorBaseSpeedKmh(speed: SimulatorSpeed): number {
  return Math.round(BASE_SPEED_MPS[speed] * 3.6);
}
