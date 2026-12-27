import { ActionButton } from '../action-button';
import { icons } from './icons';
import { nextZoom, zoomSteps } from './layout';
import type { ViewZoom } from './layout';
import { texts } from './texts';
import type { OriginalLayout } from './types';
import type { ViewState } from './use-viewport';

const fits = ['auto', 'width', 'page'] as const;
const layouts = ['scroll', 'single', 'double'] as const;

/** `zoomNow` is what the page has now, as a share of its real size. */
export function ViewTools({ view, zoomNow, hasThumbnails, onThumbnails, onZoom, onRotate, onLayout }: {
  view: ViewState;
  zoomNow: number;
  hasThumbnails: boolean;
  onThumbnails: () => void;
  onZoom: (zoom: ViewZoom) => void;
  onRotate: () => void;
  onLayout: (layout: OriginalLayout) => void;
}) {
  const isFit = typeof view.zoom === 'string' && view.zoom !== 'large';
  const isStep = zoomSteps.some((step) => Math.abs(step - zoomNow) < 0.005);
  return (
    <div className="original-tools" role="group" aria-label={texts.tools}>
      <button type="button" className="original-tool" aria-label={texts.thumbnails} title={texts.thumbnails} aria-expanded={hasThumbnails} onClick={onThumbnails}>
        {icons.thumbnails}
      </button>
      <div className="original-zoom">
        <ActionButton
          className="original-tool" aria-label={texts.zoomOut} title={`${texts.zoomOut} (-)`} aria-keyshortcuts="-"
          disabled={nextZoom(zoomNow, -1) === zoomNow} onClick={() => onZoom(nextZoom(zoomNow, -1))}
        >
          {icons.minus}
        </ActionButton>
        <select
          aria-label={texts.zoom} value={isFit ? view.zoom : isStep ? zoomSteps.find((step) => Math.abs(step - zoomNow) < 0.005) : 'other'}
          onChange={({ target: { value } }) => onZoom(fits.find((fit) => fit === value) ?? Number(value))}
        >
          {fits.map((fit) => <option key={fit} value={fit}>{texts.zooms[fit]}</option>)}
          {!isFit && !isStep && <option value="other" disabled>{texts.percent(zoomNow)}</option>}
          {zoomSteps.map((step) => <option key={step} value={step}>{texts.percent(step)}</option>)}
        </select>
        <ActionButton
          className="original-tool" aria-label={texts.zoomIn} title={`${texts.zoomIn} (+)`} aria-keyshortcuts="+"
          disabled={nextZoom(zoomNow, 1) === zoomNow} onClick={() => onZoom(nextZoom(zoomNow, 1))}
        >
          {icons.plus}
        </ActionButton>
      </div>
      <button type="button" className="original-tool" aria-label={texts.rotate} title={texts.rotate} onClick={onRotate}>{icons.rotate}</button>
      <select aria-label={texts.layout} value={view.layout} onChange={({ target: { value } }) => onLayout(value as OriginalLayout)}>
        {layouts.map((layout) => <option key={layout} value={layout}>{texts.layouts[layout]}</option>)}
      </select>
    </div>
  );
}
