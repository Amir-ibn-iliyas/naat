/*
  ═══════════════════════════════════════════════════════════════════
   RIPPLE — every tuning value lives here. Nothing else to hunt for.
  ═══════════════════════════════════════════════════════════════════

  Change a number, save, and the dev server hot-reloads it. Nothing here
  needs a rebuild.

  Used by:
    src/webgl/Stage.js        — uploads these as shader uniforms
    src/components/Stage.jsx  — pointer and touch drops
    src/App.jsx               — the music-driven drops
*/

export const RIPPLE = {

  // ── How strongly the water distorts the picture ──────────────────
  // The main "power" dial. 0 = flat, 0.13 = current, 0.35 = the old
  // over-the-top setting.
  displacement: 0.13,

  // Gold highlight along the crest of each wave. 0 turns it off.
  crest: 0.10,

  // Colour fringing at the wave edges. Subtle; raise for a glassier look.
  chroma: 0.25,


  // ── How long a wave lives ────────────────────────────────────────
  // Energy kept per frame. 0.90 = short plink, 0.985 = current,
  // 0.995 = very long, pond-like. Above 0.997 it never settles.
  damping: 0.985,


  // ── Overall level, blended by playback state ─────────────────────
  // The whole effect is multiplied by this. The water is still when the
  // room is still.
  idleLevel: 0.30,     // song paused
  playingLevel: 1.00,  // song playing
  levelEase: 0.03,     // how fast it moves between the two


  // ── Disturbance strengths ────────────────────────────────────────
  dropMove: 0.022,   // cursor drifting across the screen
  dropClick: 0.16,   // a click
  dropTouch: 0.05,   // a finger dragging
  dropPeer: 0.12,    // another visitor's click, via presence


  // ── Music ────────────────────────────────────────────────────────
  // A steady pulse while a track plays, so the surface always moves with
  // playback even before a track has been analysed.
  pulseEvery: 620,        // ms between pulses
  pulseStrength: 0.055,   // base strength of each
  pulseFromAudio: 0.10,   // extra, scaled by the current bass level

  // Sharper hits on top, when real envelope data is available.
  // (npm run analyze -- ./audio/track.mp3 <youtube-id>)
  beatThreshold: 0.30,    // bass level that counts as a hit
  beatRise: 0.05,         // jump over the previous frame to count as an onset
  beatMinGap: 240,        // ms, so a dense passage cannot saturate the sim
  beatStrength: 0.11,     // scaled by how hard the hit was


  // ── Playlist change ──────────────────────────────────────────────
  // The shockwave that carries one scene into the next.
  transitionDrop: 0.85,      // size of the wave the tap throws
  transitionSpeed: 1.5,      // seconds for the ring to clear the screen
  transitionReach: 2.4,      // radius it travels to; > screen diagonal
};

export default RIPPLE;
