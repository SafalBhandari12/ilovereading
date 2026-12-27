// Rainy evening: a wet window above a blurred town, a mug and a candle on the sill.
import { bloom, blurred, clamp, copyOf, css, down, eachPixel, fbm, glow, layer, mix, noise, pool, randomFrom, smooth, softly } from './paint.js';

const lamps = [[255, 158, 66], [255, 178, 84], [255, 128, 58], [255, 204, 132], [236, 92, 70], [120, 176, 214]];

function town(width, height, horizon) {
  const random = randomFrom(41);
  const unit = height / 1000;
  const context = layer(width, height);
  context.fillStyle = down(context, 0, height, [
    [0, '#1c2740'], [0.3, '#33425f'], [0.52, '#5c6780'], [0.64, '#8a7f8b'], [0.7, '#96837f'], [0.78, '#4b4c60'], [1, '#1f2536'],
  ]);
  context.fillRect(0, 0, width, height);
  for (let index = 0; index < 26; index += 1) {
    pool(context, random.between(0, width), random.between(0, horizon * 0.8), random.between(200, 520) * unit, random.between(40, 120) * unit,
      random.pick([[22, 30, 50], [120, 130, 155]]), [[0, 0.2], [0.5, 0.1], [1, 0]]);
  }
  // Three rows of roofs, lighter with distance.
  for (const [depth, color] of [[0, [92, 94, 116]], [1, [60, 66, 90]], [2, [34, 40, 60]]]) {
    let x = -40 * unit;
    while (x < width) {
      const wide = random.between(60, 170) * unit;
      const top = horizon - random.between(150, 40) * unit * (1 - depth * 0.12) + depth * 45 * unit;
      context.fillStyle = css(color);
      context.fillRect(x, top, wide, height - top);
      if (random.next() < 0.5) {
        context.beginPath();
        context.moveTo(x, top);
        context.lineTo(x + wide / 2, top - random.between(20, 50) * unit);
        context.lineTo(x + wide, top);
        context.fill();
      }
      for (let window = 0; window < 7 + depth * 3; window += 1) {
        context.fillStyle = css(random.pick(lamps), random.between(0.35, 0.95));
        context.fillRect(x + random.between(0.08, 0.86) * wide, top + random.between(14, 190) * unit, 7 * unit, 10 * unit);
      }
      x += wide * random.between(0.85, 1.05);
    }
  }
  return context;
}

/** Lights out of focus: discs with a slightly brighter rim. */
function bokeh(context, horizon, random, amount) {
  const { width, height } = context.canvas;
  const unit = height / 1000;
  softly(context, 'screen', 1, () => {
    for (let index = 0; index < amount; index += 1) {
      const x = random.between(-0.02, 1.02) * width;
      const y = horizon + (random.around() * 150 + 55) * unit;
      const radius = random.between(13, 40) * unit * mix(0.7, 1.25, clamp((y - horizon) / (200 * unit) + 0.4));
      const color = random.pick(lamps);
      const alpha = random.between(0.12, 0.6);
      const disc = context.createRadialGradient(x, y, 0, x, y, radius);
      disc.addColorStop(0, css(color, alpha * 0.72));
      disc.addColorStop(0.82, css(color, alpha * 0.85));
      disc.addColorStop(0.93, css(color, alpha));
      disc.addColorStop(1, css(color, 0));
      context.fillStyle = disc;
      context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    }
    pool(context, width * 0.5, horizon + 40 * unit, width * 0.75, 260 * unit, [255, 160, 96], [[0, 0.26], [0.5, 0.1], [1, 0]]);
  });
}

function drops(width, height, unit) {
  const random = randomFrom(77);
  const list = [];
  const trails = [];
  const area = (width * height) / (1600 * 1000 * unit * unit);
  for (let index = 0; index < 26 * area; index += 1) {
    const x = random.between(0, 1) * width;
    const end = random.between(0.12, 0.85) * height;
    const length = random.between(120, 420) * unit;
    const size = random.between(8, 13) * unit;
    const phase = random.between(0, 100);
    const at = (y) => x + (noise(y / (90 * unit), phase, 5) - 0.5) * 34 * unit;
    trails.push({ at, start: end - length, end, size });
    list.push({ x: at(end), y: end, radius: size, tall: 1.35 });
    for (let y = end - length; y < end - size * 2; y += random.between(10, 34) * unit) {
      list.push({ x: at(y) + random.around() * 2 * unit, y, radius: random.between(1.2, 4.4) * unit, tall: random.between(1, 1.4) });
    }
  }
  const inTrail = (x, y) => trails.some(({ at, start, end, size }) => y > start && y < end && Math.abs(at(y) - x) < size * 0.95);
  for (const [amount, low, high] of [[170, 7, 12], [900, 3.4, 7], [2900, 1.8, 3.4], [5200, 0.9, 1.8]]) {
    for (let index = 0; index < amount * area; index += 1) {
      const x = random.next() * width;
      const y = random.next() * height;
      // Drops gather in patches, as they do on real glass.
      if (fbm(x / (210 * unit), y / (260 * unit), 3, 8) + random.around() * 0.22 < 0.44 || inTrail(x, y)) continue;
      list.push({ x, y, radius: random.between(low, high) * unit, tall: random.between(0.95, 1.25) });
    }
  }
  return { list: list.sort((a, b) => a.radius - b.radius), trails };
}

/** Each drop is a small lens that shows the view behind the glass upside down. */
function paintDrops(context, view, list, unit) {
  const { width, height } = context.canvas;
  const target = context.getImageData(0, 0, width, height);
  const source = view.getImageData(0, 0, width, height).data;
  for (const [index, { x, y, radius, tall }] of list.entries()) {
    const reach = radius * 1.35;
    const field = 150 * unit + radius * 7;
    for (let py = Math.max(0, Math.floor(y - reach * tall)); py < Math.min(height, y + reach * tall + 1); py += 1) {
      for (let px = Math.max(0, Math.floor(x - reach)); px < Math.min(width, x + reach + 1); px += 1) {
        const dx = (px - x) / radius;
        const dy = (py - y) / (radius * tall);
        const angle = Math.atan2(dy, dx);
        const edge = 1 + (noise(Math.cos(angle) * 1.4 + index * 3.1, Math.sin(angle) * 1.4, 12) - 0.5) * 0.34;
        const from = Math.hypot(dx, dy) / edge;
        const cover = clamp((1 - from) * radius + 0.5);
        const at = (py * width + px) * 4;
        // A soft shadow below the drop lifts it off the glass.
        const shade = clamp(1.28 - Math.hypot(dx, dy - 0.24) / edge) * 0.42 * (1 - cover);
        for (let channel = 0; channel < 3; channel += 1) target.data[at + channel] *= 1 - shade;
        if (cover <= 0) continue;
        const bend = from * from * 0.55 + 0.45;
        const sx = clamp(Math.round(x - dx * field * bend), 0, width - 1);
        const sy = clamp(Math.round(y * 0.55 + height * 0.27 - dy * field * bend), 0, height - 1);
        const from3 = (sy * width + sx) * 4;
        const rim = 1 - 0.62 * smooth(0.55, 1, from) * (0.55 - 0.45 * dy);
        const shine = smooth(0.34, 0, Math.hypot(dx + 0.32, dy + 0.42)) * 105 * clamp(radius / (4 * unit));
        for (let channel = 0; channel < 3; channel += 1) {
          const value = source[from3 + channel] * 1.18 * rim + shine + 7;
          target.data[at + channel] = mix(target.data[at + channel], value, cover * 0.94);
        }
      }
    }
  }
  context.putImageData(target, 0, 0);
}

function bar(context, x, y, wide, high, isUpright, unit) {
  const gradient = isUpright ? context.createLinearGradient(x, 0, x + wide, 0) : context.createLinearGradient(0, y, 0, y + high);
  for (const [at, color] of [[0, '#10131b'], [0.12, '#39343a'], [0.3, '#2b282f'], [0.7, '#221f27'], [0.9, '#17171e'], [1, '#0c0e14']]) gradient.addColorStop(at, color);
  softly(context, 'source-over', 0.5, () => {
    context.filter = `blur(${9 * unit}px)`;
    context.fillStyle = '#0a0d15';
    context.fillRect(x - 5 * unit, y - 2 * unit, wide + 10 * unit, high + 12 * unit);
    context.filter = 'none';
  });
  context.fillStyle = gradient;
  context.fillRect(x, y, wide, high);
}

function sill(context, top, unit) {
  const { width, height } = context.canvas;
  const board = layer(width, height);
  board.fillStyle = down(board, top, height, [[0, '#6a4a36'], [0.1, '#5a3d2d'], [0.6, '#402b22'], [1, '#24191a']]);
  board.fillRect(0, top, width, height - top);
  eachPixel(board, (x, y, rgb) => {
    if (y < top) return;
    const near = (y - top) / (height - top);
    const grain = fbm(x / (240 * unit), (y * (1.6 - near * 0.7)) / (5.5 * unit), 4, 21) - 0.5;
    const streak = fbm(x / (700 * unit), y / (13 * unit), 3, 33) - 0.5;
    const light = 1 + grain * 0.36 + streak * 0.4;
    rgb[0] *= light; rgb[1] *= light; rgb[2] *= light;
  });
  context.drawImage(board.canvas, 0, top, width, height - top, 0, top, width, height - top);
  // The window reflects in the varnish.
  const mirror = layer(width, height);
  mirror.setTransform(1, 0, 0, -1, 0, top * 2);
  mirror.drawImage(context.canvas, 0, 0, width, top, 0, 0, width, top);
  mirror.setTransform(1, 0, 0, 1, 0, 0);
  const soft = blurred(mirror, 13 * unit);
  soft.globalCompositeOperation = 'destination-in';
  soft.fillStyle = down(soft, top, height, [[0, 'rgb(0 0 0 / .5)'], [0.7, 'rgb(0 0 0 / .1)'], [1, 'rgb(0 0 0 / 0)']]);
  soft.fillRect(0, 0, width, height);
  softly(context, 'screen', 0.62, () => context.drawImage(soft.canvas, 0, top, width, height - top, 0, top, width, height - top));
  context.fillStyle = 'rgb(255 214 170 / .22)';
  context.fillRect(0, top, width, 2 * unit);
}

function mug(context, x, base, size) {
  const wide = size * 0.4;
  const high = size * 0.82;
  const top = base - high;
  pool(context, x + size * 0.06, base, size * 0.75, size * 0.15, [8, 7, 12], [[0, 0.85], [0.45, 0.5], [1, 0]]);
  const body = context.createLinearGradient(x - wide, 0, x + wide, 0);
  for (const [at, color] of [[0, '#28303f'], [0.2, '#3f4a5c'], [0.55, '#4d5766'], [0.8, '#8a7a70'], [0.94, '#a88467'], [1, '#6d5448']]) body.addColorStop(at, color);
  context.lineCap = 'round';
  context.lineWidth = size * 0.095;
  context.strokeStyle = '#343d4e';
  context.beginPath();
  context.ellipse(x - wide * 1.02, top + high * 0.5, size * 0.17, size * 0.23, 0.12, Math.PI * 0.42, Math.PI * 1.62);
  context.stroke();
  context.fillStyle = body;
  context.beginPath();
  context.moveTo(x - wide, top);
  context.bezierCurveTo(x - wide, base - high * 0.24, x - wide * 0.94, base, x - wide * 0.66, base + size * 0.02);
  context.quadraticCurveTo(x, base + size * 0.09, x + wide * 0.66, base + size * 0.02);
  context.bezierCurveTo(x + wide * 0.94, base, x + wide, base - high * 0.24, x + wide, top);
  context.fill();
  context.fillStyle = '#8b8078';
  context.beginPath(); context.ellipse(x, top, wide, size * 0.115, 0, 0, Math.PI * 2); context.fill();
  context.fillStyle = '#2a1d1b';
  context.beginPath(); context.ellipse(x, top + size * 0.012, wide * 0.91, size * 0.092, 0, 0, Math.PI * 2); context.fill();
  context.fillStyle = 'rgb(178 116 70 / .5)';
  context.beginPath(); context.ellipse(x + wide * 0.18, top + size * 0.045, wide * 0.6, size * 0.045, 0, 0, Math.PI * 2); context.fill();
}

function candle(context, x, base, size) {
  const wide = size * 0.4;
  const high = size * 0.95;
  const top = base - high;
  pool(context, x, base + size * 0.03, size * 2.6, size * 0.42, [255, 158, 74], [[0, 0.75], [0.3, 0.34], [0.7, 0.08], [1, 0]]);
  context.save();
  context.beginPath();
  context.roundRect(x - wide, top, wide * 2, high, [size * 0.05, size * 0.05, size * 0.15, size * 0.15]);
  context.clip();
  context.fillStyle = 'rgb(60 40 32 / .5)';
  context.fillRect(x - wide, top, wide * 2, high);
  const wax = base - high * 0.58;
  context.fillStyle = down(context, wax, base, [[0, '#ffd595'], [0.25, '#f6ae62'], [0.65, '#c4713a'], [1, '#7c4327']]);
  context.fillRect(x - wide * 0.9, wax, wide * 1.8, high);
  context.fillStyle = '#ffe3ae';
  context.beginPath(); context.ellipse(x, wax, wide * 0.9, size * 0.07, 0, 0, Math.PI * 2); context.fill();
  pool(context, x, wax - size * 0.16, size * 0.62, size * 0.62, [255, 186, 104], glow);
  context.restore();
  for (const [offset, alpha] of [[-0.93, 0.5], [0.93, 0.36]]) {
    context.fillStyle = `rgb(255 226 190 / ${alpha})`;
    context.fillRect(x + wide * offset - size * 0.008, top + size * 0.05, size * 0.016, high * 0.8);
  }
  context.strokeStyle = 'rgb(255 226 190 / .55)';
  context.lineWidth = size * 0.014;
  context.beginPath(); context.ellipse(x, top + size * 0.01, wide * 0.98, size * 0.075, 0, 0, Math.PI * 2); context.stroke();
  const flame = wax - size * 0.03;
  context.fillStyle = '#fff3d2';
  context.beginPath();
  context.moveTo(x, flame - size * 0.27);
  context.bezierCurveTo(x + size * 0.085, flame - size * 0.12, x + size * 0.07, flame, x, flame);
  context.bezierCurveTo(x - size * 0.07, flame, x - size * 0.085, flame - size * 0.12, x, flame - size * 0.27);
  context.fill();
  softly(context, 'screen', 0.5, () => pool(context, x, flame - size * 0.1, size * 4.2, size * 4.2, [255, 146, 66], glow));
}

export function paint(width, height, isTall) {
  const unit = isTall ? height / 1500 : height / 1000;
  const horizon = height * (isTall ? 0.56 : 0.6);
  const random = randomFrom(5);
  const base = town(width, height, horizon);
  const clear = blurred(base, 5 * unit);
  bokeh(clear, horizon, randomFrom(6), isTall ? 46 : 90);
  const context = blurred(base, 24 * unit);
  bokeh(context, horizon, random, isTall ? 60 : 120);

  // Breath on the glass, with clear lines where drops ran down.
  softly(context, 'source-over', 0.1, () => { context.fillStyle = '#8f9bb5'; context.fillRect(0, 0, width, height); });
  const { list, trails } = drops(width, height, unit);
  const wiped = copyOf(clear);
  const paths = layer(width, height);
  paths.lineCap = 'round';
  for (const { at, start, end, size } of trails) {
    for (let y = Math.max(0, start); y < end; y += 3 * unit) {
      const strength = smooth(start, start + 90 * unit, y);
      paths.strokeStyle = `rgb(0 0 0 / ${strength})`;
      paths.lineWidth = size * mix(0.9, 1.7, strength);
      paths.beginPath(); paths.moveTo(at(y), y); paths.lineTo(at(y + 3 * unit), y + 3 * unit); paths.stroke();
    }
  }
  wiped.globalCompositeOperation = 'destination-in';
  wiped.drawImage(blurred(paths, 1.6 * unit).canvas, 0, 0);
  softly(context, 'source-over', 0.62, () => context.drawImage(wiped.canvas, 0, 0));
  paintDrops(context, clear, list, unit);

  const top = height * (isTall ? 0.885 : 0.86);
  const thick = 17 * unit;
  for (const x of isTall ? [0.5] : [1 / 3, 2 / 3]) bar(context, x * width - thick / 2, 0, thick, top, true, unit);
  bar(context, 0, height * (isTall ? 0.3 : 0.31), width, thick, false, unit);
  bar(context, 0, -10 * unit, width, 34 * unit, false, unit);
  bar(context, -10 * unit, 0, 32 * unit, top, true, unit);
  bar(context, width - 22 * unit, 0, 32 * unit, top, true, unit);
  bar(context, 0, top - 24 * unit, width, 26 * unit, false, unit);
  sill(context, top, unit);

  const shelf = top + (height - top) * 0.42;
  mug(context, width * (isTall ? 0.17 : 0.125), shelf, 128 * unit);
  candle(context, width * (isTall ? 0.84 : 0.88), shelf, 112 * unit);
  bloom(context, 165, 26 * unit, 0.5);
  pool(context, width / 2, height / 2, width * 0.8, height * 0.85, [5, 7, 14], [[0, 0], [0.55, 0], [1, 0.62]]);
  return context.canvas;
}
