import { useEffect } from 'react';

/*
  Swipe between playlists.

  Works with mouse, touch and pen. A drag is unambiguous against the
  click-to-ripple on the stage because a click travels ~0px and a swipe has
  to clear MIN_DISTANCE — so both can coexist on the same surface.

  Arrow keys do the same thing for anyone not dragging.
*/
const MIN_DISTANCE = 70;   // px of travel before it counts as a swipe
const MAX_DRIFT = 0.8;     // vertical drift allowed, as a ratio of horizontal
const MAX_DURATION = 900;  // ms — a slow drag is not a swipe

/* Anything that owns its own drag or arrow-key behaviour. */
const IGNORE = '.player-dock, .dial, .intro, input, textarea, select, [contenteditable]';

export default function useSwipe(onSwipe, { enabled = true } = {}) {
  useEffect(() => {
    if (!enabled || typeof onSwipe !== 'function') return;

    let startX = 0;
    let startY = 0;
    let startedAt = 0;
    let tracking = false;

    const down = (e) => {
      if (e.target.closest?.(IGNORE)) return;
      tracking = true;
      startX = e.clientX;
      startY = e.clientY;
      startedAt = performance.now();
    };

    const up = (e) => {
      if (!tracking) return;
      tracking = false;

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;

      if (performance.now() - startedAt > MAX_DURATION) return;
      if (Math.abs(dx) < MIN_DISTANCE) return;
      if (Math.abs(dy) > Math.abs(dx) * MAX_DRIFT) return;

      // Swipe left = next, matching the direction the content travels.
      onSwipe(dx < 0 ? 1 : -1, { clientX: e.clientX, clientY: e.clientY });
    };

    const cancel = () => { tracking = false; };

    const key = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Only bail when focus is genuinely inside something interactive —
      // requiring document.body meant a single click anywhere killed this.
      if (document.activeElement?.closest?.(IGNORE)) return;

      if (e.key === 'ArrowRight') { e.preventDefault(); onSwipe(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); onSwipe(-1); }
    };

    window.addEventListener('pointerdown', down, { passive: true });
    window.addEventListener('pointerup', up, { passive: true });
    window.addEventListener('pointercancel', cancel, { passive: true });
    window.addEventListener('keydown', key);

    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      window.removeEventListener('keydown', key);
    };
  }, [onSwipe, enabled]);
}
