type VoidHandler = () => void;

let wakeLock: WakeLockSentinel | null = null;
let silentAudio: HTMLAudioElement | null = null;
let visibilityHandler: (() => void) | null = null;

export async function requestWakeLock(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) {
    return false;
  }
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
    });
    return true;
  } catch {
    return false;
  }
}

export async function releaseWakeLock(): Promise<void> {
  try {
    await wakeLock?.release();
  } catch {
    // ignore
  }
  wakeLock = null;
}

export function setupWakeLockAutoReacquire(): void {
  if (typeof document === 'undefined') return;
  teardownWakeLockAutoReacquire();
  visibilityHandler = () => {
    if (document.visibilityState === 'visible') {
      void requestWakeLock();
    }
  };
  document.addEventListener('visibilitychange', visibilityHandler);
}

export function teardownWakeLockAutoReacquire(): void {
  if (visibilityHandler) {
    document.removeEventListener('visibilitychange', visibilityHandler);
    visibilityHandler = null;
  }
}

/**
 * Must be called synchronously inside the user-click gesture (before any awaits)
 * so browsers do not block silent keepalive playback via autoplay policy.
 */
export function primeSilentKeepalive(): void {
  if (typeof window === 'undefined') return;
  if (!silentAudio) {
    silentAudio = new Audio('/silent-keepalive.mp3');
    silentAudio.loop = true;
    silentAudio.volume = 0.01;
  }
  void silentAudio.play().catch(() => {
    // Autoplay may still be blocked if not invoked from a user gesture
  });
}

/**
 * Play a near-silent looping track so the OS grants Media Session ownership.
 * Earbud / steering-wheel play/pause then toggles push-to-talk.
 */
export function setupMediaSession(handlers: {
  onToggleTalk: VoidHandler;
  onRepeatLast: VoidHandler;
}): () => void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) {
    return () => undefined;
  }

  primeSilentKeepalive();

  const keepPlaying = () => {
    if (silentAudio && silentAudio.paused) {
      void silentAudio.play().catch(() => undefined);
    }
    try {
      navigator.mediaSession.playbackState = 'playing';
    } catch {
      // ignore
    }
  };

  const handleToggle = () => {
    handlers.onToggleTalk();
    keepPlaying();
  };

  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: 'NavTalk Co-Pilot',
      artist: 'NavTalk AI',
      album: 'Active Navigation',
    });
    navigator.mediaSession.playbackState = 'playing';
    navigator.mediaSession.setActionHandler('play', handleToggle);
    navigator.mediaSession.setActionHandler('pause', handleToggle);
    navigator.mediaSession.setActionHandler('nexttrack', () => handlers.onRepeatLast());
  } catch {
    // Some browsers reject unknown action handlers
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'MediaPlayPause') {
      e.preventDefault();
      handleToggle();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  return () => {
    window.removeEventListener('keydown', onKeyDown);
    try {
      navigator.mediaSession.setActionHandler('play', null);
      navigator.mediaSession.setActionHandler('pause', null);
      navigator.mediaSession.setActionHandler('nexttrack', null);
      navigator.mediaSession.playbackState = 'none';
    } catch {
      // ignore
    }
    silentAudio?.pause();
  };
}

export async function acquireHardwareLocks(handlers: {
  onToggleTalk: VoidHandler;
  onRepeatLast: VoidHandler;
}): Promise<() => void> {
  await requestWakeLock();
  setupWakeLockAutoReacquire();
  const teardownMedia = setupMediaSession(handlers);

  return () => {
    teardownMedia();
    teardownWakeLockAutoReacquire();
    void releaseWakeLock();
  };
}
