import { useRef, useEffect } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from '../lib/motion';

export default function Logo({ modeDescription }) {
  const logoRef = useRef(null);
  const descRef = useRef(null);

  // Reveal only once the Nastaliq face is ready, so we never flash the
  // naskh fallback — a different script style — and reflow.
  useEffect(() => {
    const el = logoRef.current;
    if (!el) return;

    let cancelled = false;
    const reduced = prefersReducedMotion();

    const reveal = () => {
      if (cancelled) return;
      if (reduced) {
        gsap.set(el, { opacity: 1, scale: 1, y: 0 });
        return;
      }
      gsap.fromTo(
        el,
        { opacity: 0, scale: 0.94, y: 24 },
        { opacity: 1, scale: 1, y: 0, duration: 1.1, ease: 'power3.out' }
      );
    };

    if (document.fonts?.load) {
      Promise.race([
        // Pass the actual glyphs so the correct unicode-range subset loads.
        document.fonts.load('700 1em "Noto Nastaliq Urdu"', 'محفل'),
        new Promise((resolve) => setTimeout(resolve, 2500)),
      ]).then(reveal, reveal);
    } else {
      reveal();
    }

    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const el = descRef.current;
    if (!el) return;
    if (prefersReducedMotion()) return;

    gsap.fromTo(
      el,
      { opacity: 0, y: 10 },
      { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' }
    );
  }, [modeDescription]);

  return (
    <div ref={logoRef} className="hero">
      {/* Dark radial scrim — guarantees the wordmark separates from the dome */}
      <div className="hero-scrim" aria-hidden="true" />

      {/* Wrapper carries the shadow so background-clip:text stays intact */}
      <div className="hero-title-shadow">
        <h1 className="hero-title" dir="rtl" lang="ur">محفل</h1>
      </div>

      <p className="hero-wordmark">Mehfil</p>

      <p ref={descRef} className="hero-desc">{modeDescription}</p>
    </div>
  );
}
