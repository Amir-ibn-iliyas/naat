/*
  Runtime side of the envelope pipeline.

  YouTube's getCurrentTime() only updates about four times a second, so
  reading it directly gives a visibly stepped signal. We carry the playhead
  forward with performance.now() between polls and hard-resync whenever the
  reported time drifts far enough to matter.

  When a track has no envelope on disk, the driver falls back to a slow
  procedural swell so the scene still breathes — quieter than the real thing
  and deliberately so, rather than faking a beat it cannot know.
*/

const RESYNC_THRESHOLD = 0.12;   // seconds of drift before we snap
const cache = new Map();

export async function loadEnvelope(videoId) {
  if (!videoId) return null;
  if (cache.has(videoId)) return cache.get(videoId);

  const promise = fetch(`/envelopes/${videoId}.json`)
    .then((res) => (res.ok ? res.json() : null))
    .catch(() => null);

  cache.set(videoId, promise);
  return promise;
}

export function createEnvelopeDriver() {
  let envelope = null;
  let playing = false;

  let anchorTime = 0;      // playhead at last poll, seconds
  let anchorStamp = 0;     // performance.now() at last poll, ms

  return {
    setEnvelope(next) {
      envelope = next || null;
    },

    setPlaying(next) {
      playing = next;
      if (!next) anchorStamp = 0;
    },

    /* Called from the 250ms progress interval with the authoritative time. */
    sync(seconds) {
      const projected = this.playhead();
      if (!anchorStamp || Math.abs(projected - seconds) > RESYNC_THRESHOLD) {
        anchorTime = seconds;
        anchorStamp = performance.now();
      } else {
        // Small drift: ease the anchor instead of snapping, so the visuals
        // never jump on an ordinary poll.
        anchorTime += (seconds - projected) * 0.25;
        anchorStamp = performance.now();
      }
    },

    playhead() {
      if (!anchorStamp) return anchorTime;
      if (!playing) return anchorTime;
      return anchorTime + (performance.now() - anchorStamp) / 1000;
    },

    reset() {
      anchorTime = 0;
      anchorStamp = 0;
    },

    /* Returns { bass, mid, high }, each 0..1. */
    sample(elapsed) {
      if (!playing) return { bass: 0, mid: 0, high: 0 };

      if (!envelope) {
        /* No analysis for this track. A slow swell, deliberately smooth:
           it drives the steady ripple pulse in App.jsx so the water still
           moves with playback, but it changes too gradually to ever trip
           the onset detector — no invented beats.
           Real beat response needs: npm run analyze -- <file> <youtube-id> */
        const t = elapsed;
        return {
          bass: 0.18 + Math.sin(t * 0.6) * 0.12,
          mid: 0.14 + Math.sin(t * 0.37 + 1.2) * 0.10,
          high: 0.08 + Math.sin(t * 0.9 + 2.6) * 0.05,
        };
      }

      const t = this.playhead();
      const pos = t * envelope.fps;
      const i = Math.floor(pos);
      const frac = pos - i;
      const last = envelope.bass.length - 1;

      if (i < 0) return { bass: 0, mid: 0, high: 0 };
      if (i >= last) {
        return {
          bass: envelope.bass[last],
          mid: envelope.mid[last],
          high: envelope.high[last],
        };
      }

      // Linear interpolation between analysis frames — at 30fps against a
      // 60fps render this is the difference between smooth and stepped.
      const lerp = (arr) => arr[i] + (arr[i + 1] - arr[i]) * frac;

      return {
        bass: lerp(envelope.bass),
        mid: lerp(envelope.mid),
        high: lerp(envelope.high),
      };
    },

    get hasEnvelope() {
      return Boolean(envelope);
    },
  };
}
