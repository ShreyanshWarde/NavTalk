'use client';

import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUp, RotateCcw } from 'lucide-react';
import { useNavStore } from '@/store/useNavStore';

interface PocketModeOverlayProps {
  onToggleTalk: () => void;
}

function formatDistance(meters: number): string {
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.max(0, Math.round(meters / 10) * 10)} m`;
}

export function PocketModeOverlay({ onToggleTalk }: PocketModeOverlayProps) {
  const pocketMode = useNavStore((s) => s.pocketMode);
  const setPocketMode = useNavStore((s) => s.setPocketMode);
  const route = useNavStore((s) => s.route);
  const currentStepIndex = useNavStore((s) => s.currentStepIndex);
  const distanceToManeuverMeters = useNavStore(
    (s) => s.distanceToManeuverMeters
  );
  const voiceOrbState = useNavStore((s) => s.voiceOrbState);

  const [exitProgress, setExitProgress] = useState(0);
  const pressTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  if (!pocketMode) return null;

  const step = route?.steps[currentStepIndex];
  const maneuver = (step?.maneuver || '').toUpperCase();
  const Icon = maneuver.includes('LEFT')
    ? maneuver.includes('U')
      ? RotateCcw
      : ArrowLeft
    : maneuver.includes('RIGHT')
      ? ArrowRight
      : ArrowUp;

  const startExitPress = () => {
    let progress = 0;
    setExitProgress(0);
    pressTimer.current = setInterval(() => {
      progress += 50;
      setExitProgress(Math.min(100, (progress / 2000) * 100));
      if (progress >= 2000) {
        if (pressTimer.current) clearInterval(pressTimer.current);
        setPocketMode(false);
        setExitProgress(0);
      }
    }, 50);
  };

  const endExitPress = () => {
    if (pressTimer.current) clearInterval(pressTimer.current);
    setExitProgress(0);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="flex items-center justify-between px-5 pt-8">
        <div className="flex items-center gap-3 text-white/70">
          <Icon className="h-8 w-8" strokeWidth={2.5} />
          <span className="text-3xl font-bold tabular-nums">
            {formatDistance(distanceToManeuverMeters)}
          </span>
        </div>
        <button
          type="button"
          onPointerDown={startExitPress}
          onPointerUp={endExitPress}
          onPointerLeave={endExitPress}
          onPointerCancel={endExitPress}
          className="relative overflow-hidden rounded-lg border border-white/20 px-3 py-2 text-xs text-white/50"
        >
          <span className="relative z-10">Hold to Exit</span>
          <span
            className="absolute inset-y-0 left-0 bg-white/20"
            style={{ width: `${exitProgress}%` }}
          />
        </button>
      </div>

      <button
        type="button"
        onClick={onToggleTalk}
        className="flex flex-1 flex-col items-center justify-center gap-4 px-8"
      >
        <div
          className={`h-28 w-28 rounded-full border-2 ${
            voiceOrbState === 'listening' || voiceOrbState === 'speaking'
              ? 'animate-pulse border-cyan-400/80 bg-cyan-500/20'
              : 'border-white/25 bg-white/5'
          }`}
        />
        <p className="text-center text-lg font-medium text-white/80">
          Tap Anywhere to Talk to Co-Pilot
        </p>
        <p className="max-w-xs text-center text-sm text-white/40">
          {step?.rawInstruction || 'Follow the route'}
        </p>
      </button>

      <p className="pb-6 text-center text-[10px] text-white/30">
        Google Maps attribution available in transcript drawer
      </p>
    </div>
  );
}
