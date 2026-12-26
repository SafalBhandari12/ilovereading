import { OPS } from 'pdfjs-dist';

export type Matrix = readonly [number, number, number, number, number, number];
/** [xMin, yMin, xMax, yMax] in PDF user space, y pointing up. */
export type UserBox = readonly [number, number, number, number];
export type OperatorList = { fnArray: readonly number[]; argsArray: readonly unknown[] };

/** What makes two painted shapes look the same. Position is compared separately. */
export type Look = { style: string; path?: readonly number[] | undefined; data?: unknown };
export type Shape = {
  box: UserBox;
  look: Look;
  order: number;
  /** An outline of few points, such as a frame, a tint or the bar of a chart. */
  simple?: true;
  /** The picture's name in PDF.js, which tells later whether it could be decoded. */
  picture?: string;
  /** Where that picture lands: its unit square in user space. */
  matrix?: Matrix;
  /** The file names a picture here that could not be decoded. */
  missing?: true;
};

/** One glyph, placed by the drawing operators themselves. */
export type Glyph = {
  text: string;
  /** Baseline points where the glyph starts and ends. */
  from: readonly [number, number];
  to: readonly [number, number];
  size: number;
  /** Whether it is painted. The words that recognition put behind or on a scan are not. */
  visible: boolean;
  /** It lies outside the area that the file lets drawing show in, or a white box was painted over it. */
  clipped: boolean;
  /** The font's name in PDF.js, and the character that this font draws the glyph with. */
  font: string;
  drawnAs: string;
  /** The code in the file, before any name was looked up. */
  code: number;
  order: number;
};

export type Painted = {
  images: Shape[];
  vectors: Shape[];
  glyphs: Glyph[];
  /** Fonts whose letters all take the same room, by their PDF.js name. */
  fixedWidthFonts: Set<string>;
  complete: boolean;
};

const maxOperators = 400_000;
const maxSaveDepth = 256;
const maxGlyphs = 60_000;
/** Only small shapes are compared with each other, and those need few points. */
const maxPathPoints = 200;
/** Enough for a frame with round corners. */
const simplePathPoints = 64;

const identity: Matrix = [1, 0, 0, 1, 0, 0];
const unitSquare: UserBox = [0, 0, 1, 1];
const nowhere: UserBox = [0, 0, -1, -1];

const strokingPaths = new Set<number>([OPS.stroke, OPS.closeStroke]);
const fillingPaths = new Set<number>([OPS.fill, OPS.eoFill]);
const paintingPaths = new Set<number>([
  ...strokingPaths, ...fillingPaths, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke,
]);

function isNumberList(value: unknown): value is ArrayLike<number> {
  return Array.isArray(value) || ArrayBuffer.isView(value);
}

function toMatrix(value: unknown): Matrix | null {
  if (!isNumberList(value) || value.length < 6) return null;
  const matrix = Array.from(value).slice(0, 6);
  return matrix.every(Number.isFinite) ? matrix as unknown as Matrix : null;
}

function toBox(value: unknown): UserBox | null {
  if (!isNumberList(value) || value.length < 4) return null;
  const [x0, y0, x1, y1] = Array.from(value) as [number, number, number, number];
  if (![x0, y0, x1, y1].every(Number.isFinite)) return null;
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

function compose([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix {
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
}

const place = ([a, b, c, d, e, f]: Matrix, x: number, y: number): [number, number] => [a * x + c * y + e, b * x + d * y + f];

function transformBox(matrix: Matrix, [x0, y0, x1, y1]: UserBox): UserBox {
  const corners = [place(matrix, x0, y0), place(matrix, x1, y0), place(matrix, x0, y1), place(matrix, x1, y1)];
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function intersect(a: UserBox, b: UserBox): UserBox | null {
  const box: UserBox = [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  return box[0] <= box[2] && box[1] <= box[3] ? box : null;
}

const isUpright = ([a, b, c, d]: Matrix) => (b === 0 && c === 0) || (a === 0 && d === 0);
const isWhite = (color: string) => color.toLowerCase() === '#ffffff';

/** Coordinates that follow each path command: move, line, cubic curve, quadratic curve, close. */
const coordinatesAfter = [2, 2, 6, 4, 0];
const moveTo = 0;
/** Following a path of more points than this would take too long. */
const maxFollowedPoints = 20_000;

/** Path points relative to their own bounds, so the same shape matches wherever it was drawn. */
function readPath(data: unknown, bounds: UserBox): number[] | undefined {
  const list = Array.isArray(data) ? data[0] as unknown : undefined;
  if (!isNumberList(list) || list.length > maxPathPoints) return undefined;
  const scale = Math.max(bounds[2] - bounds[0], bounds[3] - bounds[1]) || 1;
  const path: number[] = [];
  for (let at = 0; at < list.length;) {
    const command = list[at]!;
    const length = coordinatesAfter[command];
    if (length === undefined) return undefined;
    path.push(command);
    for (let next = 1; next <= length; next += 1) path.push((list[at + next]! - bounds[(next + 1) % 2]!) / scale);
    at += length + 1;
  }
  return path;
}

/**
 * The parts of a path that leave ink: each line of an outline, or each closed shape of a filling.
 * Null for a path that cannot be followed.
 */
function readInk(data: unknown, isFilled: boolean): UserBox[] | null {
  const list = Array.isArray(data) ? data[0] as unknown : undefined;
  if (!isNumberList(list) || list.length > maxFollowedPoints) return null;
  const parts: UserBox[] = [];
  let part: UserBox | null = null;
  let [x, y, startX, startY] = [0, 0, 0, 0];
  for (let at = 0; at < list.length;) {
    const command = list[at]!;
    const length = coordinatesAfter[command];
    if (length === undefined) return null;
    let line: UserBox = [x, y, x, y];
    for (let next = 1; next < length; next += 2) {
      [x, y] = [list[at + next]!, list[at + next + 1]!];
      line = command === moveTo ? [x, y, x, y] : [Math.min(line[0], x), Math.min(line[1], y), Math.max(line[2], x), Math.max(line[3], y)];
    }
    if (command === moveTo) {
      [startX, startY] = [x, y];
      part = null;
    } else {
      if (length === 0) {
        line = [Math.min(x, startX), Math.min(y, startY), Math.max(x, startX), Math.max(y, startY)];
        [x, y] = [startX, startY];
      }
      if (isFilled && part) parts[parts.length - 1] = part = [Math.min(part[0], line[0]), Math.min(part[1], line[1]), Math.max(part[2], line[2]), Math.max(part[3], line[3])];
      else parts.push(part = line);
    }
    at += length + 1;
  }
  return parts;
}

/** Whether a path is one upright box, whose lines all lie on its edges. */
function isBox(data: unknown, [x0, y0, x1, y1]: UserBox) {
  const lines = readInk(data, false);
  return lines !== null && lines.length >= 3 && lines.length <= 5 && lines.every((line) =>
    (line[0] === line[2] && (line[0] === x0 || line[0] === x1)) || (line[1] === line[3] && (line[1] === y0 || line[1] === y1)));
}

function isSimplePath(data: unknown) {
  const list = Array.isArray(data) ? data[0] as unknown : undefined;
  return !isNumberList(list) || list.length <= simplePathPoints;
}

type State = {
  matrix: Matrix;
  clip: UserBox;
  fill: string;
  stroke: string;
  fillAlpha: number;
  /** Colours mix with what is below them, or only a part of what is painted shows. */
  mixes: boolean;
  masked: boolean;
  /** The clip is an upright box, and not a shape within one. */
  clipIsBox: boolean;
  font: string;
  size: number;
  charSpacing: number;
  wordSpacing: number;
  stretch: number;
  leading: number;
  rise: number;
  mode: number;
};

type PdfGlyph = { unicode?: string; width?: number; isSpace?: boolean; fontChar?: string; originalCharCode?: number };

/** Height of the middle of a small letter above its baseline, in units of the type size. */
const middleOfLetters = 0.25;

/** Fewer different letters may share a width by chance. */
const enoughLetters = 6;

/** Replays the drawing operators and notes where each shape, picture and glyph lands. */
export function readOperators({ fnArray, argsArray }: OperatorList, crop: UserBox): Painted {
  const images: Shape[] = [];
  const vectors: Shape[] = [];
  const glyphs: Glyph[] = [];
  const letterWidths = new Map<string, Map<string, number>>();
  let state: State = {
    matrix: identity, clip: crop, fill: '#000000', stroke: '#000000', fillAlpha: 1, mixes: false, masked: false, clipIsBox: true,
    font: '', size: 1, charSpacing: 0, wordSpacing: 0, stretch: 1, leading: 0, rise: 0, mode: 0,
  };
  const saved: State[] = [];
  let textMatrix = identity;
  let [x, y, lineX, lineY] = [0, 0, 0, 0];
  let pendingClip = false;
  let complete = fnArray.length <= maxOperators;
  /** White boxes that hide what was painted before them. */
  const covers: { box: UserBox; order: number }[] = [];
  const centers: UserBox[] = [];
  let order = 0;

  const paint = (target: Shape[], box: UserBox, look: Look, matrix = state.matrix, simple = false) => {
    const visible = intersect(transformBox(matrix, box), state.clip);
    if (!visible) return;
    const picture = target === images && typeof look.data === 'string' ? look.data : undefined;
    target.push({ box: visible, look, order, ...(simple ? { simple: true as const } : {}), ...(picture ? { picture, matrix } : {}) });
  };
  const reachesPage = (data: unknown, isFilled: boolean) =>
    readInk(data, isFilled)?.some((part) => intersect(transformBox(state.matrix, part), crop)) ?? true;
  const save = () => {
    if (saved.length < maxSaveDepth) saved.push(state);
    else complete = false;
  };
  const clipTo = (bounds: UserBox | null) => {
    if (bounds) state = { ...state, clip: intersect(transformBox(state.matrix, bounds), state.clip) ?? nowhere };
  };
  const enter = (matrix: unknown, bbox: unknown) => {
    save();
    const inner = toMatrix(matrix);
    if (inner) state = { ...state, matrix: compose(state.matrix, inner) };
    clipTo(toBox(bbox));
  };
  const moveText = (dx: number, dy: number) => {
    x = lineX += dx;
    y = lineY += dy;
  };
  const showText = (items: unknown) => {
    if (!Array.isArray(items)) return;
    const matrix = compose(state.matrix, textMatrix);
    const unit = Math.hypot(matrix[2], matrix[3]);
    const widths = letterWidths.get(state.font) ?? new Map<string, number>();
    letterWidths.set(state.font, widths);
    for (const item of items as (number | PdfGlyph | null)[]) {
      if (typeof item === 'number') {
        x -= item * state.size / 1000 * state.stretch;
        continue;
      }
      if (!item || typeof item !== 'object') continue;
      if (item.unicode && /^[A-Za-z]$/.test(item.unicode)) widths.set(item.unicode, item.width ?? 0);
      const advance = (item.width ?? 0) * state.size / 1000;
      const spacing = state.charSpacing + (item.isSpace ? state.wordSpacing : 0);
      if (glyphs.length < maxGlyphs) {
        // Modes 3 and 7 paint nothing. They hold the text layer of a scan.
        const visible = state.mode % 4 !== 3 && (state.fillAlpha > 0 || state.mode % 4 !== 0);
        const [centerX, centerY] = place(matrix, x + advance * state.stretch / 2, y + state.rise + state.size * middleOfLetters);
        const [left, bottom, right, top] = state.clip;
        centers.push([centerX, centerY, centerX, centerY]);
        glyphs.push({
          text: item.unicode ?? '', from: place(matrix, x, y + state.rise),
          to: place(matrix, x + advance * state.stretch, y + state.rise),
          size: Math.abs(state.size) * unit, visible, clipped: centerX < left || centerX > right || centerY < bottom || centerY > top,
          font: state.font, drawnAs: item.fontChar ?? '', code: item.originalCharCode ?? -1, order,
        });
      }
      x += (advance + spacing) * state.stretch;
    }
  };

  const count = Math.min(fnArray.length, maxOperators);
  for (let index = 0; index < count; index += 1) {
    const args = Array.isArray(argsArray[index]) ? argsArray[index] as unknown[] : [];
    const number = Number(args[0]);
    order = index;
    switch (fnArray[index]) {
      case OPS.save:
        save();
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
      case OPS.endGroup:
        state = saved.pop() ?? state;
        break;
      case OPS.transform: {
        const matrix = toMatrix(args);
        if (matrix) state = { ...state, matrix: compose(state.matrix, matrix) };
        break;
      }
      case OPS.paintFormXObjectBegin:
        enter(args[0], args[1]);
        break;
      case OPS.beginGroup: {
        const group = (args[0] ?? {}) as { matrix?: unknown; bbox?: unknown };
        enter(group.matrix, group.bbox);
        break;
      }
      case OPS.setFillRGBColor:
        state = { ...state, fill: String(args[0]) };
        break;
      case OPS.setStrokeRGBColor:
        state = { ...state, stroke: String(args[0]) };
        break;
      case OPS.setFillColorN:
      case OPS.setFillTransparent:
        state = { ...state, fill: 'pattern' };
        break;
      case OPS.setGState:
        for (const entry of Array.isArray(args[0]) ? args[0] as unknown[] : []) {
          if (!Array.isArray(entry)) continue;
          if (entry[0] === 'ca' && typeof entry[1] === 'number') state = { ...state, fillAlpha: entry[1] };
          if (entry[0] === 'BM') state = { ...state, mixes: entry[1] !== 'source-over' };
          if (entry[0] === 'SMask') state = { ...state, masked: entry[1] !== false };
        }
        break;

      case OPS.beginText:
        textMatrix = identity;
        x = y = lineX = lineY = 0;
        break;
      case OPS.setTextMatrix:
        textMatrix = toMatrix(args[0]) ?? toMatrix(args) ?? identity;
        x = y = lineX = lineY = 0;
        break;
      case OPS.moveText:
        moveText(number, Number(args[1]));
        break;
      case OPS.setLeadingMoveText:
        state = { ...state, leading: Number(args[1]) };
        moveText(number, Number(args[1]));
        break;
      case OPS.nextLine:
        moveText(0, state.leading);
        break;
      case OPS.setLeading:
        state = { ...state, leading: -number };
        break;
      case OPS.setFont:
        state = { ...state, font: String(args[0]), size: Number(args[1]) };
        break;
      case OPS.setCharSpacing:
        state = { ...state, charSpacing: number };
        break;
      case OPS.setWordSpacing:
        state = { ...state, wordSpacing: number };
        break;
      case OPS.setHScale:
        state = { ...state, stretch: number / 100 };
        break;
      case OPS.setTextRise:
        state = { ...state, rise: number };
        break;
      case OPS.setTextRenderingMode:
        state = { ...state, mode: number };
        break;
      case OPS.showText:
        showText(args[0]);
        break;

      case OPS.clip:
      case OPS.eoClip:
        pendingClip = true;
        break;
      case OPS.constructPath: {
        const operation = number;
        const bounds = toBox(args[2]);
        if (bounds && paintingPaths.has(operation)) {
          const filled = !strokingPaths.has(operation);
          const isVeil = fillingPaths.has(operation) && isWhite(state.fill);
          if (isVeil && state.fillAlpha === 1 && !state.mixes && !state.masked && state.clipIsBox && isUpright(state.matrix) && isBox(args[1], bounds)) {
            const box = intersect(transformBox(state.matrix, bounds), state.clip);
            if (box) covers.push({ box, order });
          }
          // White fills on their own are invisible on white paper. Printer marks reach around the visible page and not into it.
          if (!isVeil && reachesPage(args[1], filled)) {
            paint(vectors, bounds, {
              style: `${operation} ${filled ? state.fill : ''} ${fillingPaths.has(operation) ? '' : state.stroke}`,
              path: readPath(args[1], bounds),
            }, state.matrix, isSimplePath(args[1]));
          }
        }
        if (pendingClip) {
          clipTo(bounds);
          if (bounds && !(isUpright(state.matrix) && isBox(args[1], bounds))) state = { ...state, clipIsBox: false };
        }
        pendingClip = false;
        break;
      }
      case OPS.shadingFill:
        if (state.clip[0] <= state.clip[2]) vectors.push({ box: state.clip, look: { style: 'shading', data: args[0] }, order, simple: true });
        break;
      case OPS.paintSolidColorImageMask:
        paint(vectors, unitSquare, { style: `mask ${state.fill}` }, state.matrix, true);
        break;
      case OPS.paintImageXObject:
        paint(images, unitSquare, { style: 'image', data: args[0] });
        break;
      case OPS.paintImageMaskXObject:
        paint(images, unitSquare, { style: `image mask ${state.fill}`, data: (args[0] as { data?: unknown } | null)?.data });
        break;
      case OPS.paintInlineImageXObject:
        paint(images, unitSquare, { style: 'inline image', data: args[0] });
        break;
      case OPS.paintImageXObjectRepeat: {
        const [data, scaleX, scaleY, positions] = args as [unknown, number, number, ArrayLike<number>];
        for (let at = 0; at + 1 < positions.length; at += 2) {
          paint(images, unitSquare, { style: 'image', data }, compose(state.matrix, [scaleX, 0, 0, scaleY, positions[at]!, positions[at + 1]!]));
        }
        break;
      }
      case OPS.paintImageMaskXObjectRepeat: {
        const [mask, a, b, c, d, positions] = args as [{ data?: unknown } | null, number, number, number, number, ArrayLike<number>];
        for (let at = 0; at + 1 < positions.length; at += 2) {
          paint(images, unitSquare, { style: `image mask ${state.fill}`, data: mask?.data },
            compose(state.matrix, [a, b, c, d, positions[at]!, positions[at + 1]!]));
        }
        break;
      }
      case OPS.paintImageMaskXObjectGroup:
      case OPS.paintInlineImageXObjectGroup: {
        const entries = (fnArray[index] === OPS.paintImageMaskXObjectGroup ? args[0] : args[1]) as { transform?: unknown; data?: unknown }[];
        for (const entry of entries) {
          const matrix = toMatrix(entry.transform);
          if (matrix) paint(images, unitSquare, { style: 'image group', data: entry.data ?? entry }, compose(state.matrix, matrix));
        }
        break;
      }
    }
  }
  for (const { box, order: painted } of covers) {
    for (const [index, glyph] of glyphs.entries()) if (glyph.order < painted && intersect(centers[index]!, box)) glyph.clipped = true;
  }
  const fixedWidthFonts = new Set([...letterWidths].flatMap(([font, widths]) => {
    const values = [...widths.values()];
    return values.length >= enoughLetters && Math.max(...values) - Math.min(...values) < 1 ? [font] : [];
  }));
  return { images, vectors, glyphs, fixedWidthFonts, complete };
}
