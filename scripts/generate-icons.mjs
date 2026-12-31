#!/usr/bin/env node
// Generates OpenBattalion's deterministic PNG app icons and favicon.ico using Node built-ins only.
// Run: node scripts/generate-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const BG = [0x0f, 0x17, 0x2a, 0xff]; // #0f172a
const ACCENT = [0x38, 0xbd, 0xf8, 0xff]; // #38bdf8
const INK = [0xf8, 0xfa, 0xfc, 0xff]; // #f8fafc

// Shield contour in 512x512 coordinates (flat top, vertical sides, curved taper to bottom tip).
function sampleShieldPolygon(inset) {
  const left = 136 + inset;
  const right = 376 - inset;
  const top = 108 + inset;
  const midY = 256 - inset * 0.15;
  const tipY = 410 - inset * 1.2;
  const cx = 256;
  const pts = [
    [left, top],
    [right, top],
    [right, midY],
  ];
  const steps = 16;
  const ctrlOffset = (right - cx) * 0.96;
  const cy = midY + (tipY - midY) * 0.56;
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const x = (1 - t) * (1 - t) * right + 2 * (1 - t) * t * (cx + ctrlOffset) + t * t * cx;
    const y = (1 - t) * (1 - t) * midY + 2 * (1 - t) * t * cy + t * t * tipY;
    pts.push([x, y]);
  }
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    const x = (1 - t) * (1 - t) * cx + 2 * (1 - t) * t * (cx - ctrlOffset) + t * t * left;
    const y = (1 - t) * (1 - t) * tipY + 2 * (1 - t) * t * cy + t * t * midY;
    pts.push([x, y]);
  }
  pts.push([left, midY]);
  return pts;
}

const OUTER_SHIELD = sampleShieldPolygon(0);
const INNER_SHIELD = sampleShieldPolygon(26);
const FAVICON_INNER_SHIELD = sampleShieldPolygon(34);

const UPPER_CHEVRON = [
  [256, 166],
  [326, 232],
  [302, 256],
  [256, 212],
  [210, 256],
  [186, 232],
];

const LOWER_CHEVRON = [
  [256, 236],
  [312, 288],
  [290, 310],
  [256, 278],
  [222, 310],
  [200, 288],
];

const DIAMOND = [
  [256, 300],
  [282, 326],
  [256, 352],
  [230, 326],
];

function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const xi = poly[i][0];
    const yi = poly[i][1];
    const xj = poly[j][0];
    const yj = poly[j][1];
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function sampleColor(x, y, boldFavicon) {
  const inner = boldFavicon ? FAVICON_INNER_SHIELD : INNER_SHIELD;
  if (pointInPolygon(x, y, DIAMOND)) return INK;
  if (pointInPolygon(x, y, LOWER_CHEVRON)) return ACCENT;
  if (pointInPolygon(x, y, UPPER_CHEVRON)) return INK;
  if (pointInPolygon(x, y, inner)) return BG;
  if (pointInPolygon(x, y, OUTER_SHIELD)) return ACCENT;
  return BG;
}

function renderRgba(size, supersample, boldFavicon) {
  const data = Buffer.alloc(size * size * 4);
  const scale = 512 / size;
  const count = supersample * supersample;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < supersample; sy += 1) {
        const y = (py + (sy + 0.5) / supersample) * scale;
        for (let sx = 0; sx < supersample; sx += 1) {
          const x = (px + (sx + 0.5) / supersample) * scale;
          const color = sampleColor(x, y, boldFavicon);
          r += color[0];
          g += color[1];
          b += color[2];
          a += color[3];
        }
      }
      const offset = (py * size + px) * 4;
      data[offset] = Math.round(r / count);
      data[offset + 1] = Math.round(g / count);
      data[offset + 2] = Math.round(b / count);
      data[offset + 3] = Math.round(a / count);
    }
  }
  return data;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter type None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function wrapPngAsIco(pngBytes, size) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(1, 4); // count

  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0; // color palette count
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(pngBytes.length, 8);
  entry.writeUInt32LE(22, 12); // image data offset (6 + 16)

  return Buffer.concat([header, entry, pngBytes]);
}

function main() {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const publicDir = path.join(repoRoot, 'public');
  fs.mkdirSync(publicDir, { recursive: true });

  const icon192 = encodePng(192, 192, renderRgba(192, 3, false));
  const icon512 = encodePng(512, 512, renderRgba(512, 2, false));
  const apple180 = encodePng(180, 180, renderRgba(180, 3, false));
  const favicon32 = encodePng(32, 32, renderRgba(32, 4, true));
  const faviconIco = wrapPngAsIco(favicon32, 32);

  fs.writeFileSync(path.join(publicDir, 'icon-192.png'), icon192);
  fs.writeFileSync(path.join(publicDir, 'icon-512.png'), icon512);
  fs.writeFileSync(path.join(publicDir, 'apple-touch-icon.png'), apple180);
  fs.writeFileSync(path.join(publicDir, 'favicon.ico'), faviconIco);

  console.log(
    `Generated icons: icon-192.png (${icon192.length}B), icon-512.png (${icon512.length}B), apple-touch-icon.png (${apple180.length}B), favicon.ico (${faviconIco.length}B)`
  );
}

main();
