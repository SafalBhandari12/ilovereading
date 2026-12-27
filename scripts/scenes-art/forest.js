// Forest retreat: morning light through a misty wood, ferns close to the viewer.
import { blurred, clamp, copyOf, css, down, eachPixel, fbm, glow, layer, mix, mixColor, noise, pool, randomFrom, smooth, softly } from './paint.js';

const mist = [176, 196, 150];

function trunk(context, { x, wide, top, base, lean, color, light, sun, bark, seed, unit }) {
  const rows = Math.ceil((base - top) / 2);
  const center = (t) => x + lean * (1 - t) + (fbm(t * 1.7, seed, 2, 7) - 0.5) * wide * 0.7;
  const half = (t) => wide * 0.5 * (0.74 + 0.26 * t + 0.62 * smooth(0.88, 1, t) ** 2);
  const patch = layer(Math.ceil(wide * 4), Math.max(2, base - top));
  const left = x - wide * 2;
  patch.fillStyle = css(color);
  patch.beginPath();
  for (let row = 0; row <= rows; row += 1) patch.lineTo(center(row / rows) - half(row / rows) - left, row * 2);
  for (let row = rows; row >= 0; row -= 1) patch.lineTo(center(row / rows) + half(row / rows) - left, row * 2);
  patch.fill();
  const { width, height } = patch.canvas;
  const image = patch.getImageData(0, 0, width, height);
  const { data } = image;
  for (let py = 0; py < height; py += 1) {
    const t = py / height;
    const middle = center(t) - left;
    const reach = half(t);
    for (let px = Math.max(0, Math.floor(middle - reach - 1)); px < Math.min(width, middle + reach + 2); px += 1) {
      const across = clamp((px - middle) / reach, -1, 1);
      const round = Math.sqrt(1 - across * across);
      // Light comes from the side of the sun and wraps a little around the trunk.
      const facing = clamp(across * sun * 0.9 + round * 0.3);
      const turn = Math.asin(across) * wide * 0.5;
      const ridges = bark === 0 ? 0 : (fbm(turn / (5.5 * unit) + seed, (py + top) / (34 * unit), 4, 5) - 0.5) * 2
        + (noise(turn / (2.4 * unit) + seed, (py + top) / (13 * unit), 6) - 0.5) * 0.6;
      const lit = facing ** 1.35 * (0.75 + ridges * bark * 0.6);
      const shade = 0.72 + round * 0.3 + ridges * bark * 0.34;
      const moss = bark * smooth(0.5, 0.74, fbm(turn / (24 * unit) + seed * 2, py / (70 * unit), 4, 8) + smooth(0.45, 1, t) * 0.24 - across * sun * 0.12);
      const at = (py * width + px) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const surface = mix(color[channel], [70, 88, 34][channel], moss * 0.6);
        data[at + channel] = surface * shade + light[channel] * lit;
      }
    }
  }
  patch.putImageData(image, 0, 0);
  context.drawImage(patch.canvas, left, top);
}

/** A cloud of leaves. Dark ones first, then lit ones on the side of the sun. */
function foliage(context, x, y, wide, high, leaf, dark, bright, random, amount) {
  for (let index = 0; index < amount; index += 1) {
    const angle = random.next() * Math.PI * 2;
    const far = Math.sqrt(random.next());
    const dx = Math.cos(angle) * far;
    const dy = Math.sin(angle) * far;
    const light = clamp(0.32 - dy * 0.42 + random.around() * 0.42 + (index / amount) * 0.3);
    context.fillStyle = css(mixColor(dark, bright, light), random.between(0.6, 0.95));
    const size = leaf * random.between(0.6, 1.35);
    context.beginPath();
    context.ellipse(x + dx * wide, y + dy * high, size, size * random.between(0.35, 0.6), random.between(-0.9, 0.9), 0, Math.PI * 2);
    context.fill();
  }
}

/** One fern frond along a bent stem, made of leaflets that shorten towards the tip. */
function frond(context, x, y, length, angle, bend, dark, bright, random) {
  const steps = 34;
  let px = x;
  let py = y;
  let direction = angle;
  context.lineCap = 'round';
  for (let step = 0; step < steps; step += 1) {
    const t = step / steps;
    const nx = px + Math.cos(direction) * (length / steps);
    const ny = py + Math.sin(direction) * (length / steps);
    context.strokeStyle = css(mixColor(dark, bright, 0.35));
    context.lineWidth = Math.max(0.5, length * 0.011 * (1 - t));
    context.beginPath(); context.moveTo(px, py); context.lineTo(nx, ny); context.stroke();
    const size = length * 0.25 * Math.sin(Math.PI * Math.min(1, t * 0.86 + 0.17)) ** 0.85 * (1 - t * 0.35);
    for (const side of [-1, 1]) {
      const turn = direction + side * mix(1.25, 0.8, t);
      const tone = clamp(0.38 - Math.sin(turn) * 0.34 + random.around() * 0.16);
      context.fillStyle = css(mixColor(dark, bright, tone));
      context.beginPath();
      const tipX = nx + Math.cos(turn) * size;
      const tipY = ny + Math.sin(turn) * size + size * 0.1;
      const wide = length * 0.017;
      context.moveTo(nx - Math.cos(direction) * wide, ny - Math.sin(direction) * wide);
      context.quadraticCurveTo((nx + tipX) / 2 - Math.cos(direction) * wide, (ny + tipY) / 2 - Math.sin(direction) * wide, tipX, tipY);
      context.quadraticCurveTo((nx + tipX) / 2 + Math.cos(direction) * wide, (ny + tipY) / 2 + Math.sin(direction) * wide, nx + Math.cos(direction) * wide, ny + Math.sin(direction) * wide);
      context.fill();
    }
    px = nx; py = ny;
    direction += bend / steps * (0.4 + t * 1.2);
  }
}

function fern(context, x, y, size, dark, bright, random) {
  const count = 11;
  const order = Array.from({ length: count }, (_, index) => index).sort((a, b) => Math.abs(b - count / 2) - Math.abs(a - count / 2));
  for (const index of order) {
    const t = index / (count - 1) * 2 - 1;
    frond(context, x + t * size * 0.05, y, size * random.between(0.75, 1.1), -Math.PI / 2 + t * 1.05 + random.around() * 0.12, t * 1.5 + random.around() * 0.2, dark, bright, random);
  }
}

/** Beams that spread from the sun through gaps in the leaves, and fade towards the ground. */
function shafts(context, sun, unit) {
  const scale = 4;
  const { width, height } = context.canvas;
  const small = layer(width / scale, height / scale);
  small.fillStyle = '#000';
  small.fillRect(0, 0, width, height);
  const origin = { x: sun.x + 130 * unit, y: sun.y - 520 * unit };
  eachPixel(small, (x, y, rgb) => {
    const dx = x * scale - origin.x;
    const dy = y * scale - origin.y;
    const angle = Math.atan2(dx, dy);
    const far = Math.hypot(dx, dy) / unit;
    const beam = smooth(0.5, 0.78, fbm(angle * 13 + 3, 0.5, 3, 51)) + 0.45 * smooth(0.5, 0.8, noise(angle * 58, 1.5, 52));
    const spread = Math.exp(-(((angle + 0.36) / 0.46) ** 2));
    const fade = smooth(330, 640, far) * (1 - smooth(760, 1480, far));
    const drift = 0.75 + 0.5 * (fbm(x * scale / (170 * unit), y * scale / (120 * unit), 3, 53) - 0.5);
    const light = Math.min(1, beam * spread * fade * drift * 0.78);
    rgb[0] = light * 255; rgb[1] = light * 236; rgb[2] = light * 160;
  });
  softly(context, 'screen', 1, () => {
    context.imageSmoothingQuality = 'high';
    context.drawImage(blurred(small, 1.2).canvas, 0, 0, width, height);
  });
}

export function paint(width, height, isTall) {
  const unit = isTall ? height / 1500 : height / 1000;
  const ground = height * (isTall ? 0.72 : 0.7);
  const sun = { x: width * (isTall ? 0.66 : 0.7), y: height * (isTall ? 0.16 : 0.15) };
  const random = randomFrom(23);
  const context = layer(width, height);
  context.fillStyle = down(context, 0, ground, [[0, '#8fa873'], [0.45, '#c9d5a0'], [1, '#aebd88']]);
  context.fillRect(0, 0, width, height);
  pool(context, sun.x, sun.y, 700 * unit, 640 * unit, [255, 247, 208], [[0, 1], [0.22, 0.78], [0.55, 0.3], [1, 0]]);

  const depths = 6;
  for (let depth = 0; depth < depths; depth += 1) {
    const t = depth / (depths - 1);
    const fade = (1 - t) ** 1.15 * 0.84;
    const base = mix(ground - 34 * unit, ground + 128 * unit, t ** 1.6);
    const dark = mixColor([26, 38, 20], mist, fade);
    const bright = mixColor([128, 152, 48], [226, 230, 168], fade);
    const bark = mixColor([42, 35, 26], mist, fade);
    // Ground of this depth, then its trees.
    context.beginPath(); context.moveTo(0, height);
    for (let x = 0; x <= width + 4; x += 4) context.lineTo(x, base - (fbm(x / (230 * unit) + depth * 7, depth, 4, 9) - 0.5) * 60 * unit - 6 * unit);
    context.lineTo(width, height);
    context.fillStyle = down(context, base - 40 * unit, base + 120 * unit, [
      [0, css(mixColor([112, 128, 50], mist, fade * 0.94))], [1, css(mixColor([38, 52, 24], mist, fade * 0.8))],
    ]);
    context.fill();
    const wide = mix(9, 62, t ** 1.8) * unit;
    const gap = mix(33, 300, t ** 1.5) * unit;
    const feet = [];
    for (let x = random.between(-0.5, 0.3) * gap; x < width + gap; x += gap * random.between(0.55, 1.4)) {
      // The middle stays open: the page lies there, and the light needs a way in.
      const open = Math.abs(x / width - (isTall ? 0.6 : 0.6));
      if (t > 0.35 && open < 0.16 + t * 0.13) continue;
      if (t < 0.4) {
        for (let cluster = 0; cluster < 7; cluster += 1) {
          foliage(context, x + random.around() * 62 * unit, random.between(-0.04, 0.42) * ground, 52 * unit, 24 * unit, mix(3.2, 4.4, t) * unit,
            mixColor(dark, mist, 0.2), bright, random, 60);
        }
      }
      const foot = { x, y: base + random.between(0, 26) * unit, wide: wide * random.between(0.7, 1.25) };
      feet.push(foot);
      trunk(context, {
        x, wide: foot.wide, top: -20 * unit, base: foot.y, lean: random.around() * 50 * unit,
        color: bark, light: mixColor([176, 142, 74], [44, 42, 26], fade), sun: x < sun.x ? 1 : -1, bark: smooth(0.25, 0.8, t), seed: random.between(1, 90), unit,
      });
      if (t > 0.2 && t < 0.95) {
        for (let cluster = 0; cluster < 8; cluster += 1) {
          foliage(context, x + random.around() * mix(80, 190, t) * unit, random.between(-0.06, mix(0.36, 0.2, t)) * ground, mix(60, 120, t) * unit, mix(22, 40, t) * unit,
            mix(3.6, 6.4, t) * unit, dark, bright, random, 110);
        }
      }
    }
    // Undergrowth where the trunks meet the ground.
    for (const foot of feet) {
      foliage(context, foot.x, foot.y, foot.wide * 1.5, foot.wide * 0.36, mix(2.6, 5, t) * unit, dark, bright, random, 90);
      if (t > 0.5) for (const side of [-0.8, 0.1, 0.9]) fern(context, foot.x + side * foot.wide, foot.y + 14 * unit, mix(40, 92, t) * unit, dark, bright, random);
    }
    for (let index = 0; index < mix(60, 30, t); index += 1) {
      const x = random.next() * width;
      if (t > 0.5 && index % 2 === 0) fern(context, x, base + random.between(6, 60) * unit, mix(24, 72, t) * unit * random.between(0.8, 1.2), dark, bright, random);
      else foliage(context, x, base - random.between(-12, 8) * unit, mix(26, 54, t) * unit, mix(8, 17, t) * unit, mix(2.6, 5, t) * unit, dark, bright, random, 44);
    }
    // Mist between this depth and the next.
    if (depth < depths - 1) {
      softly(context, 'source-over', 1, () => {
        context.fillStyle = down(context, ground * 0.35, base + 40 * unit, [[0, css(mist, 0)], [0.8, css(mist, 0.16 * (1 - t))], [1, css(mist, 0.28 * (1 - t))]]);
        context.fillRect(0, 0, width, height);
      });
      pool(context, sun.x, sun.y, 560 * unit, 500 * unit, [255, 240, 186], [[0, 0.4 * (1 - t)], [0.5, 0.14 * (1 - t)], [1, 0]]);
    }
  }

  // Patches of sun on the forest floor.
  softly(context, 'soft-light', 0.5, () => {
    for (let index = 0; index < 40; index += 1) {
      const y = ground + random.next() ** 1.4 * (height - ground);
      const near = (y - ground) / (height - ground);
      pool(context, random.between(0.06, 0.98) * width, y, mix(24, 130, near) * unit, mix(4, 20, near) * unit, [255, 236, 150], [[0, 0.8], [0.5, 0.4], [1, 0]]);
    }
  });
  // Ferns fill the clearing in front.
  for (let index = 0; index < 26; index += 1) {
    const near = (index + 1) / 26;
    fern(context, random.next() * width, mix(ground + 80 * unit, height * 1.02, near), mix(70, 170, near) * unit, [18, 32, 14], [96, 124, 42], random);
  }
  shafts(context, sun, unit);

  // Close to the viewer and out of focus: leaves above, ferns below.
  const front = layer(width, height);
  const leafy = isTall
    ? [[0.0, 0.05, 170], [0.18, 0.01, 150], [0.42, -0.015, 120], [0.96, 0.03, 190]]
    : [[0.0, 0.1, 150], [0.07, 0.03, 170], [0.2, 0.0, 170], [0.33, -0.03, 150], [0.47, -0.045, 130], [0.9, -0.02, 150], [0.99, 0.06, 170]];
  for (const [x, y, size] of leafy) {
    for (let part = 0; part < 5; part += 1) {
      foliage(front, x * width + random.around() * size * unit, y * height + random.around() * size * 0.45 * unit, size * 0.62 * unit, size * 0.3 * unit, 11 * unit, [14, 24, 12], [104, 130, 40], random, 80);
    }
  }
  const above = blurred(front, 4.5 * unit);
  context.drawImage(above.canvas, 0, 0);
  const low = layer(width, height);
  const ferns = isTall
    ? [[0.05, 1.02, 330], [0.34, 1.05, 230], [0.7, 1.05, 250], [0.97, 1.02, 350]]
    : [[0.0, 1.03, 390], [0.13, 1.05, 300], [0.27, 1.07, 230], [0.42, 1.08, 180], [0.6, 1.08, 190], [0.76, 1.07, 240], [0.89, 1.05, 310], [1.01, 1.03, 400]];
  for (const [x, y, size] of ferns) fern(low, x * width, y * height, size * unit, [16, 28, 14], [104, 134, 46], random);
  const blur = blurred(low, 1.5 * unit);
  context.drawImage(blur.canvas, 0, 0);

  const haze = copyOf(context);
  softly(context, 'soft-light', 0.32, () => context.drawImage(blurred(haze, 18 * unit).canvas, 0, 0));
  softly(context, 'screen', 0.28, () => pool(context, sun.x, sun.y, 900 * unit, 900 * unit, [255, 226, 150], glow));
  pool(context, width / 2, height / 2, width * 0.82, height * 0.9, [10, 18, 8], [[0, 0], [0.55, 0], [1, 0.55]]);
  return context.canvas;
}
