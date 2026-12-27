import { useId } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { Icon } from '../shell/icons';
import { maxQueryLength } from './query';
import { texts } from './texts';

export function SearchField({ label, value, onChange, onKeyDown, inputRef, describedBy }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
  describedBy?: string | undefined;
}) {
  const id = useId();
  return (
    <div className="search-field">
      <label htmlFor={id} className="visually-hidden">{label}</label>
      <Icon name="search" />
      {/* Spell checkers and autofill of a browser can send or keep what is typed. */}
      <input
        ref={inputRef} id={id} type="search" value={value} placeholder={texts.placeholder} aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)} onKeyDown={onKeyDown}
        autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" maxLength={maxQueryLength}
      />
    </div>
  );
}
