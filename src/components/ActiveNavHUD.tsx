'use client';

import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CircleDot,
  LogOut,
  MessageSquareText,
  Moon,
  RotateCcw,
  Merge,
} from 'lucide-react';
import { useNavStore } from '@/store/useNavStore';

interface ActiveNavHUDProps {
  onEndTrip: () => void;
  onToggleTalk: () => void;
  onBargeIn: () => void;
}

function maneuverIcon(maneuver: string) {
  const m = maneuver.toUpperCase();
  if (m.includes('LEFT') && m.includes('U')) return RotateCcw;
  if (m.includes('LEFT')) return ArrowLeft;
  if (m.includes('RIGHT')) return ArrowRight;
  if (m.includes('MERGE') || m.includes('RAMP')) return Merge;
  if (m.includes('ROUNDABOUT')) return CircleDot;
  return ArrowUp;
}

function formatDistance(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.max(0, Math.round(meters / 10) * 10)} m`;
}

function VoicePill({
  onToggleTalk,
  onBargeIn,
}: {
  onToggleTalk: () => void;
  onBargeIn: () => void;
}) {
  const voiceOrbState = useNavStore((s) => s.voiceOrbState);
  const listeningMode = useNavStore((s) => s.listeningMode);
  const isRerouting = useNavStore((s) => s.isRerouting);

  const label =
    isRerouting
      ? 'Rerouting…'
      : voiceOrbState === 'speaking'
        ? 'Co-Pilot Speaking… (tap to interrupt)'
        : voiceOrbState === 'thinking'
          ? 'Thinking…'
          : voiceOrbState === 'listening'
            ? 'Listening…'
            : listeningMode === 'PUSH_TO_TALK'
              ? 'Tap / Click Earbud to Ask'
              : 'Ready';

  const color =
    voiceOrbState === 'speaking'
      ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200'
      : voiceOrbState === 'listening'
        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
        : isRerouting
          ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
          : 'border-slate-600 bg-slate-900/80 text-slate-300';

  return (
    <button
      type="button"
      onClick={() => {
        if (voiceOrbState === 'speaking') onBargeIn();
        else onToggleTalk();
      }}
      className={`flex min-h-14 flex-1 items-center justify-center gap-3 rounded-2xl border px-4 text-sm font-semibold ${color}`}
    >
      <span
        className={`h-3 w-3 rounded-full ${
          voiceOrbState === 'speaking'
            ? 'animate-pulse bg-cyan-400'
            : voiceOrbState === 'listening'
              ? 'animate-pulse bg-emerald-400'
              : 'bg-slate-500'
        }`}
      />
      {label}
    </button>
  );
}

export function ActiveNavHUD({
  onEndTrip,
  onToggleTalk,
  onBargeIn,
}: ActiveNavHUDProps) {
  const route = useNavStore((s) => s.route);
  const currentStepIndex = useNavStore((s) => s.currentStepIndex);
  const distanceToManeuverMeters = useNavStore(
    (s) => s.distanceToManeuverMeters
  );
  const navigationStatus = useNavStore((s) => s.navigationStatus);
  const setPocketMode = useNavStore((s) => s.setPocketMode);
  const setTranscriptOpen = useNavStore((s) => s.setTranscriptOpen);

  const step = route?.steps[currentStepIndex];
  const next = route?.steps[currentStepIndex + 1];
  const Icon = maneuverIcon(step?.maneuver ?? 'STRAIGHT');

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-3 md:p-4">
      {/* Maneuver banner */}
      <div className="pointer-events-auto rounded-2xl border border-slate-700/80 bg-[#111827]/95 p-4 shadow-xl backdrop-blur">
        {navigationStatus === 'ARRIVED' ? (
          <div>
            <p className="text-sm font-medium text-emerald-400">Arrived</p>
            <p className="mt-1 text-xl font-bold text-white">
              {route?.destinationName || 'Destination'}
            </p>
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-400">
              <Icon className="h-9 w-9" strokeWidth={2.5} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-4xl font-bold tabular-nums leading-none text-white md:text-5xl">
                {formatDistance(distanceToManeuverMeters)}
              </p>
              <p className="mt-2 truncate text-base font-medium text-slate-200">
                {step?.rawInstruction || 'Continue'}
              </p>
              {next && next.distanceMeters <= 100 && (
                <p className="mt-1 truncate text-sm text-amber-300">
                  Then in {Math.round(next.distanceMeters)}m: {next.rawInstruction}
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom control bar */}
      <div className="pointer-events-auto flex items-center gap-2">
        <VoicePill onToggleTalk={onToggleTalk} onBargeIn={onBargeIn} />
        <button
          type="button"
          onClick={() => setPocketMode(true)}
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-slate-600 bg-slate-900 text-slate-200"
          aria-label="Pocket mode"
        >
          <Moon className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={() => setTranscriptOpen(true)}
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-slate-600 bg-slate-900 text-slate-200"
          aria-label="Transcript"
        >
          <MessageSquareText className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={onEndTrip}
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-red-500/40 bg-red-500/15 text-red-300"
          aria-label="End trip"
        >
          <LogOut className="h-5 w-5" />
        </button>
      </div>
    </div>
  );
}
