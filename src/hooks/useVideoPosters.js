import { useEffect, useState } from 'react';

/*
  Real poster frames, grabbed in the browser.

  No ffmpeg, no build step, no extra files to keep in sync — the browser
  already decodes these clips, so we seek one offscreen <video> to a frame
  and draw it into a canvas. Because it seeks rather than plays, only the
  byte range around that timestamp is fetched.

  Runs on idle so it never competes with the stage's own video load.
*/
export default function useVideoPosters(sources, { size = 192 } = {}) {
  const [posters, setPosters] = useState({});
  const key = sources.join('|');

  useEffect(() => {
    let cancelled = false;

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    function grab(src) {
      return new Promise((resolve) => {
        let settled = false;

        const finish = (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          video.removeEventListener('loadedmetadata', onMeta);
          video.removeEventListener('seeked', onSeeked);
          video.removeEventListener('error', onError);
          resolve(value);
        };

        const onMeta = () => {
          // A third of the way in — past any fade-up at the head of the clip.
          const d = video.duration;
          video.currentTime = Number.isFinite(d) && d > 0 ? d * 0.34 : 1.5;
        };

        const onSeeked = () => {
          try {
            const vw = video.videoWidth;
            const vh = video.videoHeight;
            if (!vw || !vh) return finish(null);

            // Centre-crop to a square so the thumbnail never distorts.
            const s = Math.min(vw, vh);
            ctx.drawImage(video, (vw - s) / 2, (vh - s) / 2, s, s, 0, 0, size, size);
            finish(canvas.toDataURL('image/jpeg', 0.74));
          } catch {
            finish(null);   // tainted canvas or a decode failure
          }
        };

        const onError = () => finish(null);
        const timer = setTimeout(() => finish(null), 7000);

        video.addEventListener('loadedmetadata', onMeta);
        video.addEventListener('seeked', onSeeked);
        video.addEventListener('error', onError);
        video.src = src;
        video.load();
      });
    }

    async function run() {
      const out = {};
      for (const src of sources) {
        if (cancelled) return;
        const url = await grab(src);
        if (url) out[src] = url;
      }
      if (!cancelled && Object.keys(out).length) setPosters(out);
    }

    const start = () => { if (!cancelled) run(); };
    const idle = typeof requestIdleCallback === 'function';
    const handle = idle
      ? requestIdleCallback(start, { timeout: 2500 })
      : setTimeout(start, 1500);

    return () => {
      cancelled = true;
      if (idle) cancelIdleCallback(handle);
      else clearTimeout(handle);
      video.removeAttribute('src');
      video.load();
    };
  }, [key, size]);

  return posters;
}
