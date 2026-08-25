import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../lib/motion';

/*
  A small lamp that follows the pointer and brightens over anything
  interactive. Suppressed on touch devices and under reduced motion, where
  the native cursor is the right answer.
*/
export default function Cursor() {
  const dotRef = useRef(null);
  const haloRef = useRef(null);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    if (!window.matchMedia('(pointer: fine)').matches) return;

    document.body.classList.add('has-custom-cursor');

    const dot = dotRef.current;
    const halo = haloRef.current;
    const pos = { x: innerWidth / 2, y: innerHeight / 2, hx: innerWidth / 2, hy: innerHeight / 2 };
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
  }, []);

  return (
    <>
      <div ref={haloRef} className="cursor-halo" aria-hidden="true" />
      <div ref={dotRef} className="cursor-dot" aria-hidden="true" />
    </>
  );
}
