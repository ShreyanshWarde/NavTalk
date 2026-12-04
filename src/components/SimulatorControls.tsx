'use client';

import { Pause, Play, AlertTriangle } from 'lucide-react';
import { useNavStore } from '@/store/useNavStore';
import type { SimulatorSpeed } from '@/types/navigation';
import { getSimulatorBaseSpeedKmh } from '@/lib/simulator-engine';

interface SimulatorControlsProps {
  onForceMissedTurn: () => void;
}

const SPEEDS: SimulatorSpeed[] = [1, 2, 5];

export function SimulatorControls({ onForceMissedTurn }: SimulatorControlsProps) {
  const enabled = useNavStore((s) => s.simulatorEnabled);
  const playing = useNavStore((s) => s.simulatorPlaying);
  const speed = useNavStore((s) => s.simulatorSpeed);
  const status = useNavStore((s) => s.navigationStatus);
  const setSimulatorPlaying = useNavStore((s) => s.setSimulatorPlaying);
  const setSimulatorSpeed = useNavStore((s) => s.setSimulatorSpeed);

  if (!enabled || (status !== 'NAVIGATING' && status !== 'REROUTING')) {
    return null;
  }

  return (
    <div className="absolute bottom-24 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-2xl border border-slate-600/80 bg-[#111827]/95 px-3 py-2 shadow-xl backdrop-blur">
      <button
        type="button"
        onClick={() => setSimulatorPlaying(!playing)}
        className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-800 text-white"
        aria-label={playing ? 'Pause' : 'Play'}
      >
        {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
      </button>

      {SPEEDS.map((s) => (
        <button
          key={s}
          type="button"
          onClick={() => setSimulatorSpeed(s)}
          className={`min-h-11 rounded-xl px-3 text-xs font-semibold ${
            speed === s
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'bg-slate-800 text-slate-400'
          }`}
        >
          {s}x ({getSimulatorBaseSpeedKmh(s)} km/h)
        </button>
      ))}

      <button
        type="button"
        onClick={onForceMissedTurn}
        className="flex min-h-11 items-center gap-1.5 rounded-xl bg-amber-500/20 px-3 text-xs font-semibold text-amber-300"
      >
        <AlertTriangle className="h-3.5 w-3.5" />
        Simulate Missed Turn
      </button>
    </div>
  );
}
