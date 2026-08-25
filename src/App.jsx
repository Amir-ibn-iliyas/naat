import { useState, useRef, useCallback, useEffect } from 'react';
import YouTube from 'react-youtube';

import Stage from './components/Stage';
import Intro from './components/Intro';
import Cursor from './components/Cursor';
import PresenceLights from './components/PresenceLights';
import PlaylistDial from './components/PlaylistDial';
import Player from './components/Player';
import Logo from './components/Logo';
import Clock from './components/Clock';

import { prefersReducedMotion } from './lib/motion';
import { createEnvelopeDriver, loadEnvelope } from './lib/envelope';
import { createPresence } from './lib/presence';
import { sound, setSoundEnabled, unlockAudio } from './lib/sound';
import playlists, { queueFor, localTrack } from './playlists';
import { RIPPLE } from './rippleConfig';
import { cleanTitle } from './lib/title';
import useSwipe from './hooks/useSwipe';
import useWakeLock from './hooks/useWakeLock';

/* Frozen. The playlist is handed to the player imperatively via
   cuePlaylist — putting it in playerVars would change `opts`, and
   react-youtube tears the whole player down and rebuilds it when that
   happens. */
const YT_OPTS = {
  height: '200',
  width: '200',
  playerVars: {
    autoplay: 0,
    controls: 0,
    disablekb: 1,
    fs: 0,
    iv_load_policy: 3,
    modestbranding: 1,
    rel: 0,
    origin: window.location.origin,
  },
};

/* Which playlist is actually loaded right now. Comparing this before and
   after cuePlaylist is the only reliable way to know the swap has landed:
   getVideoData() and getPlaylist() lag *together*, so checking one against
   the other always agrees even while both are still the previous queue. */
function playlistSignature(player) {
  const list = player?.getPlaylist?.();
  return Array.isArray(list) ? list.join(',') : '';
}

const RESUME_KEY = 'mehfil:resume';
const VOLUME_KEY = 'mehfil:volume';

function loadVolume() {
  try {
    const v = Number(localStorage.getItem(VOLUME_KEY));
    return Number.isFinite(v) && v >= 0 && v <= 100 ? v : 80;
  } catch {
    return 80;
  }
}

function loadResume() {
  try {
    return JSON.parse(localStorage.getItem(RESUME_KEY)) || {};
  } catch {
    return {};   // private mode, or nothing stored yet
  }
}

function saveResume(map) {
  try {
    localStorage.setItem(RESUME_KEY, JSON.stringify(map));
  } catch {
    /* storage unavailable — resuming is a convenience, not a requirement */
  }
}

export default function App() {
  const [activeMode, setActiveMode] = useState('naat');
  const [track, setTrack] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [entered, setEntered] = useState(false);
  const [stageReady, setStageReady] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playerReady, setPlayerReady] = useState(false);
  const [volume, setVolume] = useState(loadVolume);
  const [queue, setQueue] = useState({ ids: [], index: 0 });

  const ytPlayerRef = useRef(null);
  const progressInterval = useRef(null);
  const stageRef = useRef(null);
  const peersRef = useRef([]);
  const presenceRef = useRef(null);
  const driverRef = useRef(null);
  const isPlayingRef = useRef(false);
  const wipeOriginRef = useRef({ x: 0.86, y: 0.86 });
  const dialRef = useRef(null);
  const mutedRef = useRef(false);
  const volumeRef = useRef(80);
  const modeRef = useRef(activeMode);
  const readTrackRef = useRef(null);
  const ensureTrackRef = useRef(null);
  const trackPollRef = useRef(null);
  const resumeRef = useRef(loadResume());
  const cueVerifyRef = useRef(null);
  isPlayingRef.current = isPlaying;
  mutedRef.current = muted;
  volumeRef.current = volume;
  modeRef.current = activeMode;

  const currentPlaylist = playlists[activeMode];

  // ── Envelope driver (Phase 02) ────────────────────────────────────────
  if (!driverRef.current) driverRef.current = createEnvelopeDriver();

  useEffect(() => {
    let cancelled = false;
    driverRef.current.setEnvelope(null);
    driverRef.current.reset();

    loadEnvelope(track?.id).then((env) => {
      if (!cancelled) driverRef.current.setEnvelope(env);
    });

    return () => { cancelled = true; };
  }, [track?.id]);

  useEffect(() => {
    driverRef.current.setPlaying(isPlaying);
  }, [isPlaying]);

  /* Feed the shader every frame. Kept out of React state deliberately —
     this runs at 60fps and must never trigger a render. */
  useEffect(() => {
    let raf;
    const start = performance.now();

    let prevBass = 0;
    let lastBeat = 0;
    let lastPulse = 0;
    let level = RIPPLE.idleLevel;

    const tick = () => {
      const stage = stageRef.current;
      if (stage) {
        const now = performance.now();
        const { bass, mid, high } = driverRef.current.sample((now - start) / 1000);
        stage.setAudio(bass, mid, high);

        const playing = isPlayingRef.current;

        /* The water is still while the room is. Level eases between the two
           states rather than switching, so play/pause reads as the surface
           settling instead of a hard cut. */
        const target = playing ? RIPPLE.playingLevel : RIPPLE.idleLevel;
        level += (target - level) * RIPPLE.levelEase;
        stage.setUniform('uRipple', level);

        if (playing) {
          const scatter = () => {
            const angle = Math.random() * Math.PI * 2;
            const radius = 0.10 + Math.random() * 0.24;
            return [
              0.5 + Math.cos(angle) * radius,
              0.5 + Math.sin(angle) * radius * 0.7,
            ];
          };

          /* A steady pulse, always. This is what guarantees the surface
             visibly moves with playback even for a track that has not been
             analysed — the onset detector below can only fire once real
             envelope data exists. */
          if (now - lastPulse > RIPPLE.pulseEvery) {
            lastPulse = now;
            const [x, y] = scatter();
            stage.drop(x, y, RIPPLE.pulseStrength + bass * RIPPLE.pulseFromAudio);
          }

          /* Sharper hits on the actual beat, when we have the data for it. */
          if (
            bass > RIPPLE.beatThreshold
            && bass - prevBass > RIPPLE.beatRise
            && now - lastBeat > RIPPLE.beatMinGap
          ) {
            lastBeat = now;
            const [x, y] = scatter();
            stage.drop(x, y, RIPPLE.beatStrength * (0.5 + bass));
          }
        }
        prevBass = bass;
      }
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* One control for everything audible: the track and the interface
     tones. The toggle used to gate only the synthesised UI sounds, which
     is not what a speaker icon on a music site promises. */
  useEffect(() => {
    const player = ytPlayerRef.current;
    if (player) {
      if (muted) player.mute?.();
      else player.unMute?.();
    }
    setSoundEnabled(!muted);
  }, [muted]);

  /* Stops the screen sleeping mid-track. Not background playback — see
     the note in the hook; a YouTube embed cannot do that. */
  useWakeLock(isPlaying);

  const toggleMute = useCallback(() => {
    unlockAudio();          // must happen inside the gesture
    setMuted((m) => !m);
  }, []);

  useEffect(() => {
    ytPlayerRef.current?.setVolume?.(volume);
    try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch { /* private mode */ }
  }, [volume]);

  /* Dragging away from silence is an unmute in every music app, so it is
     one here too rather than leaving the icon contradicting the slider. */
  const handleVolume = useCallback((value) => {
    setVolume(value);
    if (value > 0) setMuted(false);
    else setMuted(true);
  }, []);

  // ── Presence (Phase 04) ───────────────────────────────────────────────
  useEffect(() => {
    const presence = createPresence({
      onPeers: (peers) => { peersRef.current = peers; },
      onRipple: (x, y) => {
        // Someone else's click lands in your water too.
        stageRef.current?.drop(x, 1 - y, RIPPLE.dropPeer);
      },
    });

    presenceRef.current = presence;
    return () => presence.destroy();
  }, []);

  const handleStagePointer = useCallback((x, y) => {
    presenceRef.current?.setPointer(x, y);
  }, []);

  const handleStageRipple = useCallback((x, y) => {
    presenceRef.current?.sendRipple(x, y);
  }, []);

  const handleStageReady = useCallback(() => setStageReady(true), []);

  /* Hand the queue to YouTube rather than stepping through ids ourselves.
     cuePlaylist takes either a playlist id or an array of video ids, so a
     real YouTube playlist and a hand-written list behave identically —
     including playlists that mix videos from many different channels. */
  const queueMode = useCallback((mode, { autoplay = false } = {}) => {
    const player = ytPlayerRef.current;
    const base = queueFor(mode);
    if (!player || !base) return;

    const before = playlistSignature(player);
    clearInterval(cueVerifyRef.current);

    const cue = (opts) => {
      if (autoplay) player.loadPlaylist(opts);
      else player.cuePlaylist(opts);
    };

    /* Cue the bare playlist first. An index passed on this call is dropped
       whenever it is out of range, and it takes the entire call with it —
       so the saved position is applied below, once the queue has actually
       loaded and its length is known. */
    cue(base);
    player.setLoop?.(true);          // wrap round at the end of the queue
    ensureTrackRef.current?.(before);

    /* cuePlaylist can be silently ignored while the player is mid-state.
       Nothing throws and no event fires, so the only way to know it landed
       is to watch for the loaded queue to change — and nudge it if it
       does not. This is what made switching look one playlist behind. */
    let tries = 0;
    cueVerifyRef.current = setInterval(() => {
      const sig = playlistSignature(player);

      if (sig && sig !== before) {
        clearInterval(cueVerifyRef.current);

        /* Now the length is known, so the stored index can be validated.
           Index and time are restored independently: being on track 1 means
           index 0, and gating the whole block on index > 0 threw away the
           position within that track. */
        const saved = resumeRef.current[mode] || {};
        const len = player.getPlaylist?.()?.length || 0;
        const index = saved.index > 0 && saved.index < len ? saved.index : 0;
        const at = saved.time > 2 ? Math.floor(saved.time) : 0;

        if (index > 0 || at > 0) {
          cue({ ...base, index, startSeconds: at });
        }

        ensureTrackRef.current?.(before);
        return;
      }

      tries += 1;
      if (tries === 4 || tries === 10) {
        cue(base);      // second attempt without the resume position
      } else if (tries > 20) {
        clearInterval(cueVerifyRef.current);
        console.error(
          `[mehfil] playlist for "${mode}" never loaded (${playlists[mode]?.playlistId}). `
          + 'Check it is Public or Unlisted and that its videos allow embedding.'
        );
      }
    }, 250);
  }, []);

  /* Remember where this mode was, so returning to it does not start over.
     Called on the way out of a mode and periodically during playback, so a
     reload mid-track also comes back to the right place. */
  const lastSaveRef = useRef(0);
  const captureResume = useCallback(({ force = false } = {}) => {
    const player = ytPlayerRef.current;
    const mode = modeRef.current;
    if (!player || typeof player.getPlaylistIndex !== 'function') return;

    const now = performance.now();
    if (!force && now - lastSaveRef.current < 2000) return;

    const index = player.getPlaylistIndex();
    const time = player.getCurrentTime?.() || 0;
    if (index < 0) return;

    lastSaveRef.current = now;
    resumeRef.current = { ...resumeRef.current, [mode]: { index, time } };
    saveResume(resumeRef.current);
  }, []);

  const captureResumeRef = useRef(captureResume);
  useEffect(() => { captureResumeRef.current = captureResume; }, [captureResume]);

  /* Track metadata comes from the player, because with a playlist we do not
     know what is in the queue until YouTube tells us. getVideoData is
     undocumented but long-standing and is the only client-side route to a
     title without an API key. */
  const readTrack = useCallback(() => {
    const player = ytPlayerRef.current;
    if (typeof player?.getVideoData !== 'function') return false;

    const data = player.getVideoData() || {};
    /* Right after cuePlaylist the video module is often still loading and
       this comes back empty, so callers retry rather than assume. */
    if (!data.video_id) return false;

    const list = player.getPlaylist?.();
    setQueue({
      ids: Array.isArray(list) ? list : [],
      index: player.getPlaylistIndex?.() ?? 0,
    });

    const known = localTrack(activeMode, data.video_id);
    setTrack({
      id: data.video_id,
      title: known?.title || cleanTitle(data.title) || 'Unknown track',
      /* data.author is the uploading channel, not the reciter — with
         playlists spanning many channels it was noise, so it is dropped. */
      artist: known?.artist || '',
    });
    return true;
  }, [activeMode]);

  useEffect(() => { readTrackRef.current = readTrack; }, [readTrack]);

  /* cuePlaylist does not guarantee metadata is ready by the time the CUED
     event fires, so ask again for a few seconds rather than once. */
  useEffect(() => {
    ensureTrackRef.current = (beforeSignature) => {
      clearInterval(trackPollRef.current);

      const attempt = () => {
        const player = ytPlayerRef.current;
        if (!player) return false;

        /* Hold off until the loaded playlist is no longer the one we just
           replaced. Without this the first successful read was the previous
           queue's track, which is why switching appeared one step behind. */
        if (beforeSignature !== undefined
            && playlistSignature(player) === beforeSignature) return false;

        return readTrackRef.current();
      };

      if (attempt()) return;

      let tries = 0;
      trackPollRef.current = setInterval(() => {
        if (attempt()) {
          clearInterval(trackPollRef.current);
        } else if (++tries > 32) {
          clearInterval(trackPollRef.current);
          // Give up waiting and show whatever the player has.
          readTrackRef.current();
          console.warn('[mehfil] queue did not change within 8s — is the playlist public?');
        }
      }, 250);
    };

    return () => {
      clearInterval(trackPollRef.current);
      clearInterval(cueVerifyRef.current);
    };
  }, []);

  // ── Playback ──────────────────────────────────────────────────────────
  /* nextVideo() stops dead on the last item and previousVideo() does the
     same on the first, so both ends are wrapped explicitly. setLoop(true)
     covers the same case when a track simply runs out. */
  const step = useCallback((direction) => {
    const player = ytPlayerRef.current;
    if (!player) return;

    const list = player.getPlaylist?.();
    const index = player.getPlaylistIndex?.() ?? 0;
    const len = Array.isArray(list) ? list.length : 0;

    if (len > 1) {
      const next = (index + direction + len) % len;
      if (next !== index + direction) {   // we wrapped
        player.playVideoAt(next);
        return;
      }
    }

    if (direction > 0) player.nextVideo();
    else player.previousVideo();
  }, []);

  const handleSelectTrack = useCallback((i) => {
    ytPlayerRef.current?.playVideoAt(i);
  }, []);

  const handleNext = useCallback(() => step(1), [step]);
  const handlePrev = useCallback(() => step(-1), [step]);

  /* onPlayerStateChange registers once with the YouTube API, so calling
     handleNext directly captured the first render's copy — and with it the
     initial activeMode. Routed through a ref instead. */
  const handleNextRef = useRef(handleNext);
  useEffect(() => { handleNextRef.current = handleNext; }, [handleNext]);

  const queueModeRef = useRef(queueMode);
  useEffect(() => { queueModeRef.current = queueMode; }, [queueMode]);

  const onPlayerReady = useCallback((event) => {
    ytPlayerRef.current = event.target;
    event.target.setVolume(volumeRef.current);
    if (mutedRef.current) event.target.mute();
    setPlayerReady(true);

    // Cue, not load: the intro's entry gesture is what starts playback.
    queueModeRef.current(modeRef.current, { autoplay: false });
  }, []);

  const onPlayerStateChange = useCallback((event) => {
    const state = event.data;
    // ENDED=0, PLAYING=1, PAUSED=2, BUFFERING=3, CUED=5
    if (state === 1) {
      setIsPlaying(true);
      setDuration(ytPlayerRef.current?.getDuration() || 0);
      ensureTrackRef.current?.();

      if (progressInterval.current) clearInterval(progressInterval.current);
      progressInterval.current = setInterval(() => {
        const player = ytPlayerRef.current;
        if (player && typeof player.getCurrentTime === 'function') {
          const ct = player.getCurrentTime();
          const d = player.getDuration();
          setCurrentTime(ct);
          setDuration(d);
          setProgress(d > 0 ? (ct / d) * 100 : 0);
          driverRef.current.sync(ct);

          captureResumeRef.current?.();   // throttled internally
        }
      }, 250);
    } else if (state === 2) {
      setIsPlaying(false);
      captureResumeRef.current?.({ force: true });
      if (progressInterval.current) clearInterval(progressInterval.current);
    } else if (state === 0) {
      /* ENDED. With a queue the player advances on its own, so this only
         fires on the last item — where wrapping back to the start is the
         behaviour we want. */
      handleNextRef.current();
    } else if (state === 5) {
      // CUED: a new item is staged. Show its title even before it plays.
      const player = ytPlayerRef.current;
      ensureTrackRef.current?.();

      /* Read the real position rather than assuming zero — a resumed queue
         is cued part-way in, and forcing 0:00 here made it look as though
         the position had been lost. */
      const ct = player?.getCurrentTime?.() || 0;
      const d = player?.getDuration?.() || 0;
      setCurrentTime(ct);
      setDuration(d);
      setProgress(d > 0 ? (ct / d) * 100 : 0);
      driverRef.current.sync(ct);
    }
  }, []);

  useEffect(() => () => {
    if (progressInterval.current) clearInterval(progressInterval.current);
  }, []);

  const handlePlayPause = useCallback(() => {
    const player = ytPlayerRef.current;
    if (!player) return;
    sound.tick();
    if (isPlaying) player.pauseVideo();
    else player.playVideo();
  }, [isPlaying]);

  const handleSeek = useCallback((value) => {
    const player = ytPlayerRef.current;
    if (!player || !duration) return;
    const seekTo = (value / 100) * duration;
    player.seekTo(seekTo, true);
    setProgress(value);
    setCurrentTime(seekTo);
    driverRef.current.sync(seekTo);
  }, [duration]);

  const handleModeChange = useCallback((mode, event) => {
    if (mode === activeMode) return;

    /* The shockwave is born wherever the card was tapped, so the
       transition reads as caused by the touch rather than scripted. */
    if (event?.clientX != null) {
      wipeOriginRef.current = {
        x: event.clientX / window.innerWidth,
        y: event.clientY / window.innerHeight,
      };
    }

    // Save the outgoing mode's position before anything is torn down.
    captureResumeRef.current?.({ force: true });

    sound.transition();

    setActiveMode(mode);
    setProgress(0);
    setCurrentTime(0);
    setDuration(0);
    setIsPlaying(false);
    setTrack(null);
    driverRef.current.reset();

    queueMode(mode, { autoplay: false });
  }, [activeMode, queueMode]);

  /* Swipe left/right between playlists on touch, arrow keys on desktop.
     The shockwave starts from where the gesture ended, or from the middle
     of the screen for a keypress. */
  const handleSwipe = useCallback((direction, at) => {
    const order = Object.keys(playlists);
    const i = order.indexOf(activeMode);
    const next = order[(i + direction + order.length) % order.length];

    dialRef.current?.close();
    handleModeChange(next, at);
  }, [activeMode, handleModeChange]);

  useSwipe(handleSwipe, { enabled: entered });

  // ── Intro handoff (Phase 03) ──────────────────────────────────────────
  const handleEnter = useCallback(({ silent }) => {
    setEntered(true);
    if (!silent) {
      // The entry gesture is the user activation the autoplay policy needs.
      ytPlayerRef.current?.playVideo();
    }
  }, []);

  return (
    <main className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden">
      <Stage
        videoSrc={currentPlaylist.video}
        isPlaying={isPlaying}
        stageRef={stageRef}
        wipeOriginRef={wipeOriginRef}
        onPointer={handleStagePointer}
        onRipple={handleStageRipple}
        onReady={handleStageReady}
      />

      <PresenceLights peersRef={peersRef} />

      <Cursor />


      <Intro
        stageRef={stageRef}
        stageReady={stageReady}
        playerReady={playerReady}
        onEnter={handleEnter}
      />

      <div className={`shell ${entered ? 'is-entered' : ''}`}>
        <Clock />

        <PlaylistDial
          activeMode={activeMode}
          onModeChange={handleModeChange}
          dialRef={dialRef}
        />

        <Logo modeDescription={currentPlaylist.description} />

        <Player
          track={track}
          isPlaying={isPlaying}
          onPlayPause={handlePlayPause}
          onNext={handleNext}
          onPrev={handlePrev}
          progress={progress}
          duration={duration}
          currentTime={currentTime}
          onProgress={handleSeek}
          muted={muted}
          onToggleMute={toggleMute}
          volume={volume}
          onVolume={handleVolume}
          queue={queue}
          modeLabel={currentPlaylist.labelEn}
          onSelectTrack={handleSelectTrack}
        />
      </div>

      {/* Parked offscreen at a real size — browsers refuse playback in
          effectively-invisible iframes, which 1x1 + opacity:0 qualifies as. */}
      <div className="yt-player-container">
        <YouTube
          opts={YT_OPTS}
          onReady={onPlayerReady}
          onStateChange={onPlayerStateChange}
        />
      </div>
    </main>
  );
}
