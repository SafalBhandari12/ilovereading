import { useState } from 'react';
import { texts } from './texts';

const words = texts.progress;
const pageCount = 240;

export function ProgressDemo() {
  const [page, setPage] = useState(87);
  const share = Math.round((page / pageCount) * 100);
  return (
    <div className="tour-progress">
      <span className="tour-spine" aria-hidden="true"><span style={{ blockSize: `${share}%` }} /></span>
      <div>
        <p><strong>{words.read(share)}</strong> {words.page(page, pageCount)}</p>
        <label className="tour-range">{words.place}
          <input type="range" min={1} max={pageCount} value={page} aria-valuetext={words.page(page, pageCount)} onChange={(event) => setPage(event.currentTarget.valueAsNumber)} />
        </label>
      </div>
    </div>
  );
}
