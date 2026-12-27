import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { ActionButton } from '../action-button';
import { icons } from './icons';
import { texts } from './texts';

/** `pages` are the pages shown together, zero-based. */
export function PageBar({ pages, total, returnTo, onTurn, onGoTo, onReturn }: {
  pages: readonly number[];
  total: number;
  /** The page a link was followed from. */
  returnTo: number | null;
  onTurn: (direction: 1 | -1) => void;
  onGoTo: (pageIndex: number) => void;
  onReturn: () => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  const [isChanged, setIsChanged] = useState(false);
  const first = pages[0]!;

  // While somebody types a number the pages may go on moving.
  useEffect(() => { if (field.current && !isChanged) field.current.value = String(first + 1); }, [first, isChanged]);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsChanged(false);
    onGoTo(Number(field.current?.value) - 1);
  }

  return (
    <footer className="original-bar">
      <ActionButton className="original-turn" disabled={first === 0} onClick={() => onTurn(-1)}>
        {icons.previous}<span>{texts.previous}</span>
      </ActionButton>
      <div className="original-place">
        <p role="status" className="original-hidden">{texts.status(pages.map((page) => page + 1), total)}</p>
        <form onSubmit={onSubmit}>
          <label>
            {texts.pageField}
            <input
              ref={field} name="page" type="number" inputMode="numeric" min={1} max={total} required defaultValue={first + 1}
              onInput={() => setIsChanged(true)}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || !isChanged) return;
                event.preventDefault();
                setIsChanged(false);
              }}
            />
          </label>
          <span aria-hidden="true">{texts.ofPages(total)}</span>
          {isChanged && <button type="submit">{texts.go}</button>}
        </form>
        {returnTo !== null && !isChanged && <button type="button" onClick={onReturn}>{texts.back(returnTo + 1)}</button>}
      </div>
      <ActionButton className="original-turn" disabled={pages.at(-1)! >= total - 1} onClick={() => onTurn(1)}>
        <span>{texts.next}</span>{icons.next}
      </ActionButton>
    </footer>
  );
}
