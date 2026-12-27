/** Fonts that many readers with dyslexia find easier. None is downloaded, so the choice shows only where one is installed. */
const easyFonts = ['OpenDyslexic', 'Atkinson Hyperlegible', 'Atkinson Hyperlegible Next', 'Lexend', 'Comic Sans MS', 'Comic Sans', 'Trebuchet MS', 'Verdana'];

const sample = 'mmmmmmmmmmlliWQ@';

/** An installed font changes the width of the sample against at least one of two very different fallbacks. */
function isInstalled(font: string, context: CanvasRenderingContext2D) {
  return ['serif', 'monospace'].some((fallback) => {
    context.font = `72px ${fallback}`;
    const { width } = context.measureText(sample);
    context.font = `72px "${font}", ${fallback}`;
    return Math.abs(context.measureText(sample).width - width) > 0.5;
  });
}

let found: string | null | undefined;

export function easyFont(): string | null {
  if (found !== undefined) return found;
  const context = document.createElement('canvas').getContext('2d');
  found = context ? easyFonts.find((font) => isInstalled(font, context)) ?? null : null;
  return found;
}
