import * as turf from '@turf/turf';
import type { Feature, LineString, Point } from 'geojson';
import type {
  LatLng,
  NormalizedRoute,
  NormalizedRouteStep,
  SpatialTickResult,
  ThresholdCrossing,
} from '@/types/navigation';

/** Convert LatLng to Turf Point. GeoJSON order is [lng, lat]. */
export function toTurfPoint(loc: LatLng): Feature<Point> {
  return turf.point([loc.longitude, loc.latitude]);
}

export function toLatLng(coords: [number, number] | number[]): LatLng {
  return { longitude: coords[0], latitude: coords[1] };
}

function pathToLine(path: [number, number][]): Feature<LineString> {
  if (path.length < 2) {
    const p = path[0] ?? [0, 0];
    return turf.lineString([p, p]);
  }
  return turf.lineString(path);
}

function remainingDistanceAlongStep(
  step: NormalizedRouteStep,
  snapped: Feature<Point>
): number {
  const line = pathToLine(step.decodedPath);
  const nearest = turf.nearestPointOnLine(line, snapped, { units: 'meters' });
  const location = nearest.properties?.location ?? 0;
  const total = turf.length(line, { units: 'meters' });
  return Math.max(0, total - location);
}

function distanceToPath(
  userPoint: Feature<Point>,
  path: [number, number][]
): { distance: number; snapped: Feature<Point> } {
  const line = pathToLine(path);
  const nearest = turf.nearestPointOnLine(line, userPoint, { units: 'meters' });
  return {
    distance: nearest.properties?.dist ?? Infinity,
    snapped: nearest,
  };
}

function buildFollowUp(
  route: NormalizedRoute,
  stepIndex: number
): string | null {
  const next = route.steps[stepIndex + 1];
  if (!next) return null;
  if (next.distanceMeters <= 80) {
    return `Immediately followed in ${Math.round(next.distanceMeters)}m by: ${next.rawInstruction}`;
  }
  return `None (next step is ${Math.round(next.distanceMeters)}m long).`;
}

function evaluateThresholds(
  step: NormalizedRouteStep,
  distanceToManeuver: number,
  speedMps: number,
  route: NormalizedRoute
): ThresholdCrossing | null {
  const farDist = Math.max(350, Math.round(speedMps * 25));
  const nearDist = Math.max(120, Math.round(speedMps * 10));
  const finalDist = Math.max(30, Math.round(speedMps * 3.5));

  const followUp = buildFollowUp(route, step.stepIndex);
  const followUpForTrigger =
    followUp && followUp.startsWith('Immediately') ? followUp : null;

  const base = {
    stepIndex: step.stepIndex,
    distanceMeters: distanceToManeuver,
    maneuver: step.maneuver,
    instruction: step.rawInstruction,
    followUp: followUpForTrigger,
  };

  if (
    !step.announcedThresholds.final &&
    distanceToManeuver <= finalDist
  ) {
    return { ...base, level: 'final' };
  }

  if (
    !step.announcedThresholds.near &&
    distanceToManeuver <= nearDist &&
    step.distanceMeters >= 140
  ) {
    return { ...base, level: 'near' };
  }

  if (
    !step.announcedThresholds.far &&
    distanceToManeuver <= farDist &&
    step.distanceMeters >= 400
  ) {
    return { ...base, level: 'far' };
  }

  return null;
}

export interface SpatialTickInput {
  rawGps: LatLng;
  speedMps: number;
  accuracyMeters: number;
  headingDegrees: number | null;
  route: NormalizedRoute;
  currentStepIndex: number;
  offRouteConsecutiveTicks: number;
  isRerouting: boolean;
  isFirstFix?: boolean;
}

/**
 * Deterministic 1Hz spatial loop — never delegate geometry to the LLM.
 */
export function processSpatialTick(input: SpatialTickInput): SpatialTickResult {
  const {
    rawGps,
    speedMps,
    accuracyMeters,
    headingDegrees,
    route,
    isRerouting,
    isFirstFix = false,
  } = input;

  let { currentStepIndex, offRouteConsecutiveTicks } = input;

  // GPS noise filter
  if (!isFirstFix && accuracyMeters > 65) {
    return {
      telemetry: {
        currentLocation: rawGps,
        accuracyMeters,
        speedMetersPerSecond: speedMps,
        headingDegrees,
      },
      advancedStep: false,
      arrived: false,
      shouldReroute: false,
      thresholdCrossing: null,
      currentStepIndex,
    };
  }

  const userPoint = toTurfPoint(rawGps);
  const activeStep = route.steps[currentStepIndex];
  const nextStep = route.steps[currentStepIndex + 1];

  if (!activeStep) {
    return {
      telemetry: {
        currentLocation: rawGps,
        accuracyMeters,
        speedMetersPerSecond: speedMps,
        headingDegrees,
        isOffRoute: false,
        offRouteConsecutiveTicks: 0,
        distanceToManeuverMeters: 0,
      },
      advancedStep: false,
      arrived: true,
      shouldReroute: false,
      thresholdCrossing: null,
      currentStepIndex,
    };
  }

  // Snap to active (+ next) step
  const activeSnap = distanceToPath(userPoint, activeStep.decodedPath);
  let bestDistance = activeSnap.distance;
  let bestSnapped = activeSnap.snapped;

  if (nextStep) {
    const nextSnap = distanceToPath(userPoint, nextStep.decodedPath);
    if (nextSnap.distance < bestDistance) {
      bestDistance = nextSnap.distance;
      bestSnapped = nextSnap.snapped;
    }
  }

  // Also check full route for off-route robustness
  const routeSnap = distanceToPath(userPoint, route.decodedPath);
  if (routeSnap.distance < bestDistance) {
    bestDistance = routeSnap.distance;
  }

  const offRouteThreshold = route.travelMode === 'WALK' ? 30 : 45;
  const isOffRoute = bestDistance > offRouteThreshold;
  let shouldReroute = false;

  if (isOffRoute) {
    offRouteConsecutiveTicks += 1;
    if (offRouteConsecutiveTicks >= 3 && !isRerouting) {
      shouldReroute = true;
    }
  } else {
    offRouteConsecutiveTicks = 0;
  }

  const snappedLocation = toLatLng(
    bestSnapped.geometry.coordinates as [number, number]
  );

  let distanceToManeuver = remainingDistanceAlongStep(activeStep, bestSnapped);
  let advancedStep = false;
  let arrived = false;

  // Step advancement
  const advanceThreshold = route.travelMode === 'WALK' ? 10 : 18;
  let shouldAdvance = distanceToManeuver < advanceThreshold;

  if (!shouldAdvance && nextStep) {
    const nextDist = distanceToPath(userPoint, nextStep.decodedPath).distance;
    const pastEnd =
      turf.distance(bestSnapped, toTurfPoint(activeStep.endLocation), {
        units: 'meters',
      }) < 25;
    if (nextDist < 12 && pastEnd) {
      shouldAdvance = true;
    }
  }

  if (shouldAdvance && currentStepIndex < route.steps.length - 1) {
    currentStepIndex += 1;
    advancedStep = true;
    const newStep = route.steps[currentStepIndex];
    const newSnap = distanceToPath(userPoint, newStep.decodedPath);
    distanceToManeuver = remainingDistanceAlongStep(newStep, newSnap.snapped);
  } else if (
    currentStepIndex >= route.steps.length - 1 &&
    distanceToManeuver < 20
  ) {
    arrived = true;
  }

  const stepForThreshold = route.steps[currentStepIndex];
  const thresholdCrossing =
    !isOffRoute && stepForThreshold
      ? evaluateThresholds(stepForThreshold, distanceToManeuver, speedMps, route)
      : null;

  return {
    telemetry: {
      currentLocation: rawGps,
      headingDegrees,
      speedMetersPerSecond: speedMps,
      accuracyMeters,
      snappedLocation,
      distanceFromRouteMeters: bestDistance,
      isOffRoute,
      offRouteConsecutiveTicks,
      distanceToManeuverMeters: distanceToManeuver,
    },
    advancedStep,
    arrived,
    shouldReroute,
    thresholdCrossing,
    currentStepIndex,
  };
}

export function bearingBetween(a: LatLng, b: LatLng): number {
  return turf.bearing(toTurfPoint(a), toTurfPoint(b));
}

export function distanceMeters(a: LatLng, b: LatLng): number {
  return turf.distance(toTurfPoint(a), toTurfPoint(b), { units: 'meters' });
}

export function offsetPerpendicular(
  loc: LatLng,
  headingDegrees: number,
  meters: number
): LatLng {
  // Offset 90° from heading
  const bearing = (headingDegrees + 90) % 360;
  const destination = turf.destination(
    toTurfPoint(loc),
    meters / 1000,
    bearing,
    { units: 'kilometers' }
  );
  return toLatLng(destination.geometry.coordinates as [number, number]);
}
