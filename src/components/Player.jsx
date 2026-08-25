import { useRef, useEffect, useState, useCallback } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from '../lib/motion';
import { sound } from '../lib/sound';

function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function Player({
  track,
  isPlaying,
  onPlayPause,
  onNext,
  onPrev,
  onProgress,
  progress,
  duration,
  currentTime,
}) {
  const playerRef = useRef(null);

  /* While the user is dragging, the scrubber is driven from here instead of
     from `progress` — the 250ms progress interval was overwriting the drag
     position four times a second, so the thumb snapped back under the cursor. */
  const [dragValue, setDragValue] = useState(null);

  useEffect(() => {
    const el = playerRef.current;
    if (!el) return;

    if (prefersReducedMotion()) {
      gsap.set(el, { opacity: 1, y: 0, scale: 1 });
      return;
    }

    gsap.fromTo(
      el,
      { opacity: 0, y: 40, scale: 0.95 },
      { opacity: 1, y: 0, scale: 1, duration: 0.8, ease: 'back.out(1.2)', delay: 0.6 }
    );
  }, []);

  useEffect(() => {
    const el = playerRef.current;
    if (!el) return;
    const info = el.querySelector('.player-meta');
    if (!info) return;

    if (prefersReducedMotion()) {
      gsap.set(info, { opacity: 1, x: 0 });
      return;
    }

    gsap.fromTo(
      info,
      { opacity: 0, x: 20 },
      { opacity: 1, x: 0, duration: 0.5, ease: 'power2.out' }
    );
  }, [track?.id]);

  const commitSeek = useCallback(() => {
    setDragValue((value) => {
      if (value !== null && onProgress) onProgress(value);
      return null;
    });
  }, [onProgress]);

  /* The controls stay put even before YouTube reports what is queued.
     Hiding the whole bar on missing metadata made the player look broken. */
  const title = track?.title || 'Loading…';
  const artist = track?.artist || '';

  const seekValue = dragValue ?? (progress || 0);
  const shownTime = dragValue !== null ? (dragValue / 100) * duration : currentTime;

  return (
    <div ref={playerRef} className="player-dock">
      <div className={`player-shell glass-card glow-pulse ${isPlaying ? '' : 'paused'}`}>

        <div className="player-art">
          <div className={`player-art-disc vinyl-spin ${isPlaying ? '' : 'paused'}`}>
            {track?.id && (
              <img
                src={`https://img.youtube.com/vi/${track.id}/mqdefault.jpg`}
                alt=""
                loading="lazy"
              />
            )}
          </div>
          <div className="player-art-hole" aria-hidden="true" />
        </div>

        <div className="player-meta">
          <p className="player-title">{title}</p>
          <p className="player-artist">{artist}</p>

          <input
            type="range"
            min="0"
            max="100"
            step="0.1"
            value={seekValue}
            onChange={(e) => setDragValue(parseFloat(e.target.value))}
            onPointerUp={commitSeek}
            onKeyUp={commitSeek}
            onBlur={commitSeek}
            className="seek-bar"
            aria-label="Seek"
            aria-valuetext={`${formatTime(shownTime)} of ${formatTime(duration)}`}
            style={{
              background: `linear-gradient(to right, rgba(255,255,255,0.9) ${seekValue}%, rgba(255,255,255,0.2) ${seekValue}%)`,
            }}
          />

          <div className="player-times">
            <span>{formatTime(shownTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
        </div>

        <div className="player-controls">
          <button type="button" aria-label="Previous track" onClick={onPrev} onMouseEnter={sound.hover} className="control-btn">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
            </svg>
          </button>

          <button
            type="button"
            aria-label={isPlaying ? 'Pause' : 'Play'}
            onClick={onPlayPause}
            onMouseEnter={sound.hover}
            className="play-btn control-btn"
          >
            {isPlaying ? (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
              </svg>
            ) : (
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            )}
          </button>

          <button type="button" aria-label="Next track" onClick={onNext} onMouseEnter={sound.hover} className="control-btn">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M16 6h2v12h-2zm-2 6L5.5 6v12z" />
            </svg>
          </button>
        </div>

      </div>
    </div>
  );
}
