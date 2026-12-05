'use client';

import { create } from 'zustand';
import type {
  LatLng,
  ListeningMode,
  LiveTelemetry,
  NavigationStatus,
  NormalizedRoute,
  PlaceSuggestion,
  SimulatorSpeed,
  SpokenInstructionRecord,
  TravelMode,
} from '@/types/navigation';
import type { TranscriptEntry, VoiceOrbState } from '@/types/gemini-live';
import type { RecentDestination } from '@/lib/local-preferences';

interface NavState {
  // Setup
  origin: LatLng | null;
  originLabel: string;
  destination: LatLng | null;
  destinationName: string;
  destinationSecondaryText: string;
  destinationPlaceId: string | null;
  recentDestinations: RecentDestination[];
  travelMode: TravelMode;
  listeningMode: ListeningMode;
  placeSuggestions: PlaceSuggestion[];
  isSearchingPlaces: boolean;

  // Route & navigation
  route: NormalizedRoute | null;
  currentStepIndex: number;
  navigationStatus: NavigationStatus;
  isRerouting: boolean;
  spokenHistory: SpokenInstructionRecord[];
  distanceToManeuverMeters: number;

  // Telemetry
  telemetry: LiveTelemetry;

  // Simulator
  simulatorEnabled: boolean;
  simulatorPlaying: boolean;
  simulatorSpeed: SimulatorSpeed;
  simulatorProgressMeters: number;

  // Voice / UI
  voiceOrbState: VoiceOrbState;
  isUserSpeaking: boolean;
  isAiSpeaking: boolean;
  isMuted: boolean;
  pocketMode: boolean;
  transcriptOpen: boolean;
  transcript: TranscriptEntry[];
  voiceName: string;
  errorMessage: string | null;
  isStarting: boolean;

  // Actions
  setOrigin: (loc: LatLng | null, label?: string) => void;
  setDestination: (
    loc: LatLng | null,
    name?: string,
    placeId?: string | null,
    secondaryText?: string
  ) => void;
  setRecentDestinations: (destinations: RecentDestination[]) => void;
  setTravelMode: (mode: TravelMode) => void;
  setListeningMode: (mode: ListeningMode) => void;
  setPlaceSuggestions: (suggestions: PlaceSuggestion[]) => void;
  setIsSearchingPlaces: (v: boolean) => void;
  setRoute: (route: NormalizedRoute | null) => void;
  setCurrentStepIndex: (index: number) => void;
  setNavigationStatus: (status: NavigationStatus) => void;
  setIsRerouting: (v: boolean) => void;
  addSpokenInstruction: (record: SpokenInstructionRecord) => void;
  setDistanceToManeuver: (meters: number) => void;
  updateTelemetry: (partial: Partial<LiveTelemetry>) => void;
  setSimulatorEnabled: (v: boolean) => void;
  setSimulatorPlaying: (v: boolean) => void;
  setSimulatorSpeed: (speed: SimulatorSpeed) => void;
  setSimulatorProgress: (meters: number) => void;
  setVoiceOrbState: (state: VoiceOrbState) => void;
  setIsUserSpeaking: (v: boolean) => void;
  setIsAiSpeaking: (v: boolean) => void;
  setIsMuted: (v: boolean) => void;
  toggleMute: () => void;
  setPocketMode: (v: boolean) => void;
  setTranscriptOpen: (v: boolean) => void;
  addTranscript: (entry: Omit<TranscriptEntry, 'id'>) => void;
  setVoiceName: (name: string) => void;
  setErrorMessage: (msg: string | null) => void;
  setIsStarting: (v: boolean) => void;
  resetNavigation: () => void;
  markThresholdAnnounced: (
    stepIndex: number,
    level: 'far' | 'near' | 'final'
  ) => void;
}

const initialTelemetry: LiveTelemetry = {
  currentLocation: null,
  headingDegrees: null,
  speedMetersPerSecond: 0,
  accuracyMeters: 0,
  snappedLocation: null,
  distanceFromRouteMeters: 0,
  isOffRoute: false,
  offRouteConsecutiveTicks: 0,
  distanceToManeuverMeters: 0,
};

export const useNavStore = create<NavState>((set, get) => ({
  origin: null,
  originLabel: 'Current GPS Location',
  destination: null,
  destinationName: '',
  destinationSecondaryText: '',
  destinationPlaceId: null,
  recentDestinations: [],
  travelMode: 'DRIVE',
  listeningMode: 'VAD_HANDS_FREE',
  placeSuggestions: [],
  isSearchingPlaces: false,

  route: null,
  currentStepIndex: 0,
  navigationStatus: 'SETUP',
  isRerouting: false,
  spokenHistory: [],
  distanceToManeuverMeters: 0,

  telemetry: { ...initialTelemetry },

  simulatorEnabled: false,
  simulatorPlaying: false,
  simulatorSpeed: 1,
  simulatorProgressMeters: 0,

  voiceOrbState: 'idle',
  isUserSpeaking: false,
  isAiSpeaking: false,
  isMuted: false,
  pocketMode: false,
  transcriptOpen: false,
  transcript: [],
  voiceName: 'Puck',
  errorMessage: null,
  isStarting: false,

  setOrigin: (loc, label) =>
    set({
      origin: loc,
      ...(label !== undefined ? { originLabel: label } : {}),
    }),
  setDestination: (loc, name, placeId, secondaryText) =>
    set({
      destination: loc,
      ...(name !== undefined ? { destinationName: name } : {}),
      ...(placeId !== undefined ? { destinationPlaceId: placeId } : {}),
      ...(secondaryText !== undefined
        ? { destinationSecondaryText: secondaryText }
        : {}),
    }),
  setRecentDestinations: (recentDestinations) => set({ recentDestinations }),
  setTravelMode: (mode) => set({ travelMode: mode }),
  setListeningMode: (mode) => set({ listeningMode: mode }),
  setPlaceSuggestions: (suggestions) => set({ placeSuggestions: suggestions }),
  setIsSearchingPlaces: (v) => set({ isSearchingPlaces: v }),
  setRoute: (route) =>
    set({
      route,
      currentStepIndex: 0,
      spokenHistory: [],
      simulatorProgressMeters: 0,
    }),
  setCurrentStepIndex: (index) => set({ currentStepIndex: index }),
  setNavigationStatus: (status) => set({ navigationStatus: status }),
  setIsRerouting: (v) => set({ isRerouting: v }),
  addSpokenInstruction: (record) =>
    set((s) => ({ spokenHistory: [...s.spokenHistory.slice(-20), record] })),
  setDistanceToManeuver: (meters) =>
    set({
      distanceToManeuverMeters: meters,
      telemetry: { ...get().telemetry, distanceToManeuverMeters: meters },
    }),
  updateTelemetry: (partial) =>
    set((s) => ({ telemetry: { ...s.telemetry, ...partial } })),
  setSimulatorEnabled: (v) => set({ simulatorEnabled: v }),
  setSimulatorPlaying: (v) => set({ simulatorPlaying: v }),
  setSimulatorSpeed: (speed) => set({ simulatorSpeed: speed }),
  setSimulatorProgress: (meters) => set({ simulatorProgressMeters: meters }),
  setVoiceOrbState: (state) => set({ voiceOrbState: state }),
  setIsUserSpeaking: (v) => set({ isUserSpeaking: v }),
  setIsAiSpeaking: (v) => set({ isAiSpeaking: v }),
  setIsMuted: (v) => set({ isMuted: v }),
  toggleMute: () => set((s) => ({ isMuted: !s.isMuted })),
  setPocketMode: (v) => set({ pocketMode: v }),
  setTranscriptOpen: (v) => set({ transcriptOpen: v }),
  addTranscript: (entry) =>
    set((s) => ({
      transcript: [
        ...s.transcript.slice(-100),
        { ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
      ],
    })),
  setVoiceName: (name) => set({ voiceName: name }),
  setErrorMessage: (msg) => set({ errorMessage: msg }),
  setIsStarting: (v) => set({ isStarting: v }),
  resetNavigation: () =>
    set({
      navigationStatus: 'SETUP',
      route: null,
      currentStepIndex: 0,
      isRerouting: false,
      spokenHistory: [],
      distanceToManeuverMeters: 0,
      telemetry: { ...initialTelemetry },
      simulatorPlaying: false,
      simulatorProgressMeters: 0,
      voiceOrbState: 'idle',
      isUserSpeaking: false,
      isAiSpeaking: false,
      isMuted: false,
      pocketMode: false,
      isStarting: false,
      errorMessage: null,
    }),
  markThresholdAnnounced: (stepIndex, level) =>
    set((s) => {
      if (!s.route) return s;
      const steps = s.route.steps.map((step) => {
        if (step.stepIndex !== stepIndex) return step;
        return {
          ...step,
          announcedThresholds: {
            ...step.announcedThresholds,
            [level]: true,
          },
        };
      });
      return { route: { ...s.route, steps } };
    }),
}));
