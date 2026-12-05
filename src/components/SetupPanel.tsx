'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bike,
  Car,
  Footprints,
  Loader2,
  MapPin,
  Mic,
  Navigation,
  Radio,
} from 'lucide-react';
import { useNavStore } from '@/store/useNavStore';
import type { TravelMode } from '@/types/navigation';

interface SetupPanelProps {
  onStart: () => void;
}

const TRAVEL_MODES: Array<{
  mode: TravelMode;
  label: string;
  icon: typeof Car;
}> = [
  { mode: 'DRIVE', label: 'Car', icon: Car },
  { mode: 'TWO_WHEELER', label: 'Two-Wheeler', icon: Bike },
  { mode: 'WALK', label: 'Walk', icon: Footprints },
];

export function SetupPanel({ onStart }: SetupPanelProps) {
  const {
    destinationName,
    destinationPlaceId,
    travelMode,
    listeningMode,
    simulatorEnabled,
    placeSuggestions,
    isSearchingPlaces,
    isStarting,
    errorMessage,
    origin,
    setDestination,
    setTravelMode,
    setListeningMode,
    setSimulatorEnabled,
    setPlaceSuggestions,
    setIsSearchingPlaces,
    setOrigin,
  } = useNavStore();

  const [query, setQuery] = useState(destinationName);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setOrigin(
          {
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          },
          'Current GPS Location'
        );
      },
      () => {
        // Default to Pune for simulator demos if GPS denied
        setOrigin(
          { latitude: 18.5204, longitude: 73.8567 },
          'Demo Origin (Pune)'
        );
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  }, [setOrigin]);

  const searchPlaces = useCallback(
    (input: string) => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      if (input.trim().length < 2) {
        setPlaceSuggestions([]);
        return;
      }
      debounceRef.current = setTimeout(async () => {
        setIsSearchingPlaces(true);
        try {
          const res = await fetch('/api/places/search', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              input,
              locationBias: origin ?? undefined,
            }),
          });
          const data = await res.json();
          if (!res.ok) {
            useNavStore
              .getState()
              .setErrorMessage(data.error || 'Place search failed');
            setPlaceSuggestions([]);
            return;
          }
          useNavStore.getState().setErrorMessage(null);
          setPlaceSuggestions(data.suggestions ?? []);
        } catch {
          setPlaceSuggestions([]);
        } finally {
          setIsSearchingPlaces(false);
        }
      }, 280);
    },
    [origin, setIsSearchingPlaces, setPlaceSuggestions]
  );

  const canStart = Boolean(destinationPlaceId || destinationName) && !isStarting;

  return (
    <div className="flex h-full flex-col gap-5 overflow-y-auto p-5 md:p-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-cyan-400/80">
          NavTalk AI
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-white md:text-3xl">
          Conversational Navigation
        </h1>
        <p className="mt-2 text-sm text-slate-400">
          Voice co-pilot that answers follow-ups while you drive.
        </p>
      </div>

      <label className="block">
        <span className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-300">
          <MapPin className="h-4 w-4 text-emerald-400" />
          Destination
        </span>
        <div className="relative">
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setDestination(null, e.target.value, null);
              searchPlaces(e.target.value);
            }}
            placeholder="Search places, streets, landmarks…"
            className="min-h-14 w-full rounded-xl border border-slate-700 bg-slate-900/80 px-4 text-base text-white outline-none ring-cyan-500/40 placeholder:text-slate-500 focus:ring-2"
          />
          {isSearchingPlaces && (
            <Loader2 className="absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 animate-spin text-slate-400" />
          )}
        </div>
        {placeSuggestions.length > 0 && (
          <ul className="mt-2 max-h-48 overflow-y-auto rounded-xl border border-slate-700 bg-slate-900">
            {placeSuggestions.map((s) => (
              <li key={s.placeId}>
                <button
                  type="button"
                  className="flex min-h-14 w-full flex-col items-start px-4 py-3 text-left hover:bg-slate-800"
                  onClick={() => {
                    setQuery(s.mainText);
                    setDestination(null, s.mainText, s.placeId);
                    setPlaceSuggestions([]);
                  }}
                >
                  <span className="font-medium text-white">{s.mainText}</span>
                  <span className="text-xs text-slate-400">{s.secondaryText}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </label>

      <div>
        <span className="mb-2 block text-sm font-medium text-slate-300">
          Travel Mode
        </span>
        <div className="grid grid-cols-3 gap-2">
          {TRAVEL_MODES.map(({ mode, label, icon: Icon }) => {
            const active = travelMode === mode;
            return (
              <button
                key={mode}
                type="button"
                onClick={() => setTravelMode(mode)}
                className={`flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl border text-sm font-medium transition ${
                  active
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                    : 'border-slate-700 bg-slate-900/60 text-slate-400 hover:border-slate-500'
                }`}
              >
                <Icon className="h-5 w-5" />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span className="mb-2 block text-sm font-medium text-slate-300">
          Listening Mode
        </span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setListeningMode('VAD_HANDS_FREE')}
            className={`flex min-h-14 items-center justify-center gap-2 rounded-xl border text-sm font-medium ${
              listeningMode === 'VAD_HANDS_FREE'
                ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                : 'border-slate-700 bg-slate-900/60 text-slate-400'
            }`}
          >
            <Mic className="h-4 w-4" />
            Hands-Free
          </button>
          <button
            type="button"
            onClick={() => setListeningMode('PUSH_TO_TALK')}
            className={`flex min-h-14 items-center justify-center gap-2 rounded-xl border text-sm font-medium ${
              listeningMode === 'PUSH_TO_TALK'
                ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-300'
                : 'border-slate-700 bg-slate-900/60 text-slate-400'
            }`}
          >
            <Radio className="h-4 w-4" />
            Tap / Earbud
          </button>
        </div>
      </div>

      <label className="flex min-h-14 cursor-pointer items-center justify-between rounded-xl border border-slate-700 bg-slate-900/60 px-4">
        <span className="text-sm font-medium text-slate-200">
          Enable Route Simulator (No GPS Needed)
        </span>
        <input
          type="checkbox"
          checked={simulatorEnabled}
          onChange={(e) => setSimulatorEnabled(e.target.checked)}
          className="h-5 w-5 accent-emerald-500"
        />
      </label>

      {errorMessage && (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          {errorMessage}
        </p>
      )}

      <button
        type="button"
        disabled={!canStart}
        onClick={onStart}
        className="mt-auto flex min-h-14 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 text-base font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {isStarting ? (
          <>
            <Loader2 className="h-5 w-5 animate-spin" />
            Starting…
          </>
        ) : (
          <>
            <Navigation className="h-5 w-5" />
            Start Voice Co-Pilot
          </>
        )}
      </button>
    </div>
  );
}
