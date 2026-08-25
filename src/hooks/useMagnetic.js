import { useEffect } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from '../lib/motion';

/*
  Magnetic pull. Within `radius` the element leans toward the pointer by up
  to `strength` of the offset, then springs back on exit.
*/
export default function useMagnetic(ref, { strength = 0.32, radius = 70 } = {}) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (prefersReducedMotion()) return;
    if (!window.matchMedia('(pointer: fine)').matches) return;

    const quickX = gsap.quickTo(el, 'x', { duration: 0.4, ease: 'power3.out' });
    const quickY = gsap.quickTo(el, 'y', { duration: 0.4, ease: 'power3.out' });

    const move = (e) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;

      if (Math.hypot(dx, dy) > radius + Math.max(r.width, r.height) / 2) {
        quickX(0);
        quickY(0);
        return;
      }
      quickX(dx * strength);
      quickY(dy * strength);
    };

    const reset = () => { quickX(0); quickY(0); };

    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('blur', reset);

    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('blur', reset);
      gsap.killTweensOf(el);
    };
  }, [ref, strength, radius]);
}
