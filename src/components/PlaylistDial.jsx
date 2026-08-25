import { useRef, useState, useEffect, useCallback, useMemo } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from '../lib/motion';
import { sound } from '../lib/sound';
import useVideoPosters from '../hooks/useVideoPosters';
import playlists from '../playlists';

/*
  The playlist dial.

  A circle bottom-right with the word running around its rim, opening three
  mode cards on an arc that follows the button's own curve — so the menu
  reads as the dial unfolding rather than a panel appearing.
*/

const MODES = ['naat', 'hamd', 'ghazal'];

/* Cards fan up and left of the dial.

   Driven by equal VERTICAL steps with a curved horizontal offset, not by
   equal angles. sin() is not linear, so an equal-angle arc gave uneven
   vertical gaps — 65px then 40px at the previous settings — which is what
   made the fan read as misaligned. This keeps the curve and evens the rhythm.

   The lowest card sits level with the dial and the fan rises from there. It
   clears the button horizontally, so the two never collide. */
const LAYOUT = {
  wide:   { near: 72, far: 188, first: 16, step: 76 },
  medium: { near: 64, far: 168, first: 15, step: 70 },
  narrow: { near: 52, far: 138, first: 12, step: 64 },
};

function cardOffset(index, count, L) {
  const t = count > 1 ? index / (count - 1) : 0;
  return {
    x: -(L.near + (L.far - L.near) * Math.cos((t * Math.PI) / 2)),
    y: -(L.first + index * L.step),
  };
}

/* r=45 in a 120 viewBox. textLength is pinned to this so the label can never
   lap itself the way a free-flowing string does. */
const RIM_RADIUS = 45;
const RIM_LENGTH = 2 * Math.PI * RIM_RADIUS;

export default function PlaylistDial({ activeMode, onModeChange, dialRef }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const cardsRef = useRef([]);
  const layoutRef = useRef(LAYOUT.wide);

  const sources = useMemo(() => MODES.map((k) => playlists[k].video), []);
  const posters = useVideoPosters(sources);

  const modes = useMemo(() => MODES.map((key) => ({
    key,
    label: playlists[key].label,
    labelEn: playlists[key].labelEn,
    video: playlists[key].video,
  })), []);

  const active = modes.find((m) => m.key === activeMode) || modes[0];

  useEffect(() => {
    const measure = () => {
      const w = window.innerWidth;
      layoutRef.current = w < 520 ? LAYOUT.narrow : w < 900 ? LAYOUT.medium : LAYOUT.wide;
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  /* The card fan rises through the player's band, so the player steps
     aside while the menu is open rather than being drawn over. Flagged on
     <body> because GSAP owns .player-dock's inline styles — a class on the
     dock itself would lose to them. */
  useEffect(() => {
    document.body.classList.toggle('dial-open', open);
    return () => document.body.classList.remove('dial-open');
  }, [open]);

  // Let the parent close the menu after a swipe.
  useEffect(() => {
    if (!dialRef) return;
    dialRef.current = { close: () => setOpen(false) };
  }, [dialRef]);

  useEffect(() => {
    const cards = cardsRef.current.filter(Boolean);
    if (!cards.length) return;

    const reduced = prefersReducedMotion();
    const L = layoutRef.current;

    cards.forEach((el, i) => {
      gsap.killTweensOf(el);

      if (!open) {
        if (reduced) gsap.set(el, { x: 0, y: 0, opacity: 0, scale: 0.55 });
        else gsap.to(el, {
          x: 0, y: 0, opacity: 0, scale: 0.55,
          duration: 0.28, ease: 'power2.in',
          delay: (cards.length - 1 - i) * 0.035,
        });
        return;
      }

      const { x, y } = cardOffset(i, cards.length, L);

      if (reduced) gsap.set(el, { x, y, opacity: 1, scale: 1 });
      else gsap.fromTo(el,
        { x: 0, y: 0, opacity: 0, scale: 0.55 },
        { x, y, opacity: 1, scale: 1, duration: 0.6, ease: 'back.out(1.5)', delay: i * 0.055 }
      );
    });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const choose = useCallback((mode, event) => {
    setOpen(false);
    if (mode === activeMode) return;
    sound.select();
    onModeChange(mode, event);
  }, [activeMode, onModeChange]);

  return (
    <div ref={rootRef} className={`dial ${open ? 'is-open' : ''}`}>

      <div className="dial-cards" role="tablist" aria-label="Listening mode">
        {modes.map((mode, i) => {
          const poster = posters[mode.video];
          return (
            <button
              key={mode.key}
              ref={(el) => { cardsRef.current[i] = el; }}
              type="button"
              role="tab"
              aria-selected={mode.key === activeMode}
              tabIndex={open ? 0 : -1}
              className={`dial-card dial-card--${mode.key}`}
              onClick={(e) => choose(mode.key, e)}
              onMouseEnter={sound.hover}
            >
              <span
                className="dial-card-art"
                aria-hidden="true"
                style={poster ? { backgroundImage: `url(${poster})` } : undefined}
              />
              <span className="dial-card-body">
                <span className="dial-card-ur font-urdu" lang="ur" dir="rtl">{mode.label}</span>
                <span className="dial-card-en">{mode.labelEn}</span>
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        className="dial-button"
        aria-expanded={open}
        aria-haspopup="true"
        aria-label={`Playlist — currently ${active.labelEn}`}
        onClick={() => { sound.tick(); setOpen((v) => !v); }}
        onMouseEnter={sound.hover}
      >
        {/* The rim. textLength pins the string to the exact circumference,
            so it distributes evenly instead of overrunning and overlapping. */}
        <svg className="dial-ring" viewBox="0 0 120 120" aria-hidden="true">
          <defs>
            <path
              id="dial-arc"
              fill="none"
              d={`M 60,60 m -${RIM_RADIUS},0 a ${RIM_RADIUS},${RIM_RADIUS} 0 1,1 ${RIM_RADIUS * 2},0 a ${RIM_RADIUS},${RIM_RADIUS} 0 1,1 -${RIM_RADIUS * 2},0`}
            />
          </defs>
          <text>
            <textPath
              href="#dial-arc"
              startOffset="0"
              textLength={RIM_LENGTH}
              lengthAdjust="spacing"
            >
              PLAYLIST · MEHFIL ·
            </textPath>
          </text>
        </svg>

        <span className="dial-core">
          {open ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
                 stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z" />
            </svg>
          )}
        </span>
      </button>

      <span className="dial-now" aria-hidden="true">{active.labelEn}</span>
    </div>
  );
}
