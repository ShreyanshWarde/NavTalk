export type VoiceOrbState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'push_to_talk'
  | 'muted'
  | 'disconnected';

export type TranscriptRole = 'user' | 'assistant' | 'system';

export interface TranscriptEntry {
  id: string;
  role: TranscriptRole;
  text: string;
  timestamp: number;
}

export interface NavigationContextPayload {
  status: string;
  travelMode: string;
  speedKmh: number;
  distanceToCurrentManeuverMeters: number;
  currentStep: {
    stepIndex: number;
    maneuver: string;
    instruction: string;
    totalStepLengthMeters: number;
  } | null;
  nextStepAfterThis: {
    stepIndex: number;
    distanceAfterTurnMeters: number;
    maneuver: string;
    instruction: string;
  } | null;
  remainingTripDistanceMeters: number;
  remainingTripMinutes: number;
  isOffRoute: boolean;
  lastSpokenAnnouncements: Array<{
    secondsAgo: number;
    text: string;
  }>;
}

export interface UpcomingStepPayload {
  stepIndex: number;
  distanceMeters: number;
  durationSeconds: number;
  maneuver: string;
  instruction: string;
}

export type ControlNavigationAction =
  | 'FORCE_REROUTE'
  | 'STOP_NAVIGATION'
  | 'TOGGLE_MUTE';

export interface GeminiLiveConfig {
  model: string;
  voiceName: string;
}
