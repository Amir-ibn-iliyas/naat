import { useEffect, useRef } from 'react';

/*
  Other people in the room, drawn as soft drifting lights rather than
  labelled cursors — a mehfil is an atmosphere, not a shared document.

  Rendered to a 2D canvas rather than DOM nodes: peer positions arrive at
  12Hz and are eased every frame, which would thrash layout as elements.
*/
export default function PresenceLights({ peersRef }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener('resize', resize);

    function frame() {
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);

      const peers = peersRef.current || [];
      for (const p of peers) {
        // Ease toward the last broadcast position so 12Hz updates read as
        // drift rather than teleporting.
        p.px += (p.x - p.px) * 0.08;
        p.py += (p.y - p.py) * 0.08;

        const x = p.px * w;
        const y = p.py * h;

        const g = ctx.createRadialGradient(x, y, 0, x, y, 90);
        g.addColorStop(0, 'rgba(245, 197, 66, 0.30)');
        g.addColorStop(0.4, 'rgba(212, 168, 67, 0.10)');
        g.addColorStop(1, 'rgba(212, 168, 67, 0)');

        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, 90, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 240, 200, 0.55)';
        ctx.beginPath();
        ctx.arc(x, y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [peersRef]);

  return <canvas ref={canvasRef} className="presence-lights" aria-hidden="true" />;
}
