import { Appearance } from '../reflow/reader-controls';
import { useReaderSettings } from '../reflow/settings-store';
import '../reflow/reader-shell.css';
import { useMediaQuery } from './use-media-query';

/**
 * The settings of the reader for all books, stored by the reader in the preference 'reader'.
 * This is all that the settings page knows about them: null stands for no particular book.
 */
export default function ReadingDefaults() {
  const control = useReaderSettings(null);
  const prefersReducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const hasForcedColors = useMediaQuery('(forced-colors: active)');
  if (!control) return <div className="settings-reading" aria-busy="true" />;
  return (
    <div className="settings-reading">
      {control.problem && <p role="alert">{control.problem}</p>}
      <Appearance
        settings={control.settings} onChange={control.onChange} onReset={control.onReset}
        prefersReducedMotion={prefersReducedMotion} hasForcedColors={hasForcedColors} groupHeading="h3"
      />
    </div>
  );
}
