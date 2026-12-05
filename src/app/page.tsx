'use client';

import { useRef } from 'react';
import { SetupPanel } from '@/components/SetupPanel';
import { MapViewport } from '@/components/MapViewport';
import { ActiveNavHUD } from '@/components/ActiveNavHUD';
import { PocketModeOverlay } from '@/components/PocketModeOverlay';
import { SimulatorControls } from '@/components/SimulatorControls';
import { TranscriptDrawer } from '@/components/TranscriptDrawer';
import { InstallAppPrompt } from '@/components/InstallAppPrompt';
import { NavigationController } from '@/lib/navigation-controller';
import { useNavStore } from '@/store/useNavStore';

export default function HomePage() {
  const controllerRef = useRef<NavigationController | null>(null);
  const navigationStatus = useNavStore((s) => s.navigationStatus);
  const isActive =
    navigationStatus === 'NAVIGATING' ||
    navigationStatus === 'REROUTING' ||
    navigationStatus === 'ARRIVED';

  const getController = () => {
    if (!controllerRef.current) {
      controllerRef.current = new NavigationController();
    }
    return controllerRef.current;
  };

  return (
    <main className="relative h-[100dvh] w-full overflow-hidden bg-[#090D16] text-white">
      {!isActive ? (
        <div className="grid h-full min-h-0 lg:grid-cols-[420px_1fr]">
          <aside className="h-full min-h-0 overflow-hidden border-r border-slate-800 bg-[#0B1220]">
            <SetupPanel onStart={() => void getController().start()} />
          </aside>
          <section className="hidden h-full lg:block">
            <MapViewport />
          </section>
        </div>
      ) : (
        <div className="relative h-full w-full overscroll-none">
          <MapViewport />
          <ActiveNavHUD
            onEndTrip={() => void getController().stop()}
            onToggleTalk={() => getController().toggleTalk()}
            onBargeIn={() => getController().bargeIn()}
          />
          <SimulatorControls
            onForceMissedTurn={() => getController().simulateMissedTurn()}
          />
        </div>
      )}

      <PocketModeOverlay onToggleTalk={() => getController().toggleTalk()} />
      <TranscriptDrawer />
      {!isActive && <InstallAppPrompt />}

      {/* Persistent Google attribution chip */}
      <div className="pointer-events-none absolute bottom-2 left-2 z-[5] rounded bg-black/50 px-2 py-1 text-[10px] text-slate-400">
        © Google Maps
      </div>
    </main>
  );
}
