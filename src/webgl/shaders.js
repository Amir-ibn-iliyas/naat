/*
  Shader sources for the Mehfil stage.

  The scene is one fullscreen plane sampling the background video, with
  light shafts, drifting dust and a water simulation composited over it.
  The image itself never moves; only the water displaces it.
*/

export const vertex = /* glsl */ `
  attribute vec2 uv;
  attribute vec2 position;

  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

export const fragment = /* glsl */ `
  precision highp float;

  uniform sampler2D tMap;      // background video, active clip
  uniform sampler2D tMapB;     // standby clip, used across the loop seam
  uniform float uMix;          // 0 = tMap, 1 = tMapB
  uniform float uHasVideo;     // 0 until the first frame is uploaded
  uniform float uRipple;       // overall level, 0..1
  uniform float uDisplace;     // see src/rippleConfig.js
  uniform float uCrest;
  uniform float uChroma;
  uniform vec2  uWipeOrigin;   // where the playlist change was tapped, uv
  uniform float uWipe;         // shockwave radius, 0 = idle
  uniform sampler2D tRipple;   // wave simulation, R = height
  uniform vec2  uResolution;
  uniform vec2  uMediaSize;    // intrinsic video size, for cover fitting
  uniform float uTime;

  uniform float uBass;         // 0..1 from the pre-baked envelope
  uniform float uMid;
  uniform float uHigh;

  uniform float uReveal;       // 0..1 intro wipe
  uniform float uZoom;         // intro camera push
  uniform float uFade;         // mode-change crossfade
  uniform float uGrain;
  uniform float uQuality;      // 1.0 full, 0.0 reduced — drives loop counts

  varying vec2 vUv;

  const float PI = 3.14159265;

  // -- helpers ------------------------------------------------------------

  float luma(vec3 c) {
    return dot(c, vec3(0.2126, 0.7152, 0.0722));
  }

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  /* The loop point of a background clip is a visible cut. Two copies of the
     same video run a fraction of a second apart and cross-dissolve through
     the seam, so the restart never reads as a jump. */
  /* Resolved once per fragment in main(), before anything samples the
     scene. The loop seam sets it flat across the frame; a playlist change
     sets it from the shockwave front instead. */
  float gMix;

  vec3 sceneAt(vec2 uv) {
    // Before the first frame lands there is nothing to sample. Returning
    // black let the additive passes below dominate and the grade whitewash
    // the frame, so return an unlit-room base instead.
    if (uHasVideo < 0.5) return vec3(0.045, 0.062, 0.058);

    vec3 a = texture2D(tMap, uv).rgb;
    if (gMix <= 0.001) return a;
    return mix(a, texture2D(tMapB, uv).rgb, gMix);
  }

  // Fit the video with cover semantics regardless of canvas aspect.
  vec2 coverUv(vec2 uv, vec2 res, vec2 media) {
    float rCanvas = res.x / res.y;
    float rMedia  = media.x / media.y;
    vec2 scale = rCanvas > rMedia
      ? vec2(1.0, rMedia / rCanvas)
      : vec2(rCanvas / rMedia, 1.0);
    return (uv - 0.5) * scale + 0.5;
  }

  // -- main ---------------------------------------------------------------

  void main() {
    vec2 uv = vUv;

    // Intro camera push, easing out as uZoom approaches 1.
    uv = (uv - 0.5) / mix(1.18, 1.0, uZoom) + 0.5;

    // Ripple height and its gradient. The gradient is the surface normal,
    // which is what actually refracts — sampling height alone would just
    // brighten pixels rather than displace them.
    // Height is stored 0.5-centred so an 8-bit fallback target can still
    // carry the wave's negative trough. Same encoding on both paths.
    float e = 1.0 / 256.0;
    float hC = texture2D(tRipple, uv).r * 2.0 - 1.0;
    float hX = texture2D(tRipple, uv + vec2(e, 0.0)).r * 2.0 - 1.0;
    float hY = texture2D(tRipple, uv + vec2(0.0, e)).r * 2.0 - 1.0;
    vec2 refract = vec2(hC - hX, hC - hY);

    /* ── Playlist change: the wave IS the transition ──────────────────
       The new scene is revealed inside an expanding ring, and the ring's
       edge is displaced by the live wave height so the front arrives as
       water rather than as a geometric circle. */
    gMix = uMix;
    if (uWipe > 0.0) {
      vec2 p = uv - uWipeOrigin;
      p.x *= uResolution.x / uResolution.y;      // a true circle, not an ellipse
      float d = length(p) + hC * 0.16;           // the wave ruffles the front
      gMix = smoothstep(uWipe, uWipe - 0.18, d);
    }

    // The background stays put. Pointer parallax used to shift the whole
    // scene as the cursor moved; the only thing that displaces the image
    // now is the water itself.
    vec2 sampleUv = coverUv(uv, uResolution, uMediaSize)
                  + refract * uDisplace * uRipple;

    // Chromatic split, scaled by refraction strength so it only shows where
    // the water is actually disturbed.
    float aberration = 0.0009 + length(refract) * uChroma * uRipple + uHigh * 0.0012;
    vec3 col;
    col.r = sceneAt(sampleUv + vec2(aberration, 0.0)).r;
    col.g = sceneAt(sampleUv).g;
    col.b = sceneAt(sampleUv - vec2(aberration, 0.0)).b;

    // -- volumetric light shafts -----------------------------------------
    // Angled god rays drifting through the arcade, breathing with mids.
    vec2 shaftUv = uv;
    shaftUv.x += shaftUv.y * 0.45;              // shear so shafts rake
    float shaft = 0.0;
    float steps = mix(3.0, 6.0, uQuality);
    for (float i = 0.0; i < 6.0; i += 1.0) {
      if (i >= steps) break;
      float o = i / steps;
      float band = sin((shaftUv.x * 7.0) + o * 2.4 + uTime * 0.05);
      shaft += smoothstep(0.72, 1.0, band) * (1.0 - o * 0.55);
    }
    shaft = clamp(shaft / steps, 0.0, 1.0);
    // Shafts fall from above and fade before the floor.
    shaft *= smoothstep(1.05, 0.15, uv.y) * smoothstep(-0.1, 0.4, uv.y);
    vec3 shaftColor = vec3(1.0, 0.86, 0.58);
    col += shaftColor * shaft * (0.13 + uMid * 0.14);

    // -- dust in the beams -------------------------------------------------
    // Motes are only lit where a shaft is, which is why they read as dust
    // rather than as the generic floating dots this replaces.
    float dust = 0.0;
    float layers = mix(1.0, 3.0, uQuality);
    for (float i = 0.0; i < 3.0; i += 1.0) {
      if (i >= layers) break;
      float sc = 60.0 + i * 55.0;
      vec2 dUv = uv * sc;
      dUv.y -= uTime * (0.08 + i * 0.05);
      dUv.x += sin(uTime * 0.1 + i * 2.0 + uv.y * 3.0) * 0.6;
      float n = noise(dUv);
      dust += smoothstep(0.965, 1.0, n) * (1.0 - i * 0.25);
    }
    // bounded: this term used to reach ~2.8 and blow the grade out to white
    col += shaftColor * clamp(dust, 0.0, 1.0) * shaft * 1.1 * (0.6 + uHigh * 0.8);

    // -- ripple highlight --------------------------------------------------
    // A thin specular crest on the wave, warm gold, kept subtle. The old
    // implementation drew this *instead* of refracting; here it is a
    // finishing pass on top of real displacement.
    float crest = smoothstep(0.05, 0.55, abs(hC));
    col += vec3(1.0, 0.82, 0.42) * crest * uCrest * uRipple;

    // -- bass bloom --------------------------------------------------------
    // Light gathers toward the dome on low end. Deliberately small: this
    // should read as breathing, not as a visualizer.
    float toCenter = 1.0 - distance(uv, vec2(0.5, 0.42)) * 1.4;
    col += vec3(0.85, 0.72, 0.42) * max(toCenter, 0.0) * uBass * 0.16;

    // -- grade -------------------------------------------------------------
    float vig = 1.0 - distance(uv, vec2(0.5)) * 0.85;
    col *= smoothstep(0.05, 0.75, vig);

    // Gentle S-curve for contrast, then a warm lift in the shadows.
    // Clamp first: this curve inverts above 1.5 and saturates near 1.0, so
    // any unbounded additive pass upstream would wreck the whole grade.
    col = clamp(col, 0.0, 1.0);
    col = col * col * (3.0 - 2.0 * col);
    col += vec3(0.035, 0.028, 0.018) * (1.0 - luma(col));

    // Film grain, animated. Low amplitude — visible grain is a tell.
    float g = hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5;
    col += g * uGrain;

    // -- intro reveal ------------------------------------------------------
    // A soft radial wipe out of black, offset so it opens from the dome.
    float wipe = smoothstep(0.0, 1.0, uReveal * 1.6 - distance(uv, vec2(0.5, 0.44)));
    col *= wipe;

    col *= uFade;

    gl_FragColor = vec4(col, 1.0);
  }
`;

/*
  Ripple simulation, run on the GPU as a ping-pong pass. Same wave equation
  the CPU version used, but at full resolution and off the main thread's
  critical path.
*/
export const rippleFragment = /* glsl */ `
  precision highp float;

  uniform sampler2D tPrev;     // frame n-1
  uniform sampler2D tCurr;     // frame n
  uniform vec2  uTexel;
  uniform vec2  uDrop;         // 0..1 uv, drop position
  uniform float uDropStrength;
  uniform float uDamping;

  varying vec2 vUv;

  void main() {
    // 0.5 is rest. See the note in the composite pass.
    float prev = texture2D(tPrev, vUv).r * 2.0 - 1.0;

    float l = texture2D(tCurr, vUv - vec2(uTexel.x, 0.0)).r * 2.0 - 1.0;
    float r = texture2D(tCurr, vUv + vec2(uTexel.x, 0.0)).r * 2.0 - 1.0;
    float u = texture2D(tCurr, vUv - vec2(0.0, uTexel.y)).r * 2.0 - 1.0;
    float d = texture2D(tCurr, vUv + vec2(0.0, uTexel.y)).r * 2.0 - 1.0;

    // h(n+1) = (neighbours / 2) - h(n-1), then damp.
    float next = ((l + r + u + d) * 0.5 - prev) * uDamping;

    if (uDropStrength > 0.0) {
      float dist = distance(vUv, uDrop);
      next += uDropStrength * smoothstep(0.045, 0.0, dist);
    }

    // Clamp so held input cannot run away.
    next = clamp(next, -1.0, 1.0);

    gl_FragColor = vec4(next * 0.5 + 0.5, 0.0, 0.0, 1.0);
  }
`;
