import { useEffect } from 'react';

/*
  Keeps the screen awake while a track is playing.

  This is not background playback — a YouTube embed cannot do that, on any
  platform. What it does fix is the commonest way listening gets cut short:
  the screen timing out while the app is still open and in front of you.

  The lock is dropped automatically when playback stops, when the tab is
  hidden, or when the battery gets low, and is re-taken on return.
*/
export default function useWakeLock(active) {
  useEffect(() => {
    if (!active) return;
    if (typeof navigator === 'undefined' || !navigator.wakeLock) return;

    let lock = null;
    let cancelled = false;

    const acquire = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      try {
        lock = await navigator.wakeLock.request('screen');
        // The system can revoke it at any time; note that so we can retake it.
        lock.addEventListener('release', () => { lock = null; });
      } catch {
        /* Refused — low battery, or the page lost focus mid-request.
           Not worth surfacing: it only costs the screen going to sleep. */
      }
    };

    acquire();

    const onVisibility = () => {
      if (document.visibilityState === 'visible' && !lock) acquire();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      lock?.release().catch(() => {});
    };
  }, [active]);
}
