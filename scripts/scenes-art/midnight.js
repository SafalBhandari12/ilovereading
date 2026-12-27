// Midnight focus: a still lake under stars, with the moon to one side and one lit window on the far shore.
import { bloom, blurred, clamp, css, down, eachPixel, fbm, glow, layer, mix, noise, pool, randomFrom, smooth, softly } from './paint.js';

function sky(context, shore, moon, unit) {
  const { width } = context.canvas;
  context.fillStyle = down(context, 0, shore, [[0, '#060a18'], [0.35, '#0b142b'], [0.7, '#152543'], [1, '#253a5a']]);
  context.fillRect(0, 0, width, shore + 2);
  // A faint band of stars, too dim to read as cloud.
  eachPixel(context, (x, y, rgb) => {
    if (y > shore) return;
    const along = x / unit * 0.55 + y / unit * 0.83;
    const across = (x / unit * 0.83 - y / unit * 0.55 - width / unit * 0.27) / 230;
    const band = Math.exp(-across * across * 1.7);
    const cloud = fbm(along / 190, across * 1.6 + 4, 6, 3);
    const dust = smooth(0.42, 0.66, fbm(along / 120 + 30, across * 3.2, 5, 9)) * Math.exp(-across * across * 7);
    const light = band * smooth(0.3, 0.8, cloud) * (1 - dust * 0.75) * (1 - smooth(0.35, 0.95, y / shore));
    rgb[0] += light * 44; rgb[1] += light * 50; rgb[2] += light * 74;
  });
  const random = randomFrom(12);
  const area = width * shore / (unit * unit) / 1e6;
  for (let index = 0; index < 3200 * area; index += 1) {
    const x = random.next() * width;
    const y = random.next() ** 1.25 * shore;
    const bright = random.next() ** 11;
    const radius = mix(0.42, 1.7, bright) * unit;
    const near = smooth(70, 330, Math.hypot(x - moon.x, y - moon.y) / unit);
    const alpha = mix(random.between(0.1, 0.5), 1, bright) * (1 - smooth(0.62, 1, y / shore) * 0.85) * near;
    const color = random.pick([[205, 220, 255], [255, 244, 226], [226, 232, 255]]);
    context.fillStyle = css(color, alpha);
    context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fill();
    if (bright > 0.6) pool(context, x, y, radius * 7, radius * 7, color, [[0, alpha * 0.35], [0.3, alpha * 0.1], [1, 0]]);
  }
}

function paintMoon(context, { x, y, radius }, unit) {
  softly(context, 'screen', 1, () => {
    pool(context, x, y, 520 * unit, 520 * unit, [104, 142, 196], glow.map(([at, alpha]) => [at, alpha * 0.5]));
    pool(context, x, y, radius * 3.2, radius * 3.2, [196, 214, 240], glow.map(([at, alpha]) => [at, alpha * 0.55]));
  });
  const face = layer(context.canvas.width, context.canvas.height);
  face.fillStyle = '#e6e3d8';
  face.beginPath(); face.arc(x, y, radius, 0, Math.PI * 2); face.fill();
  face.globalCompositeOperation = 'source-atop';
  const size = Math.ceil(radius) * 2 + 4;
  const patch = layer(size, size);
  patch.fillStyle = '#e6e3d8';
  patch.fillRect(0, 0, size, size);
  eachPixel(patch, (px, py, rgb) => {
    const dx = (px - size / 2) / radius;
    const dy = (py - size / 2) / radius;
    const sea = smooth(0.46, 0.68, fbm(dx * 1.7 + 5.2, dy * 1.7 + 2.4, 5, 61));
    const limb = 1 - 0.24 * smooth(0.5, 1, Math.hypot(dx, dy)) - 0.1 * smooth(-0.2, 1, dx * 0.7 + dy * 0.7);
    const light = (1 - sea * 0.15) * limb;
    rgb[0] *= light; rgb[1] *= light; rgb[2] *= mix(1, light, 0.94);
  });
  face.drawImage(patch.canvas, x - size / 2, y - size / 2);
  context.drawImage(face.canvas, 0, 0);
}

function ridge(context, base, high, seed, stops, detail, sharp, unit, moon) {
  const { width } = context.canvas;
  // Folding the noise gives peaks instead of rolling hills.
  const at = (x) => base - high * (0.34 + 0.4 * fbm(x / (420 * unit) + seed, seed * 1.7, 3, seed)
    + 0.62 * sharp * (1 - Math.abs(fbm(x / (330 * unit) + seed * 3, 2, detail, seed + 1) * 2 - 1) * 2.2));
  context.beginPath();
  context.moveTo(0, base + 4);
  for (let x = 0; x <= width + 2; x += 1) context.lineTo(x, at(x));
  context.lineTo(width, base + 4);
  context.fillStyle = down(context, base - high, base, stops);
  context.fill();
  // Moonlight along the crest.
  context.lineWidth = 1.1 * unit;
  for (let x = 0; x < width; x += 3) {
    const slope = at(x + 3) - at(x);
    const facing = clamp((moon.x > x ? slope : -slope) / 3 + 0.35);
    const alpha = facing * 0.34 * Math.exp(-(((x - moon.x) / (720 * unit)) ** 2));
    if (alpha < 0.01) continue;
    context.strokeStyle = css([170, 194, 226], alpha);
    context.beginPath(); context.moveTo(x, at(x) + 0.6); context.lineTo(x + 3, at(x + 3) + 0.6); context.stroke();
  }
}

/** A spruce as a silhouette: whorls of drooping branches that shorten towards the top. */
function spruce(context, x, base, high, color, random) {
  context.fillStyle = color;
  context.beginPath();
  context.moveTo(x - high * 0.012, base); context.lineTo(x, base - high); context.lineTo(x + high * 0.012, base); context.fill();
  const rows = Math.max(9, Math.round(high / 9));
  for (let row = 0; row < rows; row += 1) {
    const part = (row + 0.6) / rows;
    const y = base - high * (1 - part * 0.93);
    const reach = high * 0.2 * part ** 0.82 * random.between(0.72, 1.12);
    const thick = (high / rows) * random.between(1.1, 1.7);
    for (const side of [-1, 1]) {
      const wide = reach * random.between(0.78, 1.1);
      const droop = high * 0.03 * random.between(0.5, 1.5) + wide * 0.24;
      context.beginPath();
      context.moveTo(x, y - thick * 0.55);
      context.quadraticCurveTo(x + side * wide * 0.5, y + droop * 0.2, x + side * wide, y + droop);
      const teeth = 4;
      for (let tooth = teeth; tooth >= 0; tooth -= 1) {
        const t = tooth / teeth;
        context.lineTo(x + side * wide * (t * 0.92), y + droop * t + thick * random.between(0.35, 1.05));
        context.lineTo(x + side * wide * Math.max(0, t - 0.12), y + droop * t * 0.9 + thick * 0.15);
      }
      context.fill();
    }
  }
}

export function paint(width, height, isTall) {
  const unit = isTall ? height / 1500 : height / 1000;
  const shore = height * (isTall ? 0.68 : 0.66);
  const moon = { x: width * (isTall ? 0.79 : 0.885), y: height * (isTall ? 0.115 : 0.2), radius: 36 * unit };
  const context = layer(width, height);
  sky(context, shore, moon, unit);
  paintMoon(context, moon, unit);
  ridge(context, shore, 250 * unit, 3, [[0, '#22365a'], [0.6, '#2b4266'], [1, '#3b5475']], 7, 1, unit, moon);
  ridge(context, shore, 165 * unit, 7, [[0, '#17294a'], [0.6, '#1d3152'], [1, '#2c4464']], 6, 0.35, unit, moon);
  const random = randomFrom(31);
  const far = (x) => shore - (10 + 34 * fbm(x / (260 * unit), 9, 4, 15)) * unit;
  context.fillStyle = '#101d35';
  context.beginPath(); context.moveTo(0, shore + 3);
  for (let x = 0; x <= width; x += 2) context.lineTo(x, far(x));
  context.lineTo(width, shore + 3); context.fill();
  for (let x = -10 * unit; x < width; x += random.between(3.5, 11) * unit) {
    spruce(context, x, far(x) + 7 * unit, random.between(22, 62) * unit * mix(0.6, 1.2, noise(x / (130 * unit), 3, 4)), '#0e1a31', random);
  }
  // The one lit window.
  const cabin = { x: width * (isTall ? 0.27 : 0.17), y: shore - 13 * unit };
  context.fillStyle = '#0a1326';
  context.beginPath();
  context.moveTo(cabin.x - 21 * unit, shore + 1); context.lineTo(cabin.x - 21 * unit, cabin.y - 5 * unit);
  context.lineTo(cabin.x, cabin.y - 20 * unit); context.lineTo(cabin.x + 21 * unit, cabin.y - 5 * unit); context.lineTo(cabin.x + 21 * unit, shore + 1);
  context.fill();
  for (const [offset, bright] of [[-9, 0.75], [6, 1]]) {
    context.fillStyle = css([255, 190, 108], bright);
    context.fillRect(cabin.x + offset * unit, cabin.y - 2 * unit, 6 * unit, 7 * unit);
  }
  softly(context, 'screen', 0.85, () => pool(context, cabin.x, cabin.y, 92 * unit, 74 * unit, [255, 158, 80], glow));

  // Mist above the water, then the water itself: the view upside down, blurred more towards the viewer.
  softly(context, 'screen', 1, () => {
    for (let index = 0; index < 16; index += 1) {
      pool(context, random.between(0, width), shore - random.between(-4, 26) * unit, random.between(190, 460) * unit, random.between(9, 24) * unit,
        [92, 122, 164], [[0, 0.3], [0.5, 0.13], [1, 0]]);
    }
  });
  const above = context.getImageData(0, 0, width, Math.ceil(shore)).data;
  const water = layer(width, height);
  water.fillStyle = '#000';
  water.fillRect(0, 0, width, height);
  eachPixel(water, (x, y, rgb) => {
    if (y < shore - 8 * unit) return;
    const near = Math.max(0, y - shore) / (height - shore);
    const scale = 1 / (0.055 + near);
    const ripple = fbm(x / unit * 0.0052 * scale, near * 26 * scale ** 0.55, 4, 44) - 0.5;
    const fine = noise(x / unit * 0.02 * scale, near * 190 * scale ** 0.4, 45) - 0.5;
    const sway = (ripple * 88 + fine * 20) * unit * (0.1 + near);
    const sy = clamp(Math.round(shore - 3 - Math.max(0, y - shore) * 1.42 + sway), 0, Math.floor(shore) - 1);
    const sx = clamp(Math.round(x + sway * 0.16), 0, width - 1);
    const at = (sy * width + sx) * 4;
    const keep = mix(0.76, 0.5, near);
    // The path of moonlight.
    const away = (x - moon.x) / ((26 + near * 150) * unit);
    const path = Math.exp(-away * away) * smooth(0.02, 0.34, ripple * 0.75 + fine * 0.62 + 0.05) * mix(1, 0.42, near);
    rgb[0] = above[at] * keep + 4 + path * 168; rgb[1] = above[at + 1] * keep + 8 + path * 184; rgb[2] = above[at + 2] * keep + 16 + path * 205;
  });
  const calm = blurred(water, 1.1 * unit);
  context.drawImage(calm.canvas, 0, shore, width, height - shore, 0, shore, width, height - shore);
  softly(context, 'screen', 0.5, () => pool(context, width / 2, shore, width * 0.8, 17 * unit, [96, 126, 168], [[0, 0.7], [0.6, 0.35], [1, 0]]));

  // Dark spruces and reeds close to the viewer frame the page.
  const trees = isTall
    ? [[-0.02, 0.62, 1.05], [0.1, 0.4, 1.02], [0.97, 0.5, 1.05], [0.88, 0.27, 1.03]]
    : [[-0.012, 0.86, 1.04], [0.052, 0.6, 1.03], [0.112, 0.36, 1.03], [1.008, 0.68, 1.04], [0.95, 0.42, 1.03]];
  for (const [x, high, base] of trees) spruce(context, x * width, base * height, high * height, '#050a16', random);
  context.lineCap = 'round';
  for (let index = 0; index < 240; index += 1) {
    const t = random.next();
    const x = (random.next() < 0.5 ? t ** 2.2 * 0.3 : 1 - t ** 2.2 * 0.3) * width;
    const high = random.between(20, 105) * unit * (1 - t * 0.5);
    const lean = random.around() * 30 * unit;
    context.strokeStyle = '#050a16';
    context.lineWidth = random.between(1, 2.6) * unit;
    context.beginPath(); context.moveTo(x, height + 4);
    context.quadraticCurveTo(x + lean * 0.2, height - high * 0.6, x + lean, height - high); context.stroke();
  }
  bloom(context, 150, 14 * unit, 0.4);
  pool(context, width / 2, height / 2, width * 0.82, height * 0.9, [3, 5, 12], [[0, 0], [0.6, 0], [1, 0.5]]);
  return context.canvas;
}
