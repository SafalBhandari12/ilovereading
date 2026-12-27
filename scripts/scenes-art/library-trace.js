// Traditional library: a small ray tracer for an aisle of bookcases with lamps, a desk and an arched window.
// Runs in Node worker threads, one band of rows each. Metres, x to the right, y up, z away from the viewer.
import { parentPort, workerData } from 'node:worker_threads';
import { clamp, fbm, mix, noise, randomFrom, smooth } from './paint.js';

const eye = [0, 1.52, 0];
const recess = 0.3;
const bay = 1.36;
const post = 0.11;
const plinth = 0.62;
const rowHeight = 0.355;
const board = 0.032;
const rowCount = 8;
const caseTop = plinth + rowCount * rowHeight;
const ceiling = 4.05;
const end = 10.6;
const deskTop = 0.8;

const leather = [
  [0.26, 0.05, 0.04], [0.2, 0.035, 0.035], [0.055, 0.12, 0.075], [0.035, 0.08, 0.065], [0.045, 0.06, 0.13], [0.2, 0.105, 0.045],
  [0.13, 0.062, 0.03], [0.3, 0.17, 0.07], [0.09, 0.045, 0.03], [0.38, 0.28, 0.16], [0.05, 0.045, 0.045], [0.24, 0.085, 0.035],
];

/** Books of one shelf from left to right, in metres from the left post. */
function shelfOfBooks(seed) {
  const random = randomFrom(seed);
  const books = [];
  let at = 0;
  const room = bay - post;
  const last = random.next() < 0.3 ? room - random.between(0.06, 0.3) : room - 0.008;
  while (at < last - 0.02) {
    const run = random.next() < 0.5 ? Math.floor(random.between(3, 9)) : 1;
    const color = random.pick(leather);
    const wide = random.between(0.024, 0.056);
    if (at + wide >= last) break;
    const high = random.between(0.205, 0.3);
    const front = random.between(0.02, 0.06);
    const style = Math.floor(random.between(0, 4));
    for (let index = 0; index < run && at + wide < last; index += 1) {
      const tone = random.between(0.82, 1.18);
      books.push({
        from: at, to: at + wide - 0.0012, top: high + random.around() * 0.003, front: front + random.next() * 0.006, style, seed: random.next() * 100,
        color: color.map((channel) => channel * tone),
      });
      at += wide;
    }
  }
  return books;
}
const shelves = new Map();
function booksOn(side, bayIndex, row) {
  const key = side * 100000 + bayIndex * 100 + row;
  let books = shelves.get(key);
  if (!books) shelves.set(key, books = shelfOfBooks(key * 7919 + 13));
  return books;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function unit(v) { const size = Math.hypot(v[0], v[1], v[2]); return [v[0] / size, v[1] / size, v[2] / size]; }
const along = (o, d, t) => [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];

/** Where a ray enters a box, or null. Returns the distance and the axis of the face. */
function hitBox(o, d, low, high, near, far) {
  let enter = near;
  let leave = far;
  let axis = -1;
  for (let index = 0; index < 3; index += 1) {
    const inverse = 1 / (d[index] || 1e-9);
    let a = (low[index] - o[index]) * inverse;
    let b = (high[index] - o[index]) * inverse;
    if (a > b) [a, b] = [b, a];
    if (a > enter) { enter = a; axis = index; }
    if (b < leave) leave = b;
    if (enter > leave) return null;
  }
  return axis < 0 ? null : { t: enter, axis };
}

function hitCapsule(o, d, a, b, radius) {
  const ba = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const oa = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const baba = dot(ba, ba); const bard = dot(ba, d); const baoa = dot(ba, oa); const rdoa = dot(d, oa); const oaoa = dot(oa, oa);
  const k2 = baba - bard * bard; const k1 = baba * rdoa - baoa * bard; const k0 = baba * oaoa - baoa * baoa - radius * radius * baba;
  let h = k1 * k1 - k2 * k0;
  if (h < 0) return null;
  const t = (-k1 - Math.sqrt(h)) / k2;
  const y = baoa + t * bard;
  let at = t;
  if (y <= 0 || y >= baba) {
    const oc = y <= 0 ? oa : [o[0] - b[0], o[1] - b[1], o[2] - b[2]];
    const first = dot(d, oc);
    h = first * first - (dot(oc, oc) - radius * radius);
    if (h < 0) return null;
    at = -first - Math.sqrt(h);
  }
  if (at < 1e-3) return null;
  const p = along(o, d, at);
  const share = clamp(dot([p[0] - a[0], p[1] - a[1], p[2] - a[2]], ba) / baba);
  return { t: at, normal: unit([p[0] - a[0] - ba[0] * share, p[1] - a[1] - ba[1] * share, p[2] - a[2] - ba[2] * share]) };
}

function wood(u, v, base) {
  const grain = fbm(u * 3.1, v * 46, 4, 71) - 0.5;
  const wave = fbm(u * 1.1 + 9, v * 9, 3, 72) - 0.5;
  const light = 1 + grain * 0.65 + wave * 0.6;
  return [base[0] * light, base[1] * light, base[2] * light];
}
const caseWood = [0.115, 0.05, 0.024];

export function createRoom(isTall) {
  const half = isTall ? 1.52 : 2.3;
  const lampX = isTall ? 0.62 : 1.28;
  const lamp = [-lampX, 0, isTall ? 2.1 : 2.0];
  const stack = [isTall ? 0.6 : 1.28, 0, isTall ? 2.12 : 2.04];
  const lights = [
    ...[3.1, 6, 8.9].map((z) => ({ at: [0, 3.18, z], power: 5.2, color: [1, 0.6, 0.29], size: 0.11 })),
    { at: [lamp[0], deskTop + 0.29, lamp[2] - 0.02], power: 0.75, color: [1, 0.68, 0.34], size: 0.05, isDesk: true },
    { at: [0, 2.35, end - 0.5], power: 4.2, color: [1, 0.62, 0.42], size: 0.6 },
  ];
  const ladderAt = isTall ? 5.9 : 4.55;
  const rails = [-0.2, 0.2].map((side) => [[half - 0.62, 0, ladderAt + side], [half - 0.03, 3.05, ladderAt + side], 0.021]);
  const rungs = Array.from({ length: 10 }, (_, index) => {
    const t = 0.07 + index * 0.092;
    const x = mix(half - 0.62, half - 0.03, t);
    return [[x, 3.05 * t, ladderAt - 0.2], [x, 3.05 * t, ladderAt + 0.2], 0.015];
  });
  const ladder = isTall ? [] : [...rails, ...rungs];
  const pile = [
    { low: [-0.17, 0, -0.12], high: [0.17, 0.05, 0.12], turn: 0.1, color: [0.22, 0.045, 0.035] },
    { low: [-0.155, 0.05, -0.11], high: [0.155, 0.088, 0.11], turn: -0.16, color: [0.045, 0.1, 0.07] },
    { low: [-0.135, 0.088, -0.095], high: [0.135, 0.132, 0.095], turn: 0.3, color: [0.3, 0.17, 0.07] },
  ];

  /** Follows a ray inside one shelf compartment. Depth grows away from the aisle. */
  function insideCase(side, o, d) {
    // Local axes: depth, height, along the aisle.
    const local = [side * o[0] - half, o[1], o[2]];
    const way = [side * d[0], d[1], d[2]];
    const bayIndex = Math.floor(local[2] / bay);
    const row = Math.floor((local[1] - plinth) / rowHeight);
    const left = bayIndex * bay + post;
    const right = (bayIndex + 1) * bay;
    const floor = plinth + row * rowHeight + board;
    const top = plinth + (row + 1) * rowHeight;
    let best = { t: Infinity };
    const consider = (t, normal, kind, book) => { if (t > 1e-4 && t < best.t) best = { t, normal, kind, book, floor, left }; };
    if (way[0] > 0) consider((recess - local[0]) / way[0], [-side, 0, 0], 'back');
    if (way[1] < 0) consider((floor - local[1]) / way[1], [0, 1, 0], 'board'); else consider((top - local[1]) / way[1], [0, -1, 0], 'board');
    if (way[2] < 0) consider((left - local[2]) / way[2], [0, 0, 1], 'board'); else consider((right - local[2]) / way[2], [0, 0, -1], 'board');
    const leave = way[0] < 0 ? -local[0] / way[0] : Infinity;
    const limit = Math.min(best.t, leave);
    const reach = [local[2], local[2] + way[2] * limit];
    const low = Math.min(...reach) - left;
    const high = Math.max(...reach) - left;
    for (const book of booksOn(side, bayIndex, row)) {
      if (book.to < low) continue;
      if (book.from > high) break;
      const hit = hitBox(local, way, [book.front, floor, left + book.from], [recess, floor + book.top, left + book.to], 1e-4, Math.min(best.t, leave));
      if (!hit) continue;
      const normal = hit.axis === 0 ? [-side, 0, 0] : hit.axis === 1 ? [0, 1, 0] : [0, 0, way[2] < 0 ? 1 : -1];
      consider(hit.t, normal, hit.axis === 0 ? 'spine' : hit.axis === 1 ? 'pages' : 'cover', book);
    }
    return best.t < leave ? best : null;
  }

  function bookColor(hit, p) {
    const { book } = hit;
    if (hit.kind === 'pages') return { color: [0.42, 0.33, 0.21], gloss: 0 };
    if (hit.kind === 'cover') return { color: book.color, gloss: 0.1 };
    const across = (p[2] - hit.left - book.from) / (book.to - book.from) * 2 - 1;
    const up = (p[1] - hit.floor) / book.top;
    let gold = 0;
    const line = (at, wide) => smooth(wide, wide * 0.5, Math.abs(up - at));
    if (book.style !== 3) for (const at of [0.045, 0.075, 0.925, 0.955]) gold = Math.max(gold, line(at, 0.0085));
    if (book.style === 0) for (const at of [0.26, 0.44, 0.62, 0.8]) gold = Math.max(gold, line(at, 0.012) * 0.8);
    const label = book.style < 3 && up > 0.655 && up < 0.775 && Math.abs(across) < 0.78;
    let color = book.color;
    if (label && book.style === 1) color = [0.055, 0.025, 0.02];
    if (label && noise(across * 5 + book.seed, up * 74, 81) > 0.56 && Math.abs(across) < 0.6) gold = Math.max(gold, 0.6);
    const wear = 0.84 + 0.36 * fbm(across * 1.4 + book.seed, up * 9, 3, 82);
    color = color.map((channel, index) => mix(channel * wear, [0.62, 0.41, 0.14][index], gold * 0.8));
    // Spines are round, and the bands across them stand out a little.
    const band = book.style === 0 ? [0.26, 0.44, 0.62, 0.8].reduce((sum, at) => sum + (up - at) * Math.exp(-(((up - at) / 0.014) ** 2)) * 60, 0) : 0;
    const round = across * 0.85;
    return { color, gloss: 0.32 + gold * 0.4, normal: unit([hit.normal[0], clamp(band, -0.7, 0.7), round]) };
  }

  function windowLight(x, y) {
    const wide = isTall ? 0.62 : 0.95;
    const spring = 2.75;
    const inside = Math.abs(x) < wide && y > 1.15 && (y < spring || Math.hypot(x, y - spring) < wide);
    if (!inside) return null;
    const bars = Math.abs(((x + wide) / (wide * 2) * 4) % 1 - 0.5) > 0.465 || (y < spring && Math.abs(((y - 1.15) / 0.4) % 1 - 0.5) > 0.47) || Math.abs(y - spring) < 0.022;
    if (bars) return [0.09, 0.05, 0.03];
    const trees = smooth(0.42, 0.62, fbm(x * 2.6 + 3, y * 2.2, 5, 91) + (2.1 - y) * 0.26);
    const low = smooth(3.6, 1.4, y);
    const sky = [mix(0.62, 2.3, low), mix(0.6, 1.2, low), mix(0.78, 0.5, low)];
    return [mix(sky[0], 0.3, trees), mix(sky[1], 0.17, trees), mix(sky[2], 0.13, trees)];
  }

  /** The nearest surface, with its colour and direction. */
  function nearest(o, d) {
    let best = { t: Infinity };
    const consider = (t, make) => { if (t > 1e-3 && t < best.t) best = { t, make }; };

    for (const [index, at] of [3.1, 6, 8.9].entries()) {
      const globe = hitCapsule(o, d, [0, 3.18, at], [0, 3.185, at], 0.13);
      if (globe) consider(globe.t, () => ({ glow: [4.2, 2.6, 1.2].map((channel) => channel * (0.72 + 0.4 * -dot(globe.normal, d))), index }));
      const rod = hitCapsule(o, d, [0, 3.32, at], [0, ceiling, at], 0.012);
      if (rod) consider(rod.t, () => ({ color: [0.2, 0.12, 0.05], normal: rod.normal, gloss: 0.6 }));
    }
    for (const [a, b, radius] of ladder) {
      const hit = hitCapsule(o, d, a, b, radius);
      if (hit) consider(hit.t, () => ({ color: [0.24, 0.115, 0.048], normal: hit.normal, gloss: 0.35 }));
    }

    // Desk at the lower edge, with a lamp and a pile of books.
    const toDesk = (deskTop - o[1]) / d[1];
    if (d[1] < 0 && toDesk > 0) {
      const p = along(o, d, toDesk);
      if (p[2] > 0.4 && p[2] < 2.42 && Math.abs(p[0]) < half - 0.1) {
        consider(toDesk, () => {
          const inlay = Math.abs(p[2] - 2.32) < 0.006 ? 1.8 : 1;
          return { color: wood(p[0], p[2], [0.15, 0.066, 0.03]).map((channel) => channel * inlay), normal: [0, 1, 0], gloss: 0.5, mirror: 0.32 };
        });
      }
    }
    const skirt = (2.42 - o[2]) / d[2];
    if (d[2] < 0 && skirt > 0) {
      const p = along(o, d, skirt);
      if (p[1] < deskTop && p[1] > deskTop - 0.05 && Math.abs(p[0]) < half - 0.1) consider(skirt, () => ({ color: caseWood, normal: [0, 0, 1], gloss: 0.2 }));
    }
    if (Math.abs(o[1] + d[1] * ((lamp[2] - o[2]) / d[2]) - 1) < 0.5) {
      const [x, , z] = lamp;
      const parts = [[[x, deskTop + 0.012, z], [x, deskTop + 0.016, z], 0.075, 1], [[x, deskTop, z], [x, deskTop + 0.36, z], 0.0095, 0]];
      for (const [a, b, radius, isFlat] of parts) {
        const hit = hitCapsule(isFlat ? [o[0], (o[1] - deskTop) * 3 + deskTop, o[2]] : o, isFlat ? unit([d[0], d[1] * 3, d[2]]) : d, a, b, radius);
        if (!hit) continue;
        const t = isFlat ? hit.t / Math.hypot(d[0], d[1] * 3, d[2]) : hit.t;
        consider(t, () => ({ color: [0.42, 0.25, 0.08], normal: isFlat ? unit([hit.normal[0], hit.normal[1] * 3, hit.normal[2]]) : hit.normal, gloss: 0.9 }));
      }
      const shade = hitCapsule(o, d, [x - 0.1, deskTop + 0.315, z], [x + 0.1, deskTop + 0.315, z], 0.066);
      if (shade) {
        const p = along(o, d, shade.t);
        const cut = deskTop + 0.292;
        if (p[1] > cut) {
          const low = smooth(deskTop + 0.385, deskTop + 0.3, p[1]);
          const middle = Math.exp(-(((p[0] - x) / 0.13) ** 2));
          const light = 0.06 + low * 0.9 * middle + 0.3 * middle;
          consider(shade.t, () => ({ color: [0.01, 0.09, 0.045], normal: shade.normal, gloss: 0.9, glow: [light * 0.16, light * 0.92, light * 0.36] }));
        } else if (d[1] > 0) {
          consider((cut - o[1]) / d[1], () => ({ glow: [2.4, 1.65, 0.85] }));
        }
      }
    }
    for (const book of pile) {
      const c = Math.cos(book.turn);
      const s = Math.sin(book.turn);
      const turn = (v) => [v[0] * c - v[2] * s, v[1], v[0] * s + v[2] * c];
      const start = turn([o[0] - stack[0], o[1] - deskTop, o[2] - stack[2]]);
      const hit = hitBox(start, turn(d), book.low, book.high, 1e-3, best.t);
      if (!hit) continue;
      const p = along(start, turn(d), hit.t);
      const sign = hit.axis === 1 ? 1 : -Math.sign(turn(d)[hit.axis]);
      const normal = hit.axis === 1 ? [0, 1, 0] : hit.axis === 0 ? [c * sign, 0, -s * sign] : [s * sign, 0, c * sign];
      const share = (p[1] - book.low[1]) / (book.high[1] - book.low[1]);
      const isPaper = hit.axis === 0 && share > 0.13 && share < 0.87;
      const isGold = hit.axis === 2 && [-0.8, -0.72, 0.72, 0.8].some((at) => Math.abs(p[0] / book.high[0] - at) < 0.013);
      const paper = 0.8 + 0.3 * noise(p[1] * 900, 3, 7);
      consider(hit.t, () => ({ color: isPaper ? [0.55 * paper, 0.44 * paper, 0.29 * paper] : isGold ? [0.6, 0.4, 0.13] : book.color, normal, gloss: isPaper ? 0 : 0.3 }));
    }

    // Bookcases.
    for (const side of [-1, 1]) {
      const t = (side * half - o[0]) / d[0];
      if (!(t > 1e-3) || t > best.t || d[0] * side <= 0) continue;
      const p = along(o, d, t);
      if (p[2] > end || p[1] < 0 || p[1] > ceiling) continue;
      const inBay = p[2] - Math.floor(p[2] / bay) * bay;
      const inRow = (p[1] - plinth) - Math.floor((p[1] - plinth) / rowHeight) * rowHeight;
      const isShelf = p[1] > plinth + 0.001 && p[1] < caseTop;
      if (!isShelf || inBay < post || inRow < board) {
        consider(t, () => {
          let normal = [-side, 0, 0];
          let shade = 1;
          if (isShelf && inBay < post) {
            // Fluted posts.
            const flute = Math.sin(inBay / post * Math.PI * 6);
            normal = unit([-side, 0, flute * 0.5 * (inBay > 0.015 && inBay < post - 0.015 ? 1 : 0)]);
          } else if (p[1] >= caseTop) {
            const step = (p[1] - caseTop) / (ceiling - caseTop);
            normal = unit([-side, -0.8 * Math.sin(step * 24) * (step < 0.42 ? 1 : 0), 0]);
          } else if (p[1] <= plinth) {
            const u = Math.abs(inBay - post - (bay - post) / 2) / (bay - post) * 2;
            const v = Math.abs(p[1] - 0.33) / 0.24;
            const edge = Math.max(u, v);
            const slope = smooth(0.78, 0.82, edge) * (1 - smooth(0.86, 0.9, edge));
            normal = unit([-side, u > v ? 0 : slope * Math.sign(p[1] - 0.33) * -0.8, u > v ? slope * -0.8 : 0]);
            shade = edge > 1 ? 0.75 : 1;
          }
          const isUpright = isShelf && inBay < post;
          return { color: wood(isUpright ? p[1] : p[2], isUpright ? p[2] : p[1], caseWood).map((channel) => channel * shade * 1.25), normal, gloss: 0.42 };
        });
        continue;
      }
      const start = along(o, d, t + 1e-5);
      const hit = insideCase(side, start, d);
      if (hit) {
        consider(t + hit.t, () => {
          const point = along(start, d, hit.t);
          const depth = side * point[0] - half;
          const under = hit.floor + rowHeight - board - point[1];
          const open = (1 - 0.8 * smooth(0, recess, depth)) * mix(0.5, 1, smooth(0, 0.13, under));
          const base = { normal: hit.normal, inside: side, open };
          return hit.book ? { ...base, ...bookColor(hit, point) } : { ...base, color: wood(point[2], point[1], caseWood), gloss: 0.1 };
        });
      }
    }

    // Floor, ceiling and the far wall.
    const toFloor = -o[1] / d[1];
    if (d[1] < 0) {
      consider(toFloor, () => {
        const p = along(o, d, toFloor);
        const runner = half * 0.44;
        if (Math.abs(p[0]) < runner) {
          const edge = Math.abs(p[0]) / runner;
          const motif = Math.abs(((p[2] * 1.5 + 40) % 1) - 0.5) + Math.abs(((p[0] / runner * 1.5 + 10.5) % 1) - 0.5);
          let color = edge > 0.94 ? [0.16, 0.09, 0.04] : edge > 0.8 ? [0.035, 0.045, 0.075] : [0.13, 0.024, 0.022];
          if (edge < 0.76 && motif < 0.36 && motif > 0.27) color = [0.15, 0.075, 0.035];
          if (edge < 0.76 && motif < 0.14) color = [0.05, 0.05, 0.075];
          if (edge > 0.83 && edge < 0.91 && Math.sin(p[2] * 21) > 0.2) color = [0.26, 0.14, 0.06];
          const pile2 = 0.8 + 0.4 * noise(p[0] * 160, p[2] * 160, 3);
          return { color: color.map((channel) => channel * pile2), normal: [0, 1, 0], gloss: 0 };
        }
        const plank = Math.floor(p[0] / 0.13);
        const tone = 0.75 + 0.5 * noise(plank * 7.7, Math.floor(p[2] / 1.7 + plank * 0.37) * 3.3, 4);
        const gap = Math.abs(p[0] / 0.13 - plank - 0.5) > 0.485 ? 0.4 : 1;
        return { color: wood(p[2], p[0], [0.13, 0.06, 0.028]).map((channel) => channel * tone * gap), normal: [0, 1, 0], gloss: 0.3, mirror: 0.26 };
      });
    }
    const beamBottom = ceiling - 0.2;
    if (d[1] > 0) {
      const t = (beamBottom - o[1]) / d[1];
      const p = along(o, d, t);
      const isBeam = (z) => ((z + 0.09) % bay + bay) % bay < 0.18;
      if (t > 0 && (isBeam(p[2]) || Math.abs(Math.abs(p[0]) - half * 0.42) < 0.07)) {
        consider(t, () => ({ color: wood(p[0], p[2], caseWood), normal: [0, -1, 0], gloss: 0.2 }));
      } else {
        const next = Math.ceil((p[2] + 0.09) / bay) * bay - 0.09;
        const toSide = (next - o[2]) / d[2];
        const q = along(o, d, toSide);
        if (d[2] > 0 && q[1] < ceiling && q[1] > beamBottom) consider(toSide, () => ({ color: wood(q[0], q[1], caseWood), normal: [0, 0, -1], gloss: 0.2 }));
        const top = (ceiling - o[1]) / d[1];
        const r = along(o, d, top);
        consider(top, () => ({ color: wood(r[0], r[2], [0.17, 0.085, 0.042]), normal: [0, -1, 0], gloss: 0.1, open: 0.7 }));
      }
    }
    if (d[2] > 0) {
      const t = (end - o[2]) / d[2];
      consider(t, () => {
        const p = along(o, d, t);
        const light = windowLight(p[0], p[1]);
        if (light && light[0] > 0.1) return { glow: light };
        const panel = Math.max(Math.abs(((p[0] + 10) % 0.62) - 0.31) / 0.31, p[1] < 1.1 ? Math.abs(p[1] - 0.6) / 0.42 : 0);
        return { color: wood(p[1], p[0], [0.12, 0.055, 0.027]).map((channel) => channel * (panel > 0.86 ? 0.7 : 1)), normal: [0, 0, -1], gloss: 0.2 };
      });
    }
    return best.make ? { t: best.t, ...best.make() } : null;
  }

  function isBlocked(p, way, far, inside) {
    if (inside) {
      const hit = insideCase(inside, p, way);
      if (hit && hit.t < far) return true;
    }
    for (const [a, b, radius] of ladder) {
      const hit = hitCapsule(p, way, a, b, radius);
      if (hit && hit.t > 0.02 && hit.t < far) return true;
    }
    for (const book of pile) {
      const hit = hitBox([p[0] - stack[0], p[1] - deskTop, p[2] - stack[2]], way, book.low, book.high, 0.01, far);
      if (hit) return true;
    }
    if (p[1] < deskTop - 0.001 && way[1] > 0) {
      const t = (deskTop - p[1]) / way[1];
      const q = along(p, way, t);
      if (t < far && q[2] > 0.4 && q[2] < 2.42 && Math.abs(q[0]) < half - 0.1) return true;
    }
    return false;
  }

  function shade(o, d, random, bounce) {
    const hit = nearest(o, d);
    if (!hit) return [0, 0, 0];
    const sum = [0, 0, 0];
    const p = along(o, d, hit.t);
    if (hit.glow) for (let channel = 0; channel < 3; channel += 1) sum[channel] += hit.glow[channel];
    if (hit.color) {
      const open = hit.open ?? 1;
      const { normal } = hit;
      const up = normal[1] * 0.5 + 0.5;
      const ambient = [0.115, 0.085, 0.068].map((channel, index) => channel * open * mix(0.75, 1.2, up) + (index === 2 ? 0.008 : 0));
      const from = along(p, normal, 1e-4);
      for (let channel = 0; channel < 3; channel += 1) sum[channel] += hit.color[channel] * ambient[channel];
      for (const light of lights) {
        const at = [light.at[0] + random.around() * light.size, light.at[1] + random.around() * light.size, light.at[2] + random.around() * light.size];
        const to = [at[0] - p[0], at[1] - p[1], at[2] - p[2]];
        const far = Math.hypot(to[0], to[1], to[2]);
        const way = [to[0] / far, to[1] / far, to[2] / far];
        const facing = dot(normal, way);
        if (facing <= 0) continue;
        // The shade of the desk lamp lets light out below only.
        const aim = light.isDesk ? smooth(0.04, 0.3, way[1]) * 0.96 + 0.04 : 1;
        const power = light.power * aim / (far * far + 0.12);
        if (power < 0.004 || isBlocked(from, way, far, hit.inside)) continue;
        const bounceWay = unit([way[0] - d[0], way[1] - d[1], way[2] - d[2]]);
        const shine = (hit.gloss ?? 0) * clamp(dot(normal, bounceWay)) ** 42 * 0.42;
        for (let channel = 0; channel < 3; channel += 1) sum[channel] += (hit.color[channel] * facing + shine * mix(1, hit.color[channel] * 3, 0.4)) * power * light.color[channel];
      }
      if (hit.mirror && bounce > 0) {
        const facing = clamp(-dot(d, normal));
        const share = hit.mirror * (0.14 + 0.86 * (1 - facing) ** 4);
        const rough = 0.028;
        const way = unit([d[0] + random.around() * rough, -d[1] + random.around() * rough, d[2] + random.around() * rough]);
        const seen = shade(from, way, random, bounce - 1);
        for (let channel = 0; channel < 3; channel += 1) sum[channel] = sum[channel] * (1 - share) + seen[channel] * share;
      }
    }
    // Dusty air: it dims with distance and glows around the lamps.
    const fog = 1 - Math.exp(-hit.t * 0.03);
    for (let channel = 0; channel < 3; channel += 1) sum[channel] = sum[channel] * (1 - fog) + [0.17, 0.1, 0.055][channel] * fog;
    if (bounce > 0) {
      for (const light of lights) {
        const to = [light.at[0] - o[0], light.at[1] - o[1], light.at[2] - o[2]];
        const near = dot(to, d);
        const aside = Math.sqrt(Math.max(1e-3, dot(to, to) - near * near));
        const amount = light.power * 0.0016 * (light.isDesk ? 1.6 : 1) * (Math.atan((hit.t - near) / aside) + Math.atan(near / aside)) / aside;
        for (let channel = 0; channel < 3; channel += 1) sum[channel] += amount * light.color[channel];
      }
    }
    return sum;
  }
  return shade;
}

const tone = (value) => {
  const x = value * 0.64;
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)) ** (1 / 2.2) * 255;
};

export function traceRows({ width, height, isTall, samples, from, to }) {
  const shade = createRoom(isTall);
  const zoom = isTall ? 0.43 / (width / 2) : 0.84 / (width / 2);
  const lift = isTall ? 0.02 : 0;
  const pixels = new Uint8ClampedArray(width * (to - from) * 4);
  const side = Math.round(Math.sqrt(samples));
  const focus = 3.4;
  for (let y = from; y < to; y += 1) {
    const random = randomFrom(y * 7919 + 3);
    for (let x = 0; x < width; x += 1) {
      const sum = [0, 0, 0];
      for (let sample = 0; sample < side * side; sample += 1) {
        const px = x + ((sample % side) + random.next()) / side - width / 2;
        const py = y + (Math.floor(sample / side) + random.next()) / side - height / 2;
        const aim = [px * zoom * focus, -(py * zoom - lift) * focus, focus];
        const lens = [random.around() * 0.0065, random.around() * 0.0065, 0];
        const color = shade([eye[0] + lens[0], eye[1] + lens[1], 0], unit([aim[0] - lens[0], aim[1] - lens[1], aim[2]]), random, 1);
        // Bright sparks from single samples would show as noise.
        for (let channel = 0; channel < 3; channel += 1) sum[channel] += Math.min(3.2, color[channel]);
      }
      const at = ((y - from) * width + x) * 4;
      for (let channel = 0; channel < 3; channel += 1) pixels[at + channel] = tone(sum[channel] / (side * side));
      pixels[at + 3] = 255;
    }
  }
  return pixels;
}

parentPort?.on('message', (band) => {
  parentPort.postMessage({ from: band.from, pixels: traceRows({ ...workerData, ...band }) });
});
