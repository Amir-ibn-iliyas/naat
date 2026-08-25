import { useRef, useEffect, useState, useCallback } from 'react';
import gsap from 'gsap';
import { prefersReducedMotion } from '../lib/motion';
import { sound } from '../lib/sound';
import Queue from './Queue';

/* Hover-capable pointers get the slider on hover, the way desktop players
   do. Touch has no hover and no room for it inline — measured at 33px left
   for the title on a 371px screen — so there the speaker opens a popover. */
function hasHover() {
  return typeof window !== 'undefined'
    && window.matchMedia?.('(hover: hover)').matches;
}

function VolumeIcon({ level, muted }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M4 9v6h4l5 4V5L8 9H4z" />
      {muted || level === 0 ? (
        <path d="M16.5 9.5l5 5m0-5l-5 5" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      ) : (
        <>
          <path d="M16.5 8.5a5 5 0 0 1 0 7" fill="none"
                stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          {level > 50 && (
            <path d="M19 6a8.5 8.5 0 0 1 0 12" fill="none"
                  stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          )}
        </>
      )}
    </svg>
  );
}

function Volume({ volume, muted, onVolume, onToggleMute }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const hover = hasHover();
  const level = muted ? 0 : volume;

  useEffect(() => {
    if (!open) return;
    const away = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  return (
    <div ref={rootRef} className={`player-volume ${open ? 'is-open' : ''}`}>
      <button
        type="button"
        className="control-btn player-mute"
        onClick={() => (hover ? onToggleMute() : setOpen((v) => !v))}
        onMouseEnter={sound.hover}
        aria-pressed={hover ? muted : undefined}
        aria-expanded={hover ? undefined : open}
        aria-label={hover ? (muted ? 'Unmute' : 'Mute') : 'Volume'}
      >
        <VolumeIcon level={level} muted={muted} />
      </button>

      <div className="player-volume-panel">
        {!hover && (
          <button
            type="button"
            className="control-btn player-volume-mute"
            onClick={onToggleMute}
            aria-pressed={muted}
            aria-label={muted ? 'Unmute' : 'Mute'}
          >
            <VolumeIcon level={level} muted={muted} />
          </button>
        )}
        <input
          type="range"
          min="0"
          max="100"
          step="1"
          value={level}
          onChange={(e) => onVolume(parseInt(e.target.value, 10))}
          className="volume-bar"
          aria-label="Volume"
          aria-valuetext={`${level}%`}
          style={{
            background: `linear-gradient(to right, rgba(255,255,255,0.85) ${level}%, rgba(255,255,255,0.2) ${level}%)`,
          }}
        />
      </div>
    </div>
  );
}

function formatTime(seconds) {
  if (!seconds || isNaN(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export default function Player({
  track,
  isPlaying,
  muted,
  onToggleMute,
  volume,
  onVolume,
  queue,
  modeLabel,
  onSelectTrack,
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
  const [queueOpen, setQueueOpen] = useState(false);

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

  const chooseTrack = useCallback((i) => {
    setQueueOpen(false);
    onSelectTrack?.(i);
  }, [onSelectTrack]);

  const commitSeek = useCallback(() => {
    setDragValue((value) => {
      if (value !== null && onProgress) onProgress(value);
      return null;
    });
  }, [onProgress]);

  /* The controls stay put even before YouTube reports what is queued.
     Hiding the whole bar on missing metadata made the player look broken. */
  const title = track?.title || 'Loading…';

  const seekValue = dragValue ?? (progress || 0);
  const shownTime = dragValue !== null ? (dragValue / 100) * duration : currentTime;

  return (
    <div ref={playerRef} className="player-dock">
      <Queue
        open={queueOpen}
        ids={queue?.ids || []}
        index={queue?.index || 0}
        modeLabel={modeLabel}
        onSelect={chooseTrack}
        onClose={() => setQueueOpen(false)}
      />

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
          <button
            type="button"
            className="player-open-queue"
            onClick={() => { sound.tick(); setQueueOpen((v) => !v); }}
            onMouseEnter={sound.hover}
            aria-expanded={queueOpen}
            aria-label={`${title} — show playlist`}
          >
            <span className="player-title">{title}</span>
            {queue?.ids?.length > 0 && (
              /* The counter is gone, so this carries the affordance —
                 without it nothing suggests the title opens anything. */
              <svg className="player-queue-caret" width="11" height="11"
                   viewBox="0 0 24 24" fill="none" stroke="currentColor"
                   strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"
                   aria-hidden="true">
                <path d="M6 15l6-6 6 6" />
              </svg>
            )}
          </button>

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

          <Volume
            volume={volume}
            muted={muted}
            onVolume={onVolume}
            onToggleMute={onToggleMute}
          />
        </div>

      </div>
    </div>
  );
}
