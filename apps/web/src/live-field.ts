import { useState } from 'react';

const asItIs = (value: string) => value;

/**
 * One field of a stored record in a form. Until the reader changes it, it shows what is stored, also when
 * another tab saves something new. What the reader wrote stays, and `isOther` says that the stored field
 * was changed as well. Save only fields with `isChanged`. `clean` is what saving does to the text, and
 * `before` is what the reader wrote in an earlier form.
 */
export function useLiveField<T extends string>(live: T, clean: (value: T) => string = asItIs, before: { base: T; text: T } | null = null) {
  const [field, setField] = useState({ base: before?.base ?? live, value: before?.text ?? live });
  const isSame = (a: T, b: T) => a === b || clean(a) === clean(b);
  let { base, value } = field;
  if (live !== base && (isSame(value, base) || isSame(value, live))) {
    [base, value] = [live, live];
    setField({ base, value });
  }
  return {
    value, base,
    isChanged: !isSame(value, base),
    isOther: live !== base,
    set: (next: T) => setField((before) => ({ ...before, value: next })),
    /** Goes on from what is stored now, or from an older `from` that the reader began with. */
    begin: (next: T, from: T = live) => setField({ base: from, value: next }),
  };
}
