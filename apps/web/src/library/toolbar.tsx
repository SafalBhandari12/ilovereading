import { useId } from 'react';
import type { ReactNode, Ref } from 'react';
import { Icon } from '../shell/icons';
import type { Collection, Tag } from '../storage/library-records';
import { sortOrders } from './find-books';
import type { Filters, SortOrder } from './find-books';
import { texts } from './texts';
import { changeFilters, changeView } from './view-settings';
import type { ViewSettings } from './view-settings';

const statusChoices: { value: Filters['status']; label: string }[] = [
  { value: 'all', label: texts.all },
  { value: 'reading', label: texts.status.reading },
  { value: 'unread', label: texts.status.unread },
  { value: 'finished', label: texts.status.finished },
  { value: 'favorites', label: texts.favorites },
];

function Choice<T extends string>({ label, value, onChange, children }: {
  label: string;
  value: T;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="library-choice">
      <span className="visually-hidden">{label}</span>
      <select value={value} onChange={(event) => onChange(event.currentTarget.value)}>{children}</select>
    </label>
  );
}

/** Finding, filtering and sorting. */
export function Toolbar({ settings: { view, order, filters }, collections, tags, onOrganise, onSelect, selectButton }: {
  settings: ViewSettings;
  collections: readonly Collection[];
  tags: readonly Tag[];
  onOrganise: () => void;
  onSelect: () => void;
  selectButton: Ref<HTMLButtonElement>;
}) {
  const name = useId();
  return (
    <div className="library-tools">
      <div>
        <div className="library-search" role="search">
          <Icon name="search" />
          <input
            type="search" aria-label={texts.search} placeholder={texts.searchPlaceholder} value={filters.query}
            onChange={(event) => changeFilters({ query: event.currentTarget.value })}
          />
        </div>
        <div className="library-choices">
          <Choice label={texts.sort} value={order} onChange={(value) => changeView({ order: value as SortOrder })}>
            {sortOrders.map((value) => <option key={value} value={value}>{texts.order[value]}</option>)}
          </Choice>
          <fieldset className="library-switch">
            <legend className="visually-hidden">{texts.view}</legend>
            {(['grid', 'list'] as const).map((value) => (
              <label key={value} title={texts[value]}>
                <input type="radio" name={`${name}-view`} aria-label={texts[value]} checked={view === value} onChange={() => changeView({ view: value })} />
                <Icon name={value} />
              </label>
            ))}
          </fieldset>
          <button type="button" onClick={onOrganise} aria-label={texts.organise} title={texts.organise} className="library-square"><Icon name="folder" /></button>
          <button ref={selectButton} type="button" onClick={onSelect}>{texts.select}</button>
        </div>
      </div>
      <div>
        <fieldset className="library-chips">
          <legend className="visually-hidden">{texts.showBooks}</legend>
          {statusChoices.map(({ value, label }) => (
            <label key={value}>
              <input type="radio" name={`${name}-status`} checked={filters.status === value} onChange={() => changeFilters({ status: value })} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        {collections.length + tags.length > 0 && (
          <div className="library-choices">
            {collections.length > 0 && (
              <Choice label={texts.collection} value={filters.collectionId ?? ''} onChange={(id) => changeFilters({ collectionId: id || null })}>
                <option value="">{texts.allCollections}</option>
                {collections.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              </Choice>
            )}
            {tags.length > 0 && (
              <Choice label={texts.tag} value={filters.tagId ?? ''} onChange={(id) => changeFilters({ tagId: id || null })}>
                <option value="">{texts.allTags}</option>
                {tags.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
              </Choice>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
