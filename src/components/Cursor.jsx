import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../lib/motion';

/* A touch screen reports no hover and a coarse pointer. Testing `pointer:
   fine` alone was not enough — some devices and device-emulation modes
   still report it, and the elements then sat parked at the top-left. */
const FINE_POINTER = '(hover: hover) and (pointer: fine)';

function supportsCursor() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  if (prefersReducedMotion()) return false;
  return window.matchMedia(FINE_POINTER).matches;
}

/*
  A small lamp that follows the pointer and brightens over anything
  interactive. On touch, nothing is rendered at all — the elements used to
  mount regardless and, with no pointermove to position them, showed up as
  a stray dot and ring in the corner.
*/
export default function Cursor() {
  const dotRef = useRef(null);
  const haloRef = useRef(null);
  const [enabled, setEnabled] = useState(supportsCursor);

  // A tablet with a trackpad attached can change this mid-session.
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia(FINE_POINTER);
    const onChange = () => setEnabled(supportsCursor());
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const dot = dotRef.current;
    const halo = haloRef.current;
    if (!dot || !halo) return;

    document.body.classList.add('has-custom-cursor');

    const pos = {
      x: innerWidth / 2, y: innerHeight / 2,
      hx: innerWidth / 2, hy: innerHeight / 2,
    };
    let raf;

    const move = (e) => {
      pos.x = e.clientX;
      pos.y = e.clientY;
      const interactive = e.target.closest?.(
        'button, a, input, [role="tab"], [role="button"]'
      );
      halo.classList.toggle('is-active', Boolean(interactive));
    };

    function frame() {
      // The halo lags the dot — the lamp swings behind the hand carrying it.
      pos.hx += (pos.x - pos.hx) * 0.14;
      pos.hy += (pos.y - pos.hy) * 0.14;

      dot.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
      halo.style.transform = `translate3d(${pos.hx}px, ${pos.hy}px, 0)`;
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    const hide = () => { dot.style.opacity = '0'; halo.style.opacity = '0'; };
    const show = () => { dot.style.opacity = ''; halo.style.opacity = ''; };

    window.addEventListener('pointermove', move, { passive: true });
    document.addEventListener('mouseleave', hide);
    document.addEventListener('mouseenter', show);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', move);
      document.removeEventListener('mouseleave', hide);
      document.removeEventListener('mouseenter', show);
      document.body.classList.remove('has-custom-cursor');
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <>
      <div ref={haloRef} className="cursor-halo" aria-hidden="true" />
      <div ref={dotRef} className="cursor-dot" aria-hidden="true" />
    </>
  );
}
