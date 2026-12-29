import { useId } from 'react';
import { highlightColors, noFilter, noteKinds } from './note-items';
import type { NoteFilter } from './note-items';
import { texts } from './texts';

type Option = { value: string; label: string };

/** Filters stand in one row, and under each other where there is no room. */
export function NoteFilters({ filter, books, shown, total, onChange }: {
  filter: NoteFilter;
  /** Only in the view of all books. */
  books?: readonly { id: string; title: string }[];
  shown: number; total: number;
  onChange: (filter: NoteFilter) => void;
}) {
  const id = useId();
  const set = (change: Partial<NoteFilter>) => onChange({ ...filter, ...change });
  const isFiltered = filter.bookId !== null || filter.kind !== null || filter.color !== null || filter.text.trim() !== '';
  return (
    <div className="notes-filters" role="search" aria-label={texts.filters}>
      <div className="notes-search">
        <label htmlFor={`${id}-text`}>{books ? texts.search : texts.searchBook}</label>
        <input id={`${id}-text`} type="search" value={filter.text} autoComplete="off" onChange={(event) => set({ text: event.target.value })} />
      </div>
      {books && (
        <Choice
          className="notes-book" label={texts.book} all={texts.allBooks} value={filter.bookId} options={books.map(({ id: value, title }) => ({ value, label: title }))}
          onChange={(bookId) => set({ bookId })}
        />
      )}
      <Choice
        label={texts.kind} all={texts.allKinds} value={filter.kind} options={noteKinds.map((value) => ({ value, label: texts.kindsMany[value] }))}
        onChange={(kind) => set({ kind: noteKinds.find((value) => value === kind) ?? null })}
      />
      <Choice
        label={texts.color} all={texts.allColors} value={filter.color} options={highlightColors.map((value) => ({ value, label: texts.colors[value] }))}
        onChange={(color) => set({ color: highlightColors.find((value) => value === color) ?? null })}
      />
      <div className="notes-count">
        <p role="status">{shown === 0 && isFiltered ? texts.noMatch : texts.count(shown, total)}</p>
        {isFiltered && <button type="button" onClick={() => onChange(noFilter)}>{texts.clearFilters}</button>}
      </div>
    </div>
  );
}

function Choice({ className, label, all, value, options, onChange }: {
  className?: string; label: string; all: string; value: string | null; options: readonly Option[]; onChange: (value: string | null) => void;
}) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{all}</option>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  );
}
