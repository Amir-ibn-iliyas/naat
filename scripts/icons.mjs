import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';

const SRC = 'public/favicon.svg';
const OUT = 'public/icons';
const GROUND = '#efece5';

const svg = await fs.readFile(SRC, 'utf8');

/* The favicon has rounded corners of its own, which is right for a browser
   tab. An installed icon is masked by the OS instead, so those corners get
   rounded twice and the artwork sits too close to the crop. These variants
   are full-bleed with the cube inset instead. */
const inner = svg
  .replace(/^[\s\S]*?<rect[^>]*rx="7"[^>]*\/>/, '')
  .replace('</svg>', '')
  .replace(/<title>[\s\S]*?<\/title>/, '');

function variant(scale) {
  const offset = (32 - 32 * scale) / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
  <rect width="32" height="32" fill="${GROUND}"/>
  <g transform="translate(${offset} ${offset}) scale(${scale})">${inner}</g>
</svg>`;
}

await fs.mkdir(OUT, { recursive: true });

const jobs = [
  // Plain icons keep the rounded tile — used where nothing masks them.
  ['icon-192.png', svg, 192],
  ['icon-512.png', svg, 512],
  // Maskable: content inside the central 80% safe zone or Android crops it.
  ['icon-maskable-512.png', variant(0.68), 512],
  // iOS applies its own mask and ignores the manifest entirely.
  ['apple-touch-icon.png', variant(0.8), 180],
];

for (const [name, source, size] of jobs) {
  await sharp(Buffer.from(source), { density: 384 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(path.join(OUT, name));

  const { size: bytes } = await fs.stat(path.join(OUT, name));
  console.log(`  ${String(size).padStart(3)}px  ${name.padEnd(26)} ${(bytes / 1024).toFixed(1)} KB`);
}
