/* global document */
// Small painting helpers shared by the scenes. Everything is seeded, so a scene is painted the same way every time.

export function randomFrom(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (low, high) => low + next() * (high - low),
    pick: (list) => list[Math.floor(next() * list.length)],
    /** Roughly normal, between -1 and 1. */
    around: () => (next() + next() + next()) / 1.5 - 1,
  };
}

export const clamp = (value, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (low, high, value) => {
  const t = clamp((value - low) / (high - low));
  return t * t * (3 - 2 * t);
};

export function mixColor(a, b, t) {
  return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
}
export const css = ([r, g, b], alpha = 1) => `rgb(${r.toFixed(1)} ${g.toFixed(1)} ${b.toFixed(1)} / ${alpha.toFixed(4)})`;

function hash(x, y, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise from 0 to 1. */
export function noise(x, y, seed = 1) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  return mix(
    mix(hash(x0, y0, seed), hash(x0 + 1, y0, seed), u),
    mix(hash(x0, y0 + 1, seed), hash(x0 + 1, y0 + 1, seed), u), v,
  );
}

export function fbm(x, y, octaves = 5, seed = 1) {
  let sum = 0;
  let size = 0.5;
  let total = 0;
  for (let octave = 0; octave < octaves; octave += 1) {
    sum += size * noise(x, y, seed + octave * 17);
    total += size;
    x = x * 2.03 + 11.3;
    y = y * 2.03 + 5.7;
    size /= 2;
  }
  return sum / total;
}

export function layer(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  return canvas.getContext('2d', { willReadFrequently: true });
}

export function copyOf(source) {
  const copy = layer(source.canvas.width, source.canvas.height);
  copy.drawImage(source.canvas, 0, 0);
  return copy;
}

/** Blurs without the dark rim that a plain filter leaves at the edges. */
export function blurred(source, radius) {
  const { width, height } = source.canvas;
  const pad = Math.ceil(radius * 3);
  const large = layer(width + pad * 2, height + pad * 2);
  for (const [sx, sy, x, y] of [[-1, 1, pad, pad], [1, -1, pad, pad], [-1, -1, pad, pad], [-1, 1, pad + 2 * width, pad], [1, -1, pad, pad + 2 * height], [1, 1, pad, pad]]) {
    large.setTransform(sx, 0, 0, sy, x, y);
    large.drawImage(source.canvas, 0, 0);
  }
  const result = layer(width, height);
  result.filter = `blur(${radius}px)`;
  result.drawImage(large.canvas, -pad, -pad);
  result.filter = 'none';
  return result;
}

export function softly(context, mode, alpha, draw) {
  context.save();
  context.globalCompositeOperation = mode;
  context.globalAlpha = alpha;
  draw(context);
  context.restore();
}

/** A round pool of light or shadow. Stops are [position, alpha]. */
export function pool(context, x, y, radiusX, radiusY, color, stops) {
  context.save();
  context.translate(x, y);
  context.scale(1, radiusY / radiusX);
  const gradient = context.createRadialGradient(0, 0, 0, 0, 0, radiusX);
  for (const [at, alpha] of stops) gradient.addColorStop(at, css(color, alpha));
  context.fillStyle = gradient;
  context.fillRect(-radiusX, -radiusX, radiusX * 2, radiusX * 2);
  context.restore();
}

export const glow = [[0, 1], [0.15, 0.62], [0.35, 0.28], [0.6, 0.09], [0.85, 0.015], [1, 0]];

export function down(context, y0, y1, stops) {
  const gradient = context.createLinearGradient(0, y0, 0, y1);
  for (const [at, color] of stops) gradient.addColorStop(at, color);
  return gradient;
}

/** Runs `change(x, y, rgb)` for every pixel. `rgb` is one reused array. */
export function eachPixel(context, change) {
  const { width, height } = context.canvas;
  const image = context.getImageData(0, 0, width, height);
  const { data } = image;
  const rgb = [0, 0, 0];
  for (let y = 0, at = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, at += 4) {
      rgb[0] = data[at]; rgb[1] = data[at + 1]; rgb[2] = data[at + 2];
      change(x, y, rgb);
      // A random rounding threshold hides the steps in long gradients.
      const dither = hash(x, y, 99);
      data[at] = rgb[0] + dither; data[at + 1] = rgb[1] + dither; data[at + 2] = rgb[2] + dither;
    }
  }
  context.putImageData(image, 0, 0);
}

/** Bright parts bleed light into their surroundings. */
export function bloom(context, threshold, radius, strength) {
  const bright = copyOf(context);
  eachPixel(bright, (x, y, rgb) => {
    const light = Math.max(rgb[0], rgb[1], rgb[2]);
    const keep = smooth(threshold, 255, light);
    rgb[0] *= keep; rgb[1] *= keep; rgb[2] *= keep;
  });
  const soft = blurred(bright, radius);
  softly(context, 'screen', strength, () => context.drawImage(soft.canvas, 0, 0));
}

export function vignette(context, strength, color = [4, 6, 12]) {
  const { width, height } = context.canvas;
  pool(context, width / 2, height / 2, width * 0.78, height * 0.82, color, [[0, 0], [0.5, 0], [0.8, strength * 0.45], [1, strength]]);
  context.save();
  context.restore();
}
