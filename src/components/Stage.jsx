import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import StageRenderer from '../webgl/Stage';
import { prefersReducedMotion } from '../lib/motion';
import { RIPPLE } from '../rippleConfig';

/* Seconds of overlap used to dissolve through the loop point. */
const SEAM = 0.7;

/*
  The WebGL stage. Replaces the old <video> background, the 2D ripple canvas
  and the DOM particle layer — all three are now passes in one shader, which
  is the only way the ripple can actually refract the image behind it rather
  than draw glowing pixels on top of it.

  Two <video> elements share one source and run a fraction of a second apart
  so the loop restart cross-dissolves instead of cutting.
*/
export default function Stage({ videoSrc, isPlaying, stageRef, wipeOriginRef, onPointer, onRipple, onReady }) {
  const holderRef = useRef(null);
  const videoARef = useRef(null);
  const videoBRef = useRef(null);
  const localStage = useRef(null);
  const prevSrc = useRef(videoSrc);
  const readyFired = useRef(false);
  const seamRef = useRef(null);
  const swapRef = useRef(null);
  const playingRef = useRef(false);
  const syncRef = useRef(null);
  const activeRef = useRef(null);
  playingRef.current = isPlaying;

  useEffect(() => {
    const holder = holderRef.current;
    const videoA = videoARef.current;
    const videoB = videoBRef.current;
    if (!holder || !videoA || !videoB) return;

    let stage;
    try {
      stage = new StageRenderer(holder, {
        quality: prefersReducedMotion() ? 0 : 1,
      });
    } catch (err) {
      // Loud, not silent. A quiet fallback here hid a constructor crash
      // behind a plausible-looking background video.
      console.error('[mehfil] WebGL stage failed to initialise:', err);
      videoB.style.display = 'none';   // standby would paint over the active one
      videoA.src = videoSrc;
      // The seam controller normally drives looping; it never runs here.
      videoA.loop = true;
      videoA.load();

      // Even degraded, the background obeys the song.
      syncRef.current = () => {
        if (playingRef.current) videoA.play().catch(() => {});
        else videoA.pause();
      };
      syncRef.current();

      onReady?.();
      return;
    }

    // Initial source. Both clips share it; the seam crossfade needs two.
    [videoA, videoB].forEach((v) => { v.src = videoSrc; v.load(); });

    stage.setVideos(videoA, videoB);
    localStage.current = stage;
    if (stageRef) stageRef.current = stage;

    if (prefersReducedMotion()) stage.setUniform('uGrain', 0);

    // -- playback ----------------------------------------------------------
    // The background is ambient and must never depend on whether a track is
    // playing. It is muted, so autoplay is permitted — but not guaranteed,
    // so retry on the first user gesture as well.
    let gestureBound = false;

    /* The background follows the track: it plays when the song plays and
       holds on its current frame when the song is paused. A paused video at
       readyState >= 2 still has a decodable frame, so the scene shows a
       still rather than going dark. */
    const syncPlayback = () => {
      const v = activeRef.current || videoA;
      if (!playingRef.current) {
        v.pause();
        return;
      }
      v.play().catch(() => {
        if (gestureBound) return;
        gestureBound = true;
        const retry = () => {
          if (playingRef.current) (activeRef.current || videoA).play().catch(() => {});
          window.removeEventListener('pointerdown', retry);
        };
        window.addEventListener('pointerdown', retry, { once: true });
      });
    };
    syncRef.current = syncPlayback;

    const announceReady = () => {
      if (readyFired.current) return;
      readyFired.current = true;
      onReady?.();
    };

    const onVideoError = () => {
      const e = videoA.error;
      console.error(
        `[mehfil] background video failed to load (${videoSrc}) — `
        + `code ${e?.code ?? '?'}: ${e?.message || 'no detail'}`
      );
      announceReady();   // never strand the intro on a dead video
    };

    videoA.addEventListener('error', onVideoError);
    videoA.addEventListener('loadeddata', syncPlayback);
    videoA.addEventListener('canplay', announceReady);
    syncPlayback();

    // Never leave the opening hanging on a video that will not load.
    const readyTimeout = setTimeout(announceReady, 4000);

    // -- loop seam ---------------------------------------------------------
    let active = videoA;
    let standby = videoB;
    let dissolving = false;
    activeRef.current = active;

    seamRef.current = () => {
      active = videoA;
      standby = videoB;
      activeRef.current = active;
      dissolving = false;
    };

    /* ── Playlist change ──────────────────────────────────────────────
       The new clip loads into the standby slot, the tap throws one big
       wave, and the shader reveals the new scene inside the expanding
       ring. The transition is the ripple — there is no separate
       mechanism, and nothing ever cuts to black. */
    swapRef.current = (newSrc) => {
      dissolving = false;
      stage.setMix(0);

      standby.pause();
      standby.src = newSrc;
      standby.load();

      const origin = wipeOriginRef?.current || { x: 0.86, y: 0.86 };
      let started = false;

      const begin = () => {
        if (started) return;
        started = true;
        clearTimeout(guard);
        standby.removeEventListener('loadeddata', begin);

        stage.setWipeOrigin(origin.x, origin.y);
        stage.drop(origin.x, 1 - origin.y, RIPPLE.transitionDrop);

        /* The incoming clip obeys the same rule as the outgoing one: it
           moves only if the song is playing. `loadeddata` above guarantees
           a decoded frame, so a paused track still reveals a picture rather
           than a blank. */
        if (playingRef.current) standby.play().catch(() => {});

        const w = { r: 0 };
        gsap.to(w, {
          r: RIPPLE.transitionReach,
          duration: RIPPLE.transitionSpeed,
          ease: 'power2.inOut',
          onUpdate: () => stage.setWipe(w.r),
          onComplete: () => {
            // What was behind the wave is now the scene on screen.
            [active, standby] = [standby, active];
            activeRef.current = active;
            stage.setVideos(active, standby);
            stage.setWipe(0);

            // Bring the other slot to the same source for the loop seam.
            standby.pause();
            standby.src = newSrc;
            standby.load();

            syncPlayback();
          },
        });
      };

      const guard = setTimeout(begin, 2500);   // never hang on a bad source
      standby.addEventListener('loadeddata', begin);
      if (standby.readyState >= 2) begin();
    };

    stage.onFrame = () => {
      if (!playingRef.current) return;
      const d = active.duration;
      if (!d || Number.isNaN(d)) return;

      const remaining = d - active.currentTime;

      if (!dissolving && remaining <= SEAM) {
        dissolving = true;
        standby.currentTime = 0;
        standby.play().catch(() => {});
      }

      if (dissolving) {
        const mix = Math.min(1, Math.max(0, 1 - remaining / SEAM));
        stage.setMix(mix);

        // The old clip has run out; the standby is now the one on screen.
        if (remaining <= 0.02 || active.ended) {
          active.pause();
          active.currentTime = 0;
          [active, standby] = [standby, active];
          activeRef.current = active;
          stage.setVideos(active, standby);
          stage.setMix(0);
          dissolving = false;
        }
      }
    };

    stage.start();

    const onResize = () => stage.resize();
    window.addEventListener('resize', onResize);

    // -- pointer -----------------------------------------------------------
    let lastDrop = { x: -9, y: -9 };

    const handleMove = (e) => {
      const nx = e.clientX / window.innerWidth;
      const ny = e.clientY / window.innerHeight;

      onPointer?.(nx, ny);

      // Distance-throttled: the wave persists for well over a second, so a
      // drop per raw pointermove would saturate the surface.
      const dx = nx - lastDrop.x;
      const dy = ny - lastDrop.y;
      if (dx * dx + dy * dy > 0.0006) {
        lastDrop = { x: nx, y: ny };
        stage.drop(nx, 1 - ny, RIPPLE.dropMove);
      }
    };

    const handleClick = (e) => {
      const nx = e.clientX / window.innerWidth;
      const ny = e.clientY / window.innerHeight;
      stage.drop(nx, 1 - ny, RIPPLE.dropClick);
      onRipple?.(nx, ny);
    };

    const handleTouch = (e) => {
      const t = e.touches[0];
      if (!t) return;
      const nx = t.clientX / window.innerWidth;
      const ny = t.clientY / window.innerHeight;
      stage.drop(nx, 1 - ny, RIPPLE.dropTouch);
      onPointer?.(nx, ny);
    };

    // A rAF-driven shader in a background tab is pure battery cost.
    const handleVisibility = () => {
      if (document.hidden) {
        stage.stop();
        active.pause();
      } else {
        stage.start();
        if (playingRef.current) active.play().catch(() => {});
      }
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('pointerdown', handleClick);
    window.addEventListener('touchmove', handleTouch, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearTimeout(readyTimeout);
      videoA.removeEventListener('error', onVideoError);
      videoA.removeEventListener('loadeddata', syncPlayback);
      videoA.removeEventListener('canplay', announceReady);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerdown', handleClick);
      window.removeEventListener('touchmove', handleTouch);
      document.removeEventListener('visibilitychange', handleVisibility);
      stage.onFrame = null;
      seamRef.current = null;
      swapRef.current = null;
      stage.destroy();
      localStage.current = null;
      if (stageRef) stageRef.current = null;
    };
  }, []);

  // Follow the track's play state.
  useEffect(() => {
    syncRef.current?.();
  }, [isPlaying]);

  // -- playlist change: hand off to the shockwave routine above ----------
  useEffect(() => {
    if (videoSrc === prevSrc.current) return;
    prevSrc.current = videoSrc;

    const run = swapRef.current;
    if (run) {
      run(videoSrc);
      return;
    }

    // No WebGL stage (fallback path) — swap the source and re-sync.
    const v = videoARef.current;
    if (v) {
      v.src = videoSrc;
      v.load();
      syncRef.current?.();
    }
  }, [videoSrc]);

  return (
    <div className="stage" aria-hidden="true">
      {/* Stage creates its own <canvas> in here; see the note in webgl/Stage.js */}
      <div ref={holderRef} className="stage-holder" />
      {/* Texture sources. Kept in the DOM because that is how the GPU reads
          video frames; never displayed, except as the no-WebGL fallback.
          `loop` is off — the seam is handled by the crossfade above. */}
      {/* src is assigned in the effects below, never here: React would swap
          it on re-render, i.e. before the mode-change dip has begun. */}
      <video ref={videoARef} className="stage-video" muted playsInline preload="auto" />
      <video ref={videoBRef} className="stage-video" muted playsInline preload="auto" />
      <div className="stage-overlay" />
    </div>
  );
}
