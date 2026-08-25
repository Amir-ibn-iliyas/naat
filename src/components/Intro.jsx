import { useEffect, useRef, useState, useCallback } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from '../lib/motion';
import { sound, unlockAudio } from '../lib/sound';

const SEEN_KEY = 'mehfil:intro-seen';
const HOLD_MS = 1150;

/*
  The opening.

  Three things separate this from the fade-in-then-press-Enter pattern it
  replaces:

  1. The progress is real. It tracks the font, the first video frame and the
     player, so the number means something rather than decorating a fixed
     delay.

  2. You open the room yourself. Holding drives the shader's reveal and
     camera directly — let go early and the world closes again. That hold is
     also the user activation the autoplay policy needs, so a browser
     restriction becomes the most tactile moment in the piece.

  3. Nothing is replaced. The calligraphy does not fade out so a copy can
     fade in behind it; it measures where the real hero title sits and
     travels there. One element, continuous.

  The wordmark is revealed by a gradient mask sweeping right-to-left, the
  direction the script is written. Per-glyph animation is not possible here:
  wrapping Arabic characters in their own spans breaks the joining that
  Nastaliq depends on.
*/
export default function Intro({ stageRef, playerReady, stageReady, onEnter }) {
  const rootRef = useRef(null);
  const titleRef = useRef(null);
  const meterRef = useRef(null);

  const [done, setDone] = useState(() => {
    if (typeof sessionStorage === 'undefined') return false;
    return sessionStorage.getItem(SEEN_KEY) === '1';
  });
  const [pct, setPct] = useState(0);
  const [armed, setArmed] = useState(false);
  const [holding, setHolding] = useState(false);
  const [fontReady, setFontReady] = useState(false);

  const enteringRef = useRef(false);
  const holdTweenRef = useRef(null);
  const revealRef = useRef({ v: 0 });

  // ── real load progress ────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    const finish = () => { if (!cancelled) setFontReady(true); };
    if (document.fonts?.load) {
      Promise.race([
        document.fonts.load('700 1em "Noto Nastaliq Urdu"', 'محفل'),
        new Promise((r) => setTimeout(r, 2500)),
      ]).then(finish, finish);
    } else finish();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (done) return;
    const target = ([fontReady, stageReady, playerReady].filter(Boolean).length / 3) * 100;
    const state = { v: pct };
    const tween = gsap.to(state, {
      v: target,
      duration: 0.9,
      ease: 'power2.out',
      onUpdate: () => setPct(Math.round(state.v)),
      onComplete: () => { if (target >= 100) setArmed(true); },
    });
    return () => tween.kill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fontReady, stageReady, playerReady, done]);

  // ── opening sequence ──────────────────────────────────────────────────
  useEffect(() => {
    if (done) {
      stageRef.current?.setUniform('uReveal', 1);
      stageRef.current?.setUniform('uZoom', 1);
      onEnter?.({ silent: true });
      return;
    }

    stageRef.current?.setUniform('uReveal', 0);
    stageRef.current?.setUniform('uZoom', 0);

    const el = titleRef.current;
    if (!el) return;

    if (prefersReducedMotion()) {
      el.style.setProperty('--sweep', '130%');
      gsap.set(el, { opacity: 1, y: 0 });
      return;
    }

    const sweep = { v: 0 };
    const tl = gsap.timeline();
    tl.fromTo(el,
      { opacity: 0, y: 26, scale: 0.96 },
      { opacity: 1, y: 0, scale: 1, duration: 1.5, ease: 'expo.out' })
      .to(sweep, {
        v: 130,
        duration: 1.8,
        ease: 'power2.inOut',
        onUpdate: () => el.style.setProperty('--sweep', `${sweep.v}%`),
      }, 0);

    return () => tl.kill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  // ── hold to open ──────────────────────────────────────────────────────
  const applyReveal = useCallback((v) => {
    const stage = stageRef.current;
    stage?.setUniform('uReveal', v);
    stage?.setUniform('uZoom', v);
    meterRef.current?.style.setProperty('--fill', String(v));
  }, [stageRef]);

  const complete = useCallback(() => {
    if (enteringRef.current) return;
    enteringRef.current = true;

    sound.enter();
    try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode */ }
    applyReveal(1);

    const intro = rootRef.current;
    const title = titleRef.current;

    // Hand the shell over first so the hero has laid out and can be measured.
    onEnter?.({ silent: false });

    if (!intro || !title || prefersReducedMotion()) {
      setDone(true);
      return;
    }

    /* FLIP: measure where the real hero title sits and travel there, rather
       than crossfading a duplicate. getBoundingClientRect works even though
       the shell is hidden, because visibility:hidden still lays out. */
    requestAnimationFrame(() => {
      const hero = document.querySelector('.hero-title');
      const a = title.getBoundingClientRect();
      const b = hero?.getBoundingClientRect();

      if (!b || !a.width || !b.width) { setDone(true); return; }

      gsap.timeline({ onComplete: () => setDone(true) })
        .to(intro.querySelector('.intro-hud'), {
          opacity: 0, y: 12, duration: 0.35, ease: 'power2.in',
        }, 0)
        .to(title, {
          x: (b.left + b.width / 2) - (a.left + a.width / 2),
          y: (b.top + b.height / 2) - (a.top + a.height / 2),
          scale: b.width / a.width,
          duration: 1.15,
          ease: 'expo.inOut',
        }, 0.1)
        .to(intro, { opacity: 0, duration: 0.35, ease: 'power2.in' }, 0.9);
    });
  }, [applyReveal, onEnter]);

  const startHold = useCallback((e) => {
    if (!armed || enteringRef.current || holding) return;

    /* Capture the pointer: on a touch screen the finger drifts a few pixels
       during a hold, and without this the button loses the pointer and the
       hold silently cancels. */
    if (e?.pointerId != null) {
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* no-op */ }
    }

    setHolding(true);
    unlockAudio();
    sound.tick();

    holdTweenRef.current?.kill();
    holdTweenRef.current = gsap.to(revealRef.current, {
      v: 1,
      duration: HOLD_MS / 1000,
      ease: 'power1.inOut',
      onUpdate: () => applyReveal(revealRef.current.v),
      onComplete: complete,
    });
  }, [armed, holding, applyReveal, complete]);

  const endHold = useCallback(() => {
    if (enteringRef.current) return;
    setHolding(false);
    holdTweenRef.current?.kill();
    holdTweenRef.current = gsap.to(revealRef.current, {
      v: 0,
      duration: 0.5,
      ease: 'power2.out',
      onUpdate: () => applyReveal(revealRef.current.v),
    });
  }, [applyReveal]);

  const activateReduced = useCallback(() => {
    if (!armed) return;
    unlockAudio();
    complete();
  }, [armed, complete]);

  useEffect(() => () => holdTweenRef.current?.kill(), []);

  if (done) return null;

  const reduced = prefersReducedMotion();

  return (
    <div ref={rootRef} className="intro" role="dialog" aria-label="Enter Mehfil">
      <div className="intro-veil" aria-hidden="true" />

      <h1 ref={titleRef} className="intro-title" dir="rtl" lang="ur">محفل</h1>

      <div className="intro-hud">
        <div ref={meterRef} className="intro-meter">
          <span className="intro-meter-fill" aria-hidden="true" />
        </div>

        <button
          type="button"
          className={`intro-hold ${armed ? 'is-armed' : ''} ${holding ? 'is-holding' : ''}`}
          disabled={!armed}
          aria-label={reduced ? 'Enter' : 'Hold to enter'}
          onPointerDown={reduced ? undefined : startHold}
          onPointerUp={reduced ? undefined : endHold}
          onPointerCancel={reduced ? undefined : endHold}
          onContextMenu={(e) => e.preventDefault()}
          onClick={reduced ? activateReduced : undefined}
          onKeyDown={(e) => {
            if (reduced || e.repeat) return;
            if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); startHold(); }
          }}
          onKeyUp={(e) => {
            if (reduced) return;
            if (e.key === ' ' || e.key === 'Enter') endHold();
          }}
        >
          <span className="intro-hold-label">
            {!armed ? String(pct).padStart(3, '0') : reduced ? 'Enter' : 'Hold'}
          </span>
        </button>

        <p className="intro-hint">
          {!armed
            ? 'Preparing the gathering'
            : reduced ? 'Press to enter' : 'Hold to open the room'}
        </p>
      </div>
    </div>
  );
}
