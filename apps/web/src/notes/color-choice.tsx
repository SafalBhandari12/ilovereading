import type { HighlightColor } from '../storage/reading';
import { highlightColors } from './note-items';
import { texts } from './texts';

/** The colours of a highlight, each with its name. */
export function ColorChoice({ name, value, onChange }: { name: string; value: HighlightColor; onChange: (color: HighlightColor) => void }) {
  return (
    <fieldset className="notes-colors">
      <legend>{texts.color}</legend>
      {highlightColors.map((color) => (
        <label key={color}>
          <input type="radio" name={name} value={color} checked={color === value} onChange={() => onChange(color)} />
          <span className="notes-swatch" data-color={color} aria-hidden="true" />
          {texts.colors[color]}
        </label>
      ))}
    </fieldset>
  );
}
