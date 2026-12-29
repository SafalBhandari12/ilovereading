import type { RefObject } from 'react';
import { ActionButton } from '../action-button';
import type { ReadingMode } from '../storage/reading';
import { Icon } from './reader-icons';
import type { IconName } from './reader-icons';
import { readerTexts as texts } from './reader-texts';

export type ToolName = 'contents' | 'search' | 'notes' | 'appearance' | 'scene' | 'about';
export type PanelName = ToolName | 'note' | 'define' | 'correct';

export type Tool = { name: ToolName; label: string; short: string; hasNews?: boolean };

function IconButton({ icon, label, isFilled = false, ...props }: {
  icon: IconName; label: string; isFilled?: boolean; onClick: () => void; 'aria-pressed'?: boolean; disabled?: boolean;
}) {
  return (
    <ActionButton className="reader-button" aria-label={label} title={label} {...props}>
      <Icon name={icon} isFilled={isFilled} />
    </ActionButton>
  );
}

/** The bar at the top. On a phone its tools stand at the lower edge, where a thumb reaches them. */
export function ReaderToolbar({ title, onBack, mode, isTextReady, onMode, tools, panel, onPanel, buttons, bookmark, fullscreen }: {
  title: string;
  onBack: () => void;
  /** Null while there is nothing to switch. */
  mode: ReadingMode | null;
  isTextReady: boolean;
  onMode: (mode: ReadingMode) => void;
  tools: readonly Tool[];
  panel: PanelName | null;
  onPanel: (name: ToolName) => void;
  /** The focus goes back to them when their panel closes. */
  buttons: RefObject<Partial<Record<PanelName, HTMLButtonElement | null>>>;
  bookmark: { isSet: boolean; onToggle: () => void } | null;
  fullscreen: { isOn: boolean; onToggle: () => void } | null;
}) {
  return (
    <div className="reader-bar">
      <header className="reader-top">
        <IconButton icon="back" label={texts.toLibrary} onClick={onBack} />
        <h2 className="reader-title" title={title}>{title}</h2>
        {mode && (
          <div className="reader-switch" role="group" aria-label={texts.bookView}>
            <button type="button" aria-pressed={mode === 'original'} onClick={() => onMode('original')}>{texts.original}</button>
            <ActionButton
              aria-pressed={mode === 'text'} disabled={!isTextReady} title={isTextReady ? undefined : texts.bookNotReady}
              onClick={() => onMode('text')}
            >
              {texts.book}
            </ActionButton>
          </div>
        )}
        {bookmark && (
          <IconButton
            icon="bookmark" isFilled={bookmark.isSet} aria-pressed={bookmark.isSet}
            label={bookmark.isSet ? texts.removeBookmark : texts.addBookmark} onClick={bookmark.onToggle}
          />
        )}
        {fullscreen && (
          <IconButton
            icon={fullscreen.isOn ? 'window' : 'fullscreen'} aria-pressed={fullscreen.isOn}
            label={fullscreen.isOn ? texts.leaveFullscreen : texts.fullscreen} onClick={fullscreen.onToggle}
          />
        )}
      </header>
      {tools.length > 0 && (
        <nav className="reader-tools" aria-label={texts.tools}>
          {tools.map(({ name, label, short, hasNews }) => (
            <button
              key={name} type="button" className="reader-tool" aria-label={label} title={label} aria-expanded={panel === name}
              data-news={hasNews || undefined} ref={(element) => { buttons.current[name] = element; }} onClick={() => onPanel(name)}
            >
              <Icon name={name} />
              <span aria-hidden="true">{short}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
