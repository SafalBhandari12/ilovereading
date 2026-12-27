import { useEffect, useId, useRef } from 'react';
import type { FormEvent } from 'react';

/** The password goes to PDF.js and nowhere else. The field is emptied as soon as it was read. */
export function PasswordForm({ name, isWrong, isStored, onPassword, onCancel }: {
  name: string;
  isWrong: boolean;
  isStored: boolean;
  onPassword: (password: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Another view may be in use while the book opens.
    if (input.current?.checkVisibility()) input.current.focus();
  }, [isWrong]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = input.current;
    if (!field?.value) return;
    const password = field.value;
    field.value = '';
    onPassword(password);
  }

  return (
    <form className="reflow-password" aria-labelledby={`${id}-title`} onSubmit={submit}>
      <h3 id={`${id}-title`}>{name} needs a password</h3>
      <label htmlFor={`${id}-input`}>Password of this PDF</label>
      <input
        ref={input} id={`${id}-input`} type="password" autoComplete="off" required
        aria-invalid={isWrong || undefined} aria-describedby={`${isWrong ? `${id}-wrong ` : ''}${id}-hint`}
      />
      {isWrong && <p id={`${id}-wrong`} role="alert">That is not the password of this PDF. Try again.</p>}
      <p id={`${id}-hint`} className="reflow-hint">
        The password is used on this device only and is never stored, so you are asked again the next time you open this book.
        {isStored && ' The text prepared from it is stored without a password, like that of your other books.'}
      </p>
      <div className="controls">
        <button type="submit" className="primary">Open</button>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
