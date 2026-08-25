/*
  UI sound design.

  Every tone here is synthesised with oscillators — no audio files, nothing
  to load, nothing to license. The YouTube constraint only blocks *reading*
  its audio; our own Web Audio graph works normally alongside it.

  Pitches are drawn from a Yaman-leaning set (C, D, E, F#, G, B) so the
  interface chimes sit inside the same tonal world as the music rather than
  cutting across it.
*/

import { prefersReducedMotion } from './motion';

const SCALE = {
  hover: 1174.66,   // D6 — barely there
  tick: 987.77,     // B5
  select: 783.99,   // G5
  enter: 587.33,    // D5
  transition: 392.0 // G4
};

let ctx = null;
let master = null;
let enabled = false;
let unlocked = false;

function ensureContext() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;

  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.0;
  master.connect(ctx.destination);
  return ctx;
}

/* Browsers require a user gesture before audio will start. */
export function unlockAudio() {
  const c = ensureContext();
  if (!c) return;
  if (c.state === 'suspended') c.resume();
  unlocked = true;
}

export function setSoundEnabled(next) {
  enabled = next;
  const c = ensureContext();
  if (!c || !master) return;
  // Ramp rather than set — an instant gain change is an audible click.
  master.gain.cancelScheduledValues(c.currentTime);
  master.gain.linearRampToValueAtTime(next ? 0.5 : 0.0, c.currentTime + 0.12);
}

export function isSoundEnabled() {
  return enabled;
}

function voice({ freq, duration = 0.18, type = 'sine', gain = 0.1, detune = 0 }) {
  if (!enabled || !unlocked || prefersReducedMotion()) return;
  const c = ensureContext();
  if (!c || c.state !== 'running') return;

  const osc = c.createOscillator();
  const env = c.createGain();
  const filter = c.createBiquadFilter();

  osc.type = type;
  osc.frequency.value = freq;
  osc.detune.value = detune;

  filter.type = 'lowpass';
  filter.frequency.value = 4200;
  filter.Q.value = 0.6;

  const now = c.currentTime;
  env.gain.setValueAtTime(0, now);
  env.gain.linearRampToValueAtTime(gain, now + 0.008);
  env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(filter).connect(env).connect(master);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export const sound = {
  hover() {
    voice({ freq: SCALE.hover, duration: 0.09, gain: 0.035, type: 'sine' });
  },

  tick() {
    voice({ freq: SCALE.tick, duration: 0.12, gain: 0.05, type: 'triangle' });
  },

  select() {
    // Struck note: fundamental plus a detuned fifth, the second slightly late.
    voice({ freq: SCALE.select, duration: 0.5, gain: 0.07, type: 'triangle' });
    setTimeout(() => voice({
      freq: SCALE.select * 1.5, duration: 0.4, gain: 0.035, type: 'sine', detune: -4,
    }), 28);
  },

  enter() {
    voice({ freq: SCALE.enter, duration: 0.9, gain: 0.08, type: 'sine' });
    setTimeout(() => voice({
      freq: SCALE.enter * 2, duration: 0.7, gain: 0.03, type: 'sine',
    }), 60);
  },

  transition() {
    voice({ freq: SCALE.transition, duration: 1.1, gain: 0.06, type: 'sine' });
    setTimeout(() => voice({
      freq: SCALE.transition * 1.5, duration: 0.8, gain: 0.028, type: 'sine', detune: 6,
    }), 90);
  },

};
