// Assembles frames/ (from record-demo.mjs) into docs/images/jtm-demo.gif.
// Optional: JTM_DEMO_WIDTH (default 960) — output width in pixels; frames are downscaled.

import { readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import gifenc from 'gifenc';
import { PNG } from 'pngjs';

const { GIFEncoder, quantize, applyPalette } = gifenc;

const here = dirname(fileURLToPath(import.meta.url));
const framesDir = join(here, 'frames');
const out = join(here, '..', '..', 'docs', 'images', 'jtm-demo.gif');
const targetWidth = Number(process.env.JTM_DEMO_WIDTH || 960);
// Frame timing: recorded delays × slowdown, never shorter than minDelay (ms). The last frame lingers longer.
const slowdown = Number(process.env.JTM_DEMO_SLOWDOWN || 1.6);
const minDelay = Number(process.env.JTM_DEMO_MIN_DELAY || 2500);
const lastFrameExtra = 1500;

const manifest = JSON.parse(readFileSync(join(framesDir, 'manifest.json'), 'utf8'));

/** Area-average downscale of RGBA data (good quality for UI text). */
function resize(src, sw, sh, dw, dh) {
  if (dw === sw && dh === sh) return src;
  const dst = new Uint8ClampedArray(dw * dh * 4);
  const sx = sw / dw;
  const sy = sh / dh;
  for (let y = 0; y < dh; y++) {
    const y0 = y * sy;
    const y1 = y0 + sy;
    for (let x = 0; x < dw; x++) {
      const x0 = x * sx;
      const x1 = x0 + sx;
      let r = 0, g = 0, b = 0, a = 0, wsum = 0;
      for (let yy = Math.floor(y0); yy < Math.ceil(y1); yy++) {
        const wy = Math.min(yy + 1, y1) - Math.max(yy, y0);
        for (let xx = Math.floor(x0); xx < Math.ceil(x1); xx++) {
          const w = (Math.min(xx + 1, x1) - Math.max(xx, x0)) * wy;
          const i = (yy * sw + xx) * 4;
          r += src[i] * w;
          g += src[i + 1] * w;
          b += src[i + 2] * w;
          a += src[i + 3] * w;
          wsum += w;
        }
      }
      const o = (y * dw + x) * 4;
      dst[o] = r / wsum;
      dst[o + 1] = g / wsum;
      dst[o + 2] = b / wsum;
      dst[o + 3] = a / wsum;
    }
  }
  return dst;
}

const gif = GIFEncoder();
let totalMs = 0;
for (const [i, { file, delay: recorded }] of manifest.entries()) {
  let delay = Math.max(minDelay, Math.round(recorded * slowdown));
  if (i === manifest.length - 1) delay += lastFrameExtra;
  totalMs += delay;
  const png = PNG.sync.read(readFileSync(join(framesDir, file)));
  const w = Math.min(targetWidth, png.width);
  const h = Math.round((png.height * w) / png.width);
  const rgba = resize(png.data, png.width, png.height, w, h);
  const palette = quantize(rgba, 256);
  const index = applyPalette(rgba, palette);
  gif.writeFrame(index, w, h, { palette, delay });
  process.stdout.write('.');
}
gif.finish();
writeFileSync(out, gif.bytes());
console.log(`\nWrote ${out} (${(gif.bytes().length / 1024 / 1024).toFixed(1)} MB, ${manifest.length} frames, ${(totalMs / 1000).toFixed(0)} s per loop)`);
