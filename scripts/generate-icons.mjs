import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const OUT_DIR = path.resolve('client/public/icons');
fs.mkdirSync(OUT_DIR, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const rowLen = width * 4 + 1;
  const raw = Buffer.alloc(rowLen * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * rowLen] = 0; // no filter
    rgba.copy(raw, y * rowLen + 1, y * width * 4, (y + 1) * width * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function pointInPolygon(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (lenSq || 1)));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function inRoundedRect(x, y, size, r) {
  const cx = Math.max(r, Math.min(size - r, x));
  const cy = Math.max(r, Math.min(size - r, y));
  return Math.hypot(x - cx, y - cy) <= r;
}

// Exact paths from client/public/favicon.svg (64x64 viewBox)
const K_BAR = [
  [18, 14],
  [27, 14],
  [27, 50],
  [18, 50],
];
const K_ARM = [
  [46, 14],
  [30, 33],
  [47, 50],
  [35, 50],
  [23, 34],
  [35, 14],
];

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function sampleIcon(u, v, maskable) {
  // u, v in [0, 64]
  if (!maskable && !inRoundedRect(u, v, 64, 16)) {
    return [0, 0, 0, 0];
  }

  // Diagonal gradient #8F2436 -> #1E2752 matching favicon.svg
  const t = Math.max(0, Math.min(1, (u + v) / 128));
  let r = lerp(0x8f, 0x1e, t);
  let g = lerp(0x24, 0x27, t);
  let b = lerp(0x36, 0x52, t);

  // Subtle top sheen for broadcast polish
  const gloss = Math.max(0, 1 - Math.hypot(u - 16, v - 10) / 48);
  r = Math.min(255, r + gloss * 28);
  g = Math.min(255, g + gloss * 14);
  b = Math.min(255, b + gloss * 18);

  // Scale emblem into safe center zone for maskable icons (72%)
  const scale = maskable ? 0.72 : 1.0;
  const su = (u - 32) / scale + 32;
  const sv = (v - 32) / scale + 32;

  if (pointInPolygon(su, sv, K_BAR)) {
    r = 255;
    g = 255;
    b = 255;
  }
  if (pointInPolygon(su, sv, K_ARM)) {
    r = 0xff;
    g = 0xd1;
    b = 0x66;
  }
  if (distToSegment(su, sv, 15, 53, 49, 53) <= 1.55) {
    r = 0xf2;
    g = 0x6b;
    b = 0x2b;
  }

  return [r, g, b, 255];
}

function renderIcon(filename, size, maskable) {
  const samples = 4; // 4x4 supersampling for crisp anti-aliased edges
  const rgba = Buffer.alloc(size * size * 4);
  const invTotal = 1 / (samples * samples);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let ra = 0;
      let ga = 0;
      let ba = 0;
      let aa = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const u = ((x + (sx + 0.5) / samples) / size) * 64;
          const v = ((y + (sy + 0.5) / samples) / size) * 64;
          const [r, g, b, a] = sampleIcon(u, v, maskable);
          const alphaNorm = a / 255;
          ra += r * alphaNorm;
          ga += g * alphaNorm;
          ba += b * alphaNorm;
          aa += a;
        }
      }
      const idx = (y * size + x) * 4;
      const outA = aa * invTotal;
      if (outA > 0) {
        const norm = aa / 255;
        rgba[idx] = Math.round(ra / norm);
        rgba[idx + 1] = Math.round(ga / norm);
        rgba[idx + 2] = Math.round(ba / norm);
        rgba[idx + 3] = Math.round(outA);
      }
    }
  }

  const outPath = path.join(OUT_DIR, filename);
  fs.writeFileSync(outPath, encodePng(size, size, rgba));
  console.log(`Generated ${outPath} (${size}x${size}, ${fs.statSync(outPath).size} bytes)`);
}

renderIcon('icon-192.png', 192, false);
renderIcon('icon-512.png', 512, false);
renderIcon('icon-512-maskable.png', 512, true);
