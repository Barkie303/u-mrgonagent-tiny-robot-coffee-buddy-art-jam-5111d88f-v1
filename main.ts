// Tiny Robot Coffee Buddy — a cozy procedural portrait, drawn pixel by pixel.
//
// No assets, no network, no dependencies: the robot, its coffee cup and the
// warm morning background are all painted into a pixel buffer with signed
// distance shapes, supersampled 2x for tidy edges, then encoded as PNG with
// Node's built-in zlib. The output is fully deterministic.
import * as fs from "node:fs";
import * as zlib from "node:zlib";

const W = 1024; // final image is square, 1024 x 1024
const S = 2; // supersample factor: paint at 2048, then average down
const BW = W * S;
const buf = new Uint8ClampedArray(BW * BW * 4);

// ---------------------------------------------------------------- palette
// A warm cream morning with teal robot, amber coffee and soft pink blush.
const C = {
  bgTop: [255, 239, 210],
  bgBottom: [246, 217, 160],
  glow: [255, 249, 232],
  shadow: [120, 70, 20],
  teal: [63, 167, 160],
  tealDark: [31, 110, 104],
  tealLight: [94, 196, 188],
  cream: [255, 246, 229],
  amber: [242, 169, 59],
  amberDark: [214, 132, 32],
  brown: [122, 74, 33],
  coffee: [107, 63, 29],
  latte: [244, 222, 190],
  ink: [43, 43, 51],
  white: [255, 255, 255],
  blush: [244, 167, 160],
  pink: [240, 120, 130],
} as const;

type RGB = readonly [number, number, number];

// ---------------------------------------------------------------- helpers
function blend(px: number, py: number, c: RGB, a: number): void {
  if (px < 0 || py < 0 || px >= BW || py >= BW || a <= 0) return;
  const i = (py * BW + px) * 4;
  const inv = 1 - a;
  buf[i] = Math.round(buf[i] * inv + c[0] * a);
  buf[i + 1] = Math.round(buf[i + 1] * inv + c[1] * a);
  buf[i + 2] = Math.round(buf[i + 2] * inv + c[2] * a);
  buf[i + 3] = 255;
}

// Fill every buffer pixel inside bbox whose signed distance is below
// `inflate` (0 = the shape itself; >0 = a slightly fatter copy, used for
// the dark outline drawn underneath each shape).
function fillSdf(
  x0: number, y0: number, x1: number, y1: number,
  sdf: (x: number, y: number) => number,
  c: RGB, alpha = 1, inflate = 0,
): void {
  const bx0 = Math.max(0, Math.floor(x0 * S));
  const by0 = Math.max(0, Math.floor(y0 * S));
  const bx1 = Math.min(BW, Math.ceil(x1 * S));
  const by1 = Math.min(BW, Math.ceil(y1 * S));
  for (let py = by0; py < by1; py++) {
    const y = (py + 0.5) / S;
    for (let px = bx0; px < bx1; px++) {
      const x = (px + 0.5) / S;
      if (sdf(x, y) < inflate) blend(px, py, c, alpha);
    }
  }
}

const sdCircle = (cx: number, cy: number, r: number) =>
  (x: number, y: number) => Math.hypot(x - cx, y - cy) - r;

const sdEllipse = (cx: number, cy: number, rx: number, ry: number) =>
  (x: number, y: number) => {
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry) - 1;
    return d * Math.min(rx, ry);
  };

function sdRoundRect(x: number, y: number, w: number, h: number, r: number) {
  const cx = x + w / 2, cy = y + h / 2;
  const hx = w / 2 - r, hy = h / 2 - r;
  return (px: number, py: number) => {
    const qx = Math.abs(px - cx) - hx;
    const qy = Math.abs(py - cy) - hy;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0);
    return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - r;
  };
}

function sdCapsule(ax: number, ay: number, bx: number, by: number, r: number) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  return (px: number, py: number) => {
    let t = ((px - ax) * dx + (py - ay) * dy) / len2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) - r;
  };
}

// Ring arc: centre, radius, thickness, angles in radians (y points down).
function sdArc(cx: number, cy: number, R: number, t: number, a0: number, a1: number) {
  return (x: number, y: number) => {
    const a = Math.atan2(y - cy, x - cx);
    const inArc = a >= a0 && a <= a1;
    const d = Math.abs(Math.hypot(x - cx, y - cy) - R) - t / 2;
    return inArc ? d : 1e9;
  };
}

function fillTriangle(ax: number, ay: number, bx: number, by: number,
  cx: number, cy: number, c: RGB, alpha = 1): void {
  const x0 = Math.min(ax, bx, cx), x1 = Math.max(ax, bx, cx);
  const y0 = Math.min(ay, by, cy), y1 = Math.max(ay, by, cy);
  const d = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const inside = (x: number, y: number) => {
    // Edge functions here use (p - vertex) x (next - vertex), the negative
    // of the usual edge cross product, so the signs flip versus d.
    const s1 = (x - ax) * (by - ay) - (y - ay) * (bx - ax);
    const s2 = (x - bx) * (cy - by) - (y - by) * (cx - bx);
    const s3 = (x - cx) * (ay - cy) - (y - cy) * (ax - cx);
    return (d > 0 && s1 <= 0 && s2 <= 0 && s3 <= 0) ||
      (d < 0 && s1 >= 0 && s2 >= 0 && s3 >= 0);
  };
  const bx0 = Math.max(0, Math.floor(x0 * S));
  const by0 = Math.max(0, Math.floor(y0 * S));
  const bx1 = Math.min(BW, Math.ceil(x1 * S));
  const by1 = Math.min(BW, Math.ceil(y1 * S));
  for (let py = by0; py < by1; py++) {
    const y = (py + 0.5) / S;
    for (let px = bx0; px < bx1; px++) {
      if (inside((px + 0.5) / S, y)) blend(px, py, c, alpha);
    }
  }
}

// A shape with a clean dark outline: fat outline copy first, fill on top.
function shape(x0: number, y0: number, x1: number, y1: number,
  sdf: (x: number, y: number) => number, fill: RGB,
  outline: RGB = C.tealDark, ow = 7, alpha = 1): void {
  fillSdf(x0 - ow, y0 - ow, x1 + ow, y1 + ow, sdf, outline, alpha, ow);
  fillSdf(x0, y0, x1, y1, sdf, fill, alpha, 0);
}

function disc(cx: number, cy: number, r: number, fill: RGB,
  outline: RGB | null = null, ow = 6, alpha = 1): void {
  if (outline) shape(cx - r, cy - r, cx + r, cy + r, sdCircle(cx, cy, r), fill, outline, ow, alpha);
  else fillSdf(cx - r, cy - r, cx + r, cy + r, sdCircle(cx, cy, r), fill, alpha, 0);
}

function heart(cx: number, cy: number, s: number, c: RGB, alpha = 1): void {
  disc(cx - s * 0.32, cy - s * 0.18, s * 0.36, c, null, 0, alpha);
  disc(cx + s * 0.32, cy - s * 0.18, s * 0.36, c, null, 0, alpha);
  fillTriangle(cx - s * 0.62, cy - s * 0.05, cx + s * 0.62, cy - s * 0.05,
    cx, cy + s * 0.72, c, alpha);
}

// ---------------------------------------------------------------- background
// A warm vertical gradient, brightest where the morning sun glows behind the little robot.
for (let py = 0; py < BW; py++) {
  const y = py / S;
  const t = y / W;
  const r = C.bgTop[0] + (C.bgBottom[0] - C.bgTop[0]) * t;
  const g = C.bgTop[1] + (C.bgBottom[1] - C.bgTop[1]) * t;
  const b = C.bgTop[2] + (C.bgBottom[2] - C.bgTop[2]) * t;
  for (let px = 0; px < BW; px++) {
    const x = px / S;
    const dd = Math.hypot(x - 512, y - 470);
    const gl = Math.max(0, 1 - dd / 560) * 0.55;
    const i = (py * BW + px) * 4;
    buf[i] = Math.round(r * (1 - gl) + C.glow[0] * gl);
    buf[i + 1] = Math.round(g * (1 - gl) + C.glow[1] * gl);
    buf[i + 2] = Math.round(b * (1 - gl) + C.glow[2] * gl);
    buf[i + 3] = 255;
  }
}

// Tiny sparkles floating in the morning light.
for (const [sx, sy, sr] of [[210, 210, 9], [830, 190, 7], [880, 330, 9],
  [150, 420, 7], [905, 520, 8], [120, 640, 8]] as const) {
  disc(sx, sy, sr, C.amber, null, 0, 0.55);
}

// Soft ground shadow so the little buddy stands on something.
fillSdf(200, 860, 824, 950, sdEllipse(512, 905, 310, 46), C.shadow, 0.16);

// ---------------------------------------------------------------- the robot
// Little feet peeking out under the body.
shape(392, 818, 486, 884, sdRoundRect(392, 818, 94, 66, 26), C.tealDark, C.tealDark, 6);
shape(538, 818, 632, 884, sdRoundRect(538, 818, 94, 66, 26), C.tealDark, C.tealDark, 6);

// Antenna with a sunny little ball on top.
fillSdf(500, 150, 524, 240, sdCapsule(512, 232, 512, 178, 9), C.tealDark, 1, 6);
disc(512, 158, 26, C.amber, C.amberDark, 6);

// Round ears on the sides of the head.
disc(332, 350, 30, C.amber, C.amberDark, 6);
disc(692, 350, 30, C.amber, C.amberDark, 6);

// Body: a chunky rounded teal capsule with a cream belly panel.
shape(330, 430, 694, 852, sdRoundRect(330, 430, 364, 422, 96), C.teal);
shape(392, 560, 632, 800, sdRoundRect(392, 560, 240, 240, 62), C.cream, C.tealDark, 5);
// Three little rivet dots on the belly, like buttons on a onesie.
disc(472, 640, 12, C.tealDark, null, 0, 1);
disc(512, 640, 12, C.tealDark, null, 0, 1);
disc(552, 640, 12, C.tealDark, null, 0, 1);

// Head: a big rounded square with a cream face panel.
shape(340, 228, 684, 472, sdRoundRect(340, 228, 344, 244, 108), C.teal);
shape(376, 264, 648, 442, sdRoundRect(376, 264, 272, 178, 66), C.cream, C.tealDark, 5);

// Big happy eyes with bright highlights.
for (const ex of [452, 572]) {
  disc(ex, 348, 42, C.ink, null, 0, 1);
  disc(ex - 14, 332, 15, C.white, null, 0, 1);
  disc(ex + 13, 362, 7, C.white, null, 0, 0.9);
}
// Raised cheerful eyebrows.
fillSdf(408, 268, 496, 306, sdCapsule(420, 292, 484, 278, 9), C.tealDark, 1, 5);
fillSdf(528, 268, 616, 306, sdCapsule(540, 278, 604, 292, 9), C.tealDark, 1, 5);
// Rosy blush cheeks.
fillSdf(380, 388, 444, 430, sdEllipse(412, 409, 32, 19), C.blush, 0.85);
fillSdf(580, 388, 644, 430, sdEllipse(612, 409, 32, 19), C.blush, 0.85);
// A small open smile.
fillSdf(462, 380, 562, 440, sdArc(512, 384, 34, 11, Math.PI * 0.15, Math.PI * 0.85), C.ink, 1, 0);

// ---------------------------------------------------------------- coffee cup
// Arms reaching in from the shoulders to cradle the cup.
fillSdf(330, 540, 480, 700, sdCapsule(368, 566, 452, 648, 26), C.tealDark, 1, 7);
fillSdf(330, 540, 480, 700, sdCapsule(368, 566, 452, 648, 26), C.teal, 1, 0);
fillSdf(544, 540, 694, 700, sdCapsule(656, 566, 572, 648, 26), C.tealDark, 1, 7);
fillSdf(544, 540, 694, 700, sdCapsule(656, 566, 572, 648, 26), C.teal, 1, 0);

// The cup itself: cream mug with a warm brown rim.
shape(444, 606, 580, 766, sdRoundRect(444, 606, 136, 160, 22), C.cream, C.brown, 7);
// Coffee surface with a little latte heart floating on top.
fillSdf(440, 600, 584, 640, sdEllipse(512, 618, 66, 17), C.coffee, 1, 0);
heart(512, 614, 15, C.latte, 0.95);
// Handle on the right side of the mug.
fillSdf(566, 640, 640, 730, sdArc(592, 686, 34, 17, -Math.PI * 0.42, Math.PI * 0.42), C.cream, 1, 0);
fillSdf(566, 640, 640, 730, sdArc(592, 686, 34, 17, -Math.PI * 0.42, Math.PI * 0.42), C.brown, 1, 0);
// A tiny heart badge on the front of the mug.
heart(512, 706, 26, C.pink, 0.95);

// Little hands wrapping around the sides of the cup.
disc(448, 692, 26, C.teal, C.tealDark, 6);
disc(576, 692, 26, C.teal, C.tealDark, 6);

// Two curls of steam rising off the coffee.
for (let i = 0; i < 14; i++) {
  const t = i / 13;
  const y = 596 - t * 96;
  const x = 486 + Math.sin(t * Math.PI * 2.2) * 13;
  disc(x, y, 11 - t * 3, C.white, null, 0, 0.5);
}
for (let i = 0; i < 14; i++) {
  const t = i / 13;
  const y = 596 - t * 96;
  const x = 540 + Math.sin(t * Math.PI * 2.2 + 1.6) * 13;
  disc(x, y, 11 - t * 3, C.white, null, 0, 0.5);
}

// Two small floating hearts, because the buddy loves its coffee.
heart(296, 300, 30, C.pink, 0.9);
heart(726, 286, 24, C.pink, 0.9);

// A couple of coffee beans resting by its feet.
fillSdf(268, 884, 332, 924, sdEllipse(300, 904, 30, 19), C.coffee, 1, 0);
fillSdf(692, 884, 756, 924, sdEllipse(724, 904, 30, 19), C.coffee, 1, 0);
fillSdf(292, 888, 308, 920, sdCapsule(300, 890, 300, 918, 4), C.latte, 1, 0);
fillSdf(716, 888, 732, 920, sdCapsule(724, 890, 724, 918, 4), C.latte, 1, 0);

// ---------------------------------------------------------------- downsample
// Average each 2x2 block of the supersampled buffer into the final pixels.
const out = Buffer.alloc(W * W * 4);
for (let y = 0; y < W; y++) {
  for (let x = 0; x < W; x++) {
    const oi = (y * W + x) * 4;
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < S; dy++) {
      for (let dx = 0; dx < S; dx++) {
        const i = (((y * S + dy) * BW) + (x * S + dx)) * 4;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
    }
    out[oi] = Math.round(r / (S * S));
    out[oi + 1] = Math.round(g / (S * S));
    out[oi + 2] = Math.round(b / (S * S));
    out[oi + 3] = 255;
  }
}

// ---------------------------------------------------------------- PNG encode
// Minimal PNG writer: IHDR + IDAT (zlib) + IEND, CRC32 by hand.
const CRC_TABLE = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c;
}
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(W, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // colour type RGBA
ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

const raw = Buffer.alloc(W * (W * 4 + 1));
for (let y = 0; y < W; y++) {
  raw[y * (W * 4 + 1)] = 0; // filter: none
  out.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
}
const idat = zlib.deflateSync(raw, { level: 9 });

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", idat),
  chunk("IEND", Buffer.alloc(0)),
]);

fs.mkdirSync("/output", { recursive: true });
fs.writeFileSync("/output/entry.png", png);
console.log(`wrote /output/entry.png (${png.length} bytes, ${W}x${W})`);
