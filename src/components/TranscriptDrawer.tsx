'use client';

import { X } from 'lucide-react';
import { useNavStore } from '@/store/useNavStore';

export function TranscriptDrawer() {
  const open = useNavStore((s) => s.transcriptOpen);
  const setTranscriptOpen = useNavStore((s) => s.setTranscriptOpen);
  const transcript = useNavStore((s) => s.transcript);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-md flex-col border-l border-slate-700 bg-[#0B1220] shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-4">
          <div>
            <h2 className="text-lg font-semibold text-white">
              Conversation & Turn Log
            </h2>
            <p className="text-xs text-slate-500">
              Required for Maps attribution compliance
            </p>
          </div>
          <button
            type="button"
            onClick={() => setTranscriptOpen(false)}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 text-slate-300"
            aria-label="Close transcript"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
          {transcript.length === 0 && (
            <p className="text-sm text-slate-500">
              Spoken turns and system events will appear here.
            </p>
          )}
          {transcript.map((entry) => (
            <div
              key={entry.id}
              className={`rounded-xl px-3 py-2 text-sm ${
                entry.role === 'user'
                  ? 'ml-6 bg-slate-800 text-slate-100'
                  : entry.role === 'assistant'
                    ? 'mr-6 bg-cyan-500/10 text-cyan-100'
                    : 'bg-slate-900/80 text-slate-400'
              }`}
            >
              <p className="mb-1 text-[10px] uppercase tracking-wider opacity-60">
                {entry.role}
              </p>
              <p>{entry.text}</p>
            </div>
          ))}
        </div>

        <div className="border-t border-slate-800 px-4 py-3">
          <p className="text-center text-[11px] text-slate-500">
            Map data © Google — Directions powered by Google Maps Platform
          </p>
        </div>
      </div>
    </div>
  );
}
