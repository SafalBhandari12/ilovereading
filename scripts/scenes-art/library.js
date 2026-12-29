/* global fetch, ImageData */
// Traditional library. The ray tracer in library-trace.js delivers the pixels, this adds the glow of the lamps.
import { bloom, layer, pool, softly } from './paint.js';

export async function paint(width, height, isTall) {
  const response = await fetch(`/library-pixels?width=${width}&height=${height}&tall=${isTall}`);
  const pixels = new Uint8ClampedArray(await response.arrayBuffer());
  const context = layer(width, height);
  context.putImageData(new ImageData(pixels, width, height), 0, 0);
  const unit = height / (isTall ? 1500 : 1000);
  bloom(context, 150, 26 * unit, 0.42);
  bloom(context, 175, 80 * unit, 0.34);
  softly(context, 'soft-light', 0.12, () => { context.fillStyle = '#ffb469'; context.fillRect(0, 0, width, height); });
  pool(context, width / 2, height / 2, width * 0.82, height * 0.9, [10, 5, 2], [[0, 0], [0.55, 0], [1, 0.6]]);
  return context.canvas;
}
