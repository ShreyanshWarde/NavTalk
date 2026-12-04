export type TravelMode = 'DRIVE' | 'TWO_WHEELER' | 'WALK';
export type ListeningMode = 'VAD_HANDS_FREE' | 'PUSH_TO_TALK';
export type NavigationStatus =
  | 'IDLE'
  | 'SETUP'
  | 'NAVIGATING'
  | 'REROUTING'
  | 'ARRIVED'
  | 'STOPPED';

export type SimulatorSpeed = 1 | 2 | 5;

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface NormalizedRouteStep {
  stepIndex: number;
  distanceMeters: number;
  staticDurationSeconds: number;
  encodedPolyline: string;
  /** GeoJSON order: [longitude, latitude] for Turf.js */
  decodedPath: [number, number][];
  startLocation: LatLng;
  endLocation: LatLng;
  maneuver: string;
  rawInstruction: string;
  localizedDistanceText: string;
  announcedThresholds: {
    far: boolean;
    near: boolean;
    final: boolean;
  };
}

export interface NormalizedRoute {
  routeId: string;
  totalDistanceMeters: number;
  totalDurationSeconds: number;
  encodedPolyline: string;
  /** GeoJSON order: [longitude, latitude] for Turf.js */
  decodedPath: [number, number][];
  steps: NormalizedRouteStep[];
  destinationName: string;
  travelMode: TravelMode;
  destination: LatLng;
}

export interface SpokenInstructionRecord {
  timestamp: number;
  stepIndex: number;
  text: string;
  distanceAtAnnouncementMeters: number;
}

export interface LiveTelemetry {
  currentLocation: LatLng | null;
  headingDegrees: number | null;
  speedMetersPerSecond: number;
  accuracyMeters: number;
  snappedLocation: LatLng | null;
  distanceFromRouteMeters: number;
  isOffRoute: boolean;
  offRouteConsecutiveTicks: number;
  distanceToManeuverMeters: number;
}

export interface PlaceSuggestion {
  placeId: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
}

export interface ThresholdCrossing {
  level: 'far' | 'near' | 'final';
  stepIndex: number;
  distanceMeters: number;
  maneuver: string;
  instruction: string;
  followUp: string | null;
}

export interface SpatialTickResult {
  telemetry: Partial<LiveTelemetry>;
  advancedStep: boolean;
  arrived: boolean;
  shouldReroute: boolean;
  thresholdCrossing: ThresholdCrossing | null;
  currentStepIndex: number;
}
