#!/usr/bin/env node
/*
  Offline audio analyser.

  A YouTube iframe is cross-origin, so its audio can never be tapped with
  Web Audio — no live FFT, no amplitude, ever. Instead we analyse the track
  once here and ship the result as data; the runtime looks it up against the
  playhead. The reactivity is real, just precomputed.

  Usage:
    node scripts/analyze.mjs <audio-file> <youtube-id>
    node scripts/analyze.mjs ./audio/ya-nabi.mp3 abc123XYZ

  Writes public/envelopes/<youtube-id>.json

  Requires ffmpeg on PATH.

  IMPORTANT: run this against a copy you have the rights to — a licensed
  file or the artist's own release. Do not rip audio from YouTube.
*/

import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import fftjs from 'fft-js';

const SAMPLE_RATE = 22050;
const FFT_SIZE = 1024;
const FPS = 30;

const BANDS = {
  // index ranges over the 512 usable bins at 22050Hz
  bass: [1, 8],     //   ~21 - 172 Hz
  mid: [8, 64],     //  ~172 - 1378 Hz
  high: [64, 220],  // ~1378 - 4737 Hz
};

function die(msg) {
  console.error(`\n  ${msg}\n`);
  process.exit(1);
}

function decode(file) {
  return new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', [
      '-v', 'error',
      '-i', file,
      '-ac', '1',
      '-ar', String(SAMPLE_RATE),
      '-f', 'f32le',
      'pipe:1',
    ]);

    const chunks = [];
    let stderr = '';

    ff.stdout.on('data', (c) => chunks.push(c));
    ff.stderr.on('data', (c) => { stderr += c; });
    ff.on('error', (e) => reject(
      e.code === 'ENOENT'
        ? new Error('ffmpeg not found on PATH — install it and retry')
        : e
    ));
    ff.on('close', (code) => {
      if (code !== 0) return reject(new Error(stderr.trim() || `ffmpeg exited ${code}`));
      const buf = Buffer.concat(chunks);
      resolve(new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4));
    });
  });
}

function analyse(samples) {
  const hop = Math.floor(SAMPLE_RATE / FPS);
  const frames = Math.max(1, Math.floor((samples.length - FFT_SIZE) / hop));

  // Hann window — without it, frame edges leak across the whole spectrum.
  const window = new Float32Array(FFT_SIZE);
  for (let i = 0; i < FFT_SIZE; i++) {
    window[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1)));
  }

  const out = { bass: [], mid: [], high: [] };
  const frame = new Array(FFT_SIZE);

  for (let f = 0; f < frames; f++) {
    const start = f * hop;
    for (let i = 0; i < FFT_SIZE; i++) {
      frame[i] = (samples[start + i] || 0) * window[i];
    }

    const phasors = fftjs.fft(frame);
    const mags = fftjs.util.fftMag(phasors);

    for (const [name, [lo, hi]] of Object.entries(BANDS)) {
      let sum = 0;
      for (let i = lo; i < hi; i++) sum += mags[i];
      out[name].push(sum / (hi - lo));
    }
  }

  return out;
}

/*
  Normalise per band against a high percentile rather than the peak — a
  single transient would otherwise flatten the entire track. Then apply an
  asymmetric smoother: fast attack so hits land, slow release so the visuals
  settle rather than flicker.
*/
function shape(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const ceiling = sorted[Math.floor(sorted.length * 0.98)] || 1;

  const smoothed = [];
  let level = 0;
  for (const v of values) {
    const norm = Math.min(1, v / ceiling);
    const coeff = norm > level ? 0.55 : 0.12;
    level += (norm - level) * coeff;
    smoothed.push(Math.round(level * 1000) / 1000);
  }
  return smoothed;
}

async function main() {
  const [file, id] = process.argv.slice(2);

  if (!file || !id) {
    die('Usage: node scripts/analyze.mjs <audio-file> <youtube-id>');
  }
  if (!existsSync(file)) {
    die(`No such file: ${file}`);
  }
  if (!/^[\w-]{11}$/.test(id)) {
    die(`"${id}" is not a YouTube video id (expected 11 characters)`);
  }

  process.stdout.write(`  decoding ${path.basename(file)} ... `);
  const samples = await decode(file);
  const seconds = samples.length / SAMPLE_RATE;
  console.log(`${seconds.toFixed(1)}s`);

  process.stdout.write('  analysing ... ');
  const raw = analyse(samples);
  console.log(`${raw.bass.length} frames @ ${FPS}fps`);

  const envelope = {
    id,
    fps: FPS,
    duration: Math.round(seconds * 100) / 100,
    bass: shape(raw.bass),
    mid: shape(raw.mid),
    high: shape(raw.high),
  };

  const dir = path.join('public', 'envelopes');
  await mkdir(dir, { recursive: true });
  const dest = path.join(dir, `${id}.json`);
  await writeFile(dest, JSON.stringify(envelope));

  const kb = (JSON.stringify(envelope).length / 1024).toFixed(1);
  console.log(`  wrote ${dest}  (${kb} KB)\n`);
}

main().catch((e) => die(e.message));
