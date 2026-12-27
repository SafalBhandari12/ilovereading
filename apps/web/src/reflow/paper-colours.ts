export type Tone = 'light' | 'sepia' | 'dark' | 'custom';

/** WCAG AA for running text. */
export const readableContrast = 4.5;

type Rgb = readonly [number, number, number];

export const isColour = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);

const parse = (colour: string): Rgb => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)) as unknown as Rgb;
const format = (colour: Rgb) => `#${colour.map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;

/** `share` of the first colour. */
function mix(a: string, b: string, share: number) {
  const [first, second] = [parse(a), parse(b)];
  return format(first.map((part, index) => part * share + second[index]! * (1 - share)) as unknown as Rgb);
}

function luminance(colour: string) {
  const [red, green, blue] = parse(colour).map((part) => {
    const value = part / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

export function contrast(a: string, b: string) {
  const [first, second] = [luminance(a), luminance(b)];
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

export const isDarkPaper = (paper: string) => luminance(paper) < 0.18;

/** Softer than the text for small print, but never too faint to read when the text itself is not. */
function softInk(ink: string, paper: string) {
  for (const share of [0.7, 0.8, 0.9]) {
    const soft = mix(ink, paper, share);
    if (contrast(soft, paper) >= readableContrast) return soft;
  }
  return ink;
}

/** Everything a page needs around the two colours that the reader chose. */
export function customColours(paper: string, ink: string): Record<`--${string}`, string> {
  const [onLight, onDark] = ['#1d5f5a', '#7cc7bf'];
  return {
    '--paper': paper,
    '--ink': ink,
    '--ink-soft': softInk(ink, paper),
    '--desk': mix(paper, '#000000', isDarkPaper(paper) ? 0.6 : 0.9),
    '--edge': mix(paper, isDarkPaper(paper) ? '#ffffff' : '#000000', 0.82),
    '--leaf-edge': mix(paper, isDarkPaper(paper) ? '#ffffff' : '#000000', 0.68),
    '--focus': contrast(onLight, paper) >= contrast(onDark, paper) ? onLight : onDark,
    '--picture': mix('#ffffff', paper, 0.8),
  };
}
