import { Renderer, Program, Mesh, Triangle, Texture, RenderTarget, Vec2 } from 'ogl';
import { vertex, fragment, rippleFragment } from './shaders';
import { RIPPLE } from '../rippleConfig';

const RIPPLE_SCALE = 2;     // simulation runs at half the canvas resolution

/*
  The Mehfil stage.

  Owns a WebGL canvas, the video texture, a GPU ripple simulation and the
  composite pass. Nothing here touches React — the component wrapper drives
  it through the public methods below.
*/
export default class Stage {
  /*
    Takes a CONTAINER, not a canvas, and creates its own <canvas> inside it.

    A canvas can only ever have one WebGL context, and loseContext() is
    permanent — getContext() afterwards returns the same dead context. Under
    React StrictMode the mount/cleanup/mount cycle therefore left the second
    instance holding a lost context and rendering nothing at all. Owning the
    element means every instance starts clean.
  */
  constructor(container, { quality = 1 } = {}) {
    const canvas = document.createElement('canvas');
    canvas.className = 'stage-canvas';
    container.appendChild(canvas);

    this.container = container;
    this.canvas = canvas;
    this.raf = null;
    this.running = false;
    this.time = 0;
    this.lastFrame = 0;

    // Adaptive quality (Phase 06): sampled frame costs, downgraded on stress.
    this.quality = quality;
    this.frameCosts = [];
    this.qualityLocked = false;

    this.audio = { bass: 0, mid: 0, high: 0 };
    this.pendingDrops = [];
    this.onFrame = null;
    this.hasFrames = false;
    this._texEl = null;
    this._texSrc = null;
    this._texElB = null;
    this._texSrcB = null;

    this.renderer = new Renderer({
      canvas,
      alpha: false,
      antialias: false,
      dpr: Math.min(window.devicePixelRatio || 1, 2),
      powerPreference: 'high-performance',
    });

    const gl = this.renderer.gl;
    gl.clearColor(0, 0, 0, 1);

    this.floatSupport = this._detectFloat(gl);
    this._buildVideoTexture(gl);
    this._buildRipple(gl);
    this._buildComposite(gl);

    this.resize();

    // Report once, a second in: enough time for the video to have started.
    setTimeout(() => this.logStatus(), 1000);
  }

  logStatus() {
    const gl = this.renderer.gl;
    const a = this.videoA;
    console.info(
      '[mehfil] stage — '
      + `webgl${this.renderer.isWebgl2 ? '2' : '1'}, `
      + `float:${this.floatSupport ? 'yes' : 'no'}, `
      + `frames:${this.hasFrames ? 'yes' : 'NO'}, `
      + `video:${a ? `readyState=${a.readyState} ${a.videoWidth}x${a.videoHeight} paused=${a.paused}${a.error ? ` ERROR code=${a.error.code}` : ''}` : 'not set'}, `
      + `ctxLost:${gl.isContextLost()}`
    );
  }

  // -- setup --------------------------------------------------------------

  _detectFloat(gl) {
    let opts = null;

    if (this.renderer.isWebgl2) {
      // Sampling a float texture and *rendering into* one are separate
      // capabilities; this extension is the one that grants the second.
      if (gl.getExtension('EXT_color_buffer_float')) {
        opts = { type: gl.HALF_FLOAT, internalFormat: gl.RGBA16F, format: gl.RGBA };
      }
    } else {
      const half = gl.getExtension('OES_texture_half_float');
      const renderable = gl.getExtension('EXT_color_buffer_half_float');
      if (half && renderable) {
        gl.getExtension('OES_texture_half_float_linear');
        opts = { type: half.HALF_FLOAT_OES, internalFormat: gl.RGBA, format: gl.RGBA };
      }
    }

    if (!opts) return null;

    // Extensions can be present and the combination still be unsupported.
    // An incomplete framebuffer fails silently and renders nothing, so probe
    // it once here and fall back to 8-bit rather than shipping a dead effect.
    const probe = new RenderTarget(gl, { width: 4, height: 4, depth: false, ...opts });
    this.renderer.bindFramebuffer(probe);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    this.renderer.bindFramebuffer();

    probe.textures.forEach((t) => gl.deleteTexture(t.texture));
    gl.deleteFramebuffer(probe.buffer);

    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      console.warn('[mehfil] float render targets unsupported, ripple runs at 8-bit');
      return null;
    }
    return opts;
  }

  _buildVideoTexture(gl) {
    const make = () => new Texture(gl, {
      generateMipmaps: false,
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
    });

    // Two clips so the loop seam can be cross-dissolved rather than cut.
    this.videoTexture = make();
    this.videoTextureB = make();
    this.videoA = null;
    this.videoB = null;
    this.mediaSize = new Vec2(16, 16);
  }

  _rippleTarget(gl, w, h) {
    const opts = {
      width: w,
      height: h,
      depth: false,
      minFilter: gl.LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
    };
    // 8-bit differences get amplified into visible banding once we take the
    // gradient for refraction, so float is strongly preferred here.
    if (this.floatSupport) Object.assign(opts, this.floatSupport);
    return new RenderTarget(gl, opts);
  }

  _buildRipple(gl) {
    this.rippleProgram = new Program(gl, {
      vertex,
      fragment: rippleFragment,
      uniforms: {
        tPrev: { value: null },
        tCurr: { value: null },
        uTexel: { value: new Vec2(1 / 256, 1 / 256) },
        uDrop: { value: new Vec2(-1, -1) },
        uDropStrength: { value: 0 },
        uDamping: { value: RIPPLE.damping },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.rippleMesh = new Mesh(gl, {
      geometry: new Triangle(gl),
      program: this.rippleProgram,
    });

    this.rippleTargets = [];
  }

  _buildComposite(gl) {
    this.program = new Program(gl, {
      vertex,
      fragment,
      uniforms: {
        tMap: { value: this.videoTexture },
        tMapB: { value: this.videoTextureB },
        uMix: { value: 0 },
        uHasVideo: { value: 0 },
        uRipple: { value: RIPPLE.idleLevel },
        uDisplace: { value: RIPPLE.displacement },
        uCrest: { value: RIPPLE.crest },
        uChroma: { value: RIPPLE.chroma },
        uWipeOrigin: { value: new Vec2(0.85, 0.85) },
        uWipe: { value: 0 },
        tRipple: { value: null },
        uResolution: { value: new Vec2(1, 1) },
        uMediaSize: { value: this.mediaSize },
        uTime: { value: 0 },
        uBass: { value: 0 },
        uMid: { value: 0 },
        uHigh: { value: 0 },
        uReveal: { value: 1 },
        uZoom: { value: 1 },
        uFade: { value: 1 },
        uGrain: { value: 0.035 },
        uQuality: { value: this.quality },
      },
      depthTest: false,
      depthWrite: false,
    });

    this.mesh = new Mesh(gl, {
      geometry: new Triangle(gl),
      program: this.program,
    });
  }

  // -- public api ---------------------------------------------------------

  /* a = the clip currently on screen, b = the one waiting at the seam. */
  setVideos(a, b) {
    this.videoA = a;
    this.videoB = b;
  }

  setMix(value) {
    this.program.uniforms.uMix.value = value;
  }

  /* The playlist-change shockwave. Origin in uv (0..1, y down as on screen);
     radius 0 is idle, and needs to exceed the screen diagonal to finish. */
  setWipeOrigin(x, y) {
    this.program.uniforms.uWipeOrigin.value.set(x, y);
  }

  setWipe(radius) {
    this.program.uniforms.uWipe.value = radius;
  }

  /* x, y normalized 0..1 with y already flipped for GL. */
  drop(x, y, strength = 0.55) {
    this.pendingDrops.push({ x, y, strength });
    if (this.pendingDrops.length > 4) this.pendingDrops.shift();
  }

  setAudio(bass, mid, high) {
    this.audio.bass = bass;
    this.audio.mid = mid;
    this.audio.high = high;
  }

  setUniform(name, value) {
    const u = this.program.uniforms[name];
    if (u) u.value = value;
  }

  getUniform(name) {
    return this.program.uniforms[name]?.value;
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);

    const gl = this.renderer.gl;
    this.program.uniforms.uResolution.value.set(
      gl.drawingBufferWidth,
      gl.drawingBufferHeight
    );

    const rw = Math.max(2, Math.floor(gl.drawingBufferWidth / RIPPLE_SCALE));
    const rh = Math.max(2, Math.floor(gl.drawingBufferHeight / RIPPLE_SCALE));

    if (this.rippleTargets.length === 3) {
      // setSize reallocates the attached textures in place, which avoids
      // leaking a framebuffer per resize event.
      this.rippleTargets.forEach((t) => t.setSize(rw, rh));
    } else {
      this._disposeRippleTargets();
      this.rippleTargets = [
        this._rippleTarget(gl, rw, rh),
        this._rippleTarget(gl, rw, rh),
        this._rippleTarget(gl, rw, rh),
      ];
    }

    this.rippleProgram.uniforms.uTexel.value.set(1 / rw, 1 / rh);
    this._clearRipple();
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.lastFrame = performance.now();
    const loop = (now) => {
      if (!this.running) return;
      this._frame(now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
  }

  /* Targets initialise to zero, which decodes to -1.0 — a full negative
     displacement across the whole surface. Clear them to the rest value. */
  _clearRipple() {
    const gl = this.renderer.gl;
    gl.clearColor(0.5, 0, 0, 1);
    this.rippleTargets.forEach((t) => {
      this.renderer.bindFramebuffer(t);
      gl.clear(gl.COLOR_BUFFER_BIT);
    });
    this.renderer.bindFramebuffer();
    gl.clearColor(0, 0, 0, 1);
  }

  _disposeRippleTargets() {
    const gl = this.renderer.gl;
    this.rippleTargets.forEach((t) => {
      t.textures?.forEach((tex) => gl.deleteTexture(tex.texture));
      gl.deleteFramebuffer(t.buffer);
    });
    this.rippleTargets = [];
  }

  destroy() {
    this.stop();
    const gl = this.renderer.gl;
    this._disposeRippleTargets();

    // Free the drawing buffer — browsers cap live contexts per page. Safe
    // only because the canvas is discarded with it; losing the context on a
    // canvas we intend to reuse would permanently brick it.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
  }

  // -- frame --------------------------------------------------------------

  _frame(now) {
    if (this.renderer.gl.isContextLost()) {
      console.error('[mehfil] WebGL context lost — halting the stage');
      this.stop();
      return;
    }

    const started = performance.now();
    const dt = Math.min((now - this.lastFrame) / 1000, 0.05);
    this.lastFrame = now;
    this.time += dt;

    if (this.onFrame) this.onFrame(dt);

    this._updateVideoTexture();
    this._stepRipple();

    const u = this.program.uniforms;
    u.uTime.value = this.time;
    u.uBass.value += (this.audio.bass - u.uBass.value) * 0.25;
    u.uMid.value += (this.audio.mid - u.uMid.value) * 0.15;
    u.uHigh.value += (this.audio.high - u.uHigh.value) * 0.35;
    u.uQuality.value = this.quality;
    u.tRipple.value = this.rippleTargets[1].texture;

    this.renderer.render({ scene: this.mesh });

    this._sampleCost(performance.now() - started);
  }

  _updateVideoTexture() {
    const a = this.videoA;
    const b = this.videoB;

    if (a && a.readyState >= 2) {
      /* A paused clip holds one frame, so re-uploading it 60x a second is
         pure cost — but "paused" must not mean "never upload again". A mode
         change swaps the source while the song is stopped, and skipping that
         upload left the previous playlist's frame on screen forever. */
      const changed = a !== this._texEl || a.currentSrc !== this._texSrc;

      if (changed || !this.hasFrames || !a.paused) {
        // videoWidth is the intrinsic size; the .width property is the HTML
        // attribute and is 0 unless explicitly set.
        if (a.videoWidth && this.mediaSize.x !== a.videoWidth) {
          this.mediaSize.set(a.videoWidth, a.videoHeight);
        }
        this.videoTexture.image = a;
        this.videoTexture.needsUpdate = true;

        this._texEl = a;
        this._texSrc = a.currentSrc;

        if (!this.hasFrames) {
          this.hasFrames = true;
          this.program.uniforms.uHasVideo.value = 1;
        }
      }
    }

    // Only pay for the second upload while it is actually on screen —
    // during a loop seam, or behind a playlist shockwave.
    const bVisible = this.program.uniforms.uMix.value > 0.001
      || this.program.uniforms.uWipe.value > 0.0;
    if (b && b.readyState >= 2 && bVisible) {
      // Same rule as the active clip: a paused frame is uploaded once, not
      // on every frame of the ~1.5s transition.
      const changedB = b !== this._texElB || b.currentSrc !== this._texSrcB;
      if (changedB || !b.paused) {
        this.videoTextureB.image = b;
        this.videoTextureB.needsUpdate = true;
        this._texElB = b;
        this._texSrcB = b.currentSrc;
      }
    }
  }

  _stepRipple() {
    const [prev, curr, next] = this.rippleTargets;
    const p = this.rippleProgram.uniforms;

    p.tPrev.value = prev.texture;
    p.tCurr.value = curr.texture;

    const drop = this.pendingDrops.shift();
    if (drop) {
      p.uDrop.value.set(drop.x, drop.y);
      p.uDropStrength.value = drop.strength;
    } else {
      p.uDropStrength.value = 0;
    }

    this.renderer.render({ scene: this.rippleMesh, target: next });

    // Rotate: what we just wrote becomes current, current becomes previous.
    this.rippleTargets[0] = curr;
    this.rippleTargets[1] = next;
    this.rippleTargets[2] = prev;
  }

  /*
    Adaptive quality. If the GPU cannot hold the full shader, drop the
    expensive loops rather than the frame rate — a smooth simplified scene
    reads far better than a stuttering rich one.
  */
  _sampleCost(ms) {
    if (this.qualityLocked) return;
    this.frameCosts.push(ms);
    if (this.frameCosts.length < 90) return;

    const sorted = [...this.frameCosts].sort((a, b) => a - b);
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    this.frameCosts = [];

    if (p90 > 12 && this.quality > 0) {
      this.quality = 0;
      this.program.uniforms.uGrain.value = 0.02;
      this.qualityLocked = true;
    } else if (p90 < 6) {
      // Comfortably fast — stop measuring and keep full quality.
      this.qualityLocked = true;
    }
  }
}
