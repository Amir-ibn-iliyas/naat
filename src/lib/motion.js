/*
  GSAP writes inline styles, which outrank the `prefers-reduced-motion`
  block in index.css. Anything animated through GSAP has to opt out here
  instead.
*/

const QUERY = '(prefers-reduced-motion: reduce)';

export function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia(QUERY).matches;
}

/* Subscribe to changes so a mid-session preference flip is respected. */
export function onMotionPreferenceChange(handler) {
  if (typeof window === 'undefined' || !window.matchMedia) return () => {};
  const mq = window.matchMedia(QUERY);
  const listener = (e) => handler(e.matches);
  mq.addEventListener('change', listener);
  return () => mq.removeEventListener('change', listener);
}
