import type { ListeningMode, TravelMode } from '@/types/navigation';

const PREFS_KEY = 'navtalk_preferences_v1';
const RECENT_DESTS_KEY = 'navtalk_recent_destinations_v1';
const MAX_RECENT_DESTINATIONS = 5;

export interface NavPreferences {
  travelMode: TravelMode;
  listeningMode: ListeningMode;
}

export interface RecentDestination {
  placeId: string;
  mainText: string;
  secondaryText: string;
  fullText: string;
  timestamp: number;
}

const VALID_TRAVEL_MODES: TravelMode[] = ['DRIVE', 'TWO_WHEELER', 'WALK'];
const VALID_LISTENING_MODES: ListeningMode[] = [
  'VAD_HANDS_FREE',
  'PUSH_TO_TALK',
];

export function loadPreferences(): Partial<NavPreferences> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<NavPreferences>;
    const result: Partial<NavPreferences> = {};
    if (parsed.travelMode && VALID_TRAVEL_MODES.includes(parsed.travelMode)) {
      result.travelMode = parsed.travelMode;
    }
    if (
      parsed.listeningMode &&
      VALID_LISTENING_MODES.includes(parsed.listeningMode)
    ) {
      result.listeningMode = parsed.listeningMode;
    }
    return result;
  } catch {
    return {};
  }
}

export function savePreferences(prefs: NavPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function loadRecentDestinations(): RecentDestination[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_DESTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (d): d is RecentDestination =>
          Boolean(d && typeof d.mainText === 'string' && typeof d.placeId === 'string')
      )
      .slice(0, MAX_RECENT_DESTINATIONS);
  } catch {
    return [];
  }
}

export function saveRecentDestination(
  dest: Omit<RecentDestination, 'timestamp'>
): RecentDestination[] {
  if (typeof window === 'undefined' || !dest.mainText.trim()) {
    return loadRecentDestinations();
  }
  const existing = loadRecentDestinations();
  const key = dest.placeId || dest.mainText.toLowerCase();
  const filtered = existing.filter(
    (item) => (item.placeId || item.mainText.toLowerCase()) !== key
  );
  const next: RecentDestination[] = [
    { ...dest, timestamp: Date.now() },
    ...filtered,
  ].slice(0, MAX_RECENT_DESTINATIONS);

  try {
    window.localStorage.setItem(RECENT_DESTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function removeRecentDestination(
  placeId: string,
  mainText: string
): RecentDestination[] {
  if (typeof window === 'undefined') return [];
  const key = placeId || mainText.toLowerCase();
  const next = loadRecentDestinations().filter(
    (item) => (item.placeId || item.mainText.toLowerCase()) !== key
  );
  try {
    window.localStorage.setItem(RECENT_DESTS_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}
