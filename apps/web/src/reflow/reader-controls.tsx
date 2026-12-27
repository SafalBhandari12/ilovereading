import { createContext, useContext, useId } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { ActionButton } from '../action-button';
import { appearanceTexts as texts } from './appearance-texts';
import { easyFont } from './font-check';
import { contrast, readableContrast } from './paper-colours';
import {
  alignments, controlModes, defaultSettings, families, fontStack, layouts, leadings, marginSizes, pageWidths, paragraphStyles, sizes, tones,
  trackings, turnSpeeds, turnStyles,
} from './settings';
import type { ReaderSettings } from './settings';
import type { SettingsChange } from './settings-store';

type Option<Value> = { value: Value; label: string; disabled?: boolean; style?: CSSProperties; sample?: string };

function Choice<Value extends string | number>({ label, value, options, look = 'row', onChange }: {
  label: string;
  value: Value;
  options: readonly Option<Value>[];
  look?: 'row' | 'swatches' | 'fonts';
  onChange: (value: Value) => void;
}) {
  const name = useId();
  return (
    <fieldset className="reflow-choice" data-look={look}>
      <legend>{label}</legend>
      <div>
        {options.map((option) => (
          <label key={option.value} data-disabled={option.disabled || undefined}>
            <input
              type="radio" name={name} checked={option.value === value} disabled={option.disabled ?? false}
              onChange={() => onChange(option.value)}
            />
            <span style={option.style} data-value={option.value}>
              {option.sample && <span className="reader-sample" aria-hidden="true">{option.sample}</span>}
              {option.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const named = <Value extends string>(values: readonly Value[], names: Record<Value, string>) => values.map((value) => ({ value, label: names[value] }));

function Toggle({ label, hint, isOn, isDisabled = false, onChange }: {
  label: string; hint?: string; isOn: boolean; isDisabled?: boolean; onChange: (isOn: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="reader-toggle">
      <label>
        <span>{label}</span>
        <input
          type="checkbox" role="switch" checked={isOn} disabled={isDisabled} aria-describedby={hint ? id : undefined}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
      </label>
      {hint && <p id={id} className="reflow-hint">{hint}</p>}
    </div>
  );
}

/** The level below the title around the groups, which is another one on the settings page. */
const GroupHeading = createContext<'h3' | 'h4'>('h4');

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  const Heading = useContext(GroupHeading);
  return <section className="reader-group" aria-labelledby={id}><Heading id={id}>{title}</Heading>{children}</section>;
}

/** The reader's own two colours, with a word about how well they can be read. */
function OwnColours({ paper, ink, onChange }: { paper: string; ink: string; onChange: (change: SettingsChange) => void }) {
  const ratio = contrast(paper, ink);
  // Rounded down, so that 4.46 is never shown as enough.
  const shown = (Math.floor(ratio * 10) / 10).toFixed(1);
  const isReadable = ratio >= readableContrast;
  return (
    <div className="reader-colours">
      <label><input type="color" value={paper} onChange={(event) => onChange({ customPaper: event.currentTarget.value })} />{texts.paperColour}</label>
      <label><input type="color" value={ink} onChange={(event) => onChange({ customInk: event.currentTarget.value })} />{texts.textColour}</label>
      <p role="status" className="reflow-hint" data-kind={isReadable ? undefined : 'warning'}>
        {isReadable ? texts.goodContrast(shown) : texts.poorContrast(shown)}
      </p>
      {!isReadable && (
        <button type="button" onClick={() => onChange({ customPaper: defaultSettings.customPaper, customInk: defaultSettings.customInk })}>
          {texts.resetColours}
        </button>
      )}
    </div>
  );
}

export type AppearanceProps = {
  settings: ReaderSettings;
  onChange: (change: SettingsChange) => void;
  onReset: () => void;
  /** Whether this book has settings of its own. Leave both out where no book is open. */
  isOwn?: boolean;
  onOwn?: ((isOwn: boolean) => void) | null;
  prefersReducedMotion: boolean;
  hasForcedColors: boolean;
  /** Without an open book nobody knows, and the choice stays free. */
  roomForTwo?: boolean;
  groupHeading?: 'h3' | 'h4';
};

/** How the text, the paper and the page turn look. Also used on the settings page, where it is about all books. */
export function Appearance({
  settings, onChange, onReset, isOwn = false, onOwn = null, prefersReducedMotion, hasForcedColors, roomForTwo = true, groupHeading = 'h4',
}: AppearanceProps) {
  const step = sizes.findIndex((size) => size === settings.size);
  const resize = (offset: number) => {
    const size = sizes[step + offset];
    if (size !== undefined) onChange({ size });
  };
  const easy = easyFont();
  const fonts = families.filter((family) => family !== 'easy' || easy !== null || settings.family === 'easy');
  const hasTurns = settings.layout !== 'scroll' && !prefersReducedMotion;
  return (
    <GroupHeading value={groupHeading}>
    <div className="reader-appearance">
      {onOwn && <Toggle label={texts.scope} hint={isOwn ? texts.scopeHint : texts.scopeOffHint} isOn={isOwn} onChange={onOwn} />}

      <Group title={texts.text}>
        <div className="reflow-size" role="group" aria-label={texts.size}>
          <span>{texts.size}</span>
          <ActionButton aria-label={texts.smaller} disabled={step <= 0} onClick={() => resize(-1)}><span aria-hidden="true" data-small>A</span></ActionButton>
          <output aria-live="polite">{settings.size}</output>
          <ActionButton aria-label={texts.larger} disabled={step >= sizes.length - 1} onClick={() => resize(1)}><span aria-hidden="true">A</span></ActionButton>
        </div>
        <Choice
          label={texts.font} value={settings.family} look="fonts"
          options={fonts.map((value) => ({ value, label: texts.fonts[value], sample: 'Aa', style: { fontFamily: fontStack(value) } }))}
          onChange={(family) => onChange({ family })}
        />
        {settings.family === 'easy' && easy && <p className="reflow-hint">{texts.fontUsed(easy)}</p>}
        <Choice
          label={texts.leading} value={settings.leading}
          options={leadings.map((value, index) => ({ value: value as number, label: texts.leadings[index]! }))} onChange={(leading) => onChange({ leading })}
        />
        <Choice
          label={texts.tracking} value={settings.tracking}
          options={trackings.map((value, index) => ({ value: value as number, label: texts.trackings[index]! }))} onChange={(tracking) => onChange({ tracking })}
        />
        <Choice
          label={texts.paragraphs} value={settings.paragraphs} options={named(paragraphStyles, texts.paragraphStyles)}
          onChange={(paragraphs) => onChange({ paragraphs })}
        />
        <Choice label={texts.align} value={settings.align} options={named(alignments, texts.alignments)} onChange={(align) => onChange({ align })} />
      </Group>

      <Group title={texts.page}>
        <Choice
          label={texts.paper} value={settings.tone} look="swatches" onChange={(tone) => onChange({ tone })}
          options={tones.map((value) => ({
            value, label: texts.tones[value], sample: 'Aa',
            ...(value === 'custom' && { style: { '--own-paper': settings.customPaper, '--own-ink': settings.customInk } as CSSProperties }),
          }))}
        />
        {hasForcedColors && <p className="reflow-hint">{texts.forcedColours}</p>}
        {settings.tone === 'custom' && <OwnColours paper={settings.customPaper} ink={settings.customInk} onChange={onChange} />}
        <Toggle label={texts.texture} isOn={settings.texture} onChange={(texture) => onChange({ texture })} />
        <Choice
          label={texts.layout} value={settings.layout} onChange={(layout) => onChange({ layout })}
          options={named(layouts, texts.layouts).map((option) => ({ ...option, disabled: option.value === 'two' && !roomForTwo }))}
        />
        {!roomForTwo && <p className="reflow-hint">{texts.noRoomForTwo}</p>}
        <Choice label={texts.margins} value={settings.margins} options={named(marginSizes, texts.marginSizes)} onChange={(margins) => onChange({ margins })} />
        <Choice label={texts.pageWidth} value={settings.pageWidth} options={named(pageWidths, texts.pageWidths)} onChange={(pageWidth) => onChange({ pageWidth })} />
      </Group>

      <Group title={texts.turning}>
        <Choice
          label={texts.turn} value={prefersReducedMotion ? 'none' : settings.turn} onChange={(turn) => onChange({ turn })}
          options={named(turnStyles, texts.turns).map((option) => ({ ...option, disabled: prefersReducedMotion && option.value !== 'none' }))}
        />
        {prefersReducedMotion && <p className="reflow-hint">{texts.reducedMotion}</p>}
        {hasTurns && settings.turn !== 'none' && (
          <Choice label={texts.speed} value={settings.turnSpeed} options={named(turnSpeeds, texts.speeds)} onChange={(turnSpeed) => onChange({ turnSpeed })} />
        )}
        <Toggle label={texts.sound} isOn={settings.turnSound} onChange={(turnSound) => onChange({ turnSound })} />
        {settings.layout === 'scroll' && <p className="reflow-hint">{texts.scrollHasNoTurn}</p>}
      </Group>

      <Group title={texts.controls}>
        <Choice
          label={texts.controls} value={settings.controls} options={named(controlModes, texts.controlModes)} onChange={(controls) => onChange({ controls })}
        />
        {settings.controls === 'auto' && <p className="reflow-hint">{texts.autoHint}</p>}
      </Group>

      <button type="button" className="reader-reset" onClick={onReset}>{isOwn ? texts.resetBook : texts.reset}</button>
    </div>
    </GroupHeading>
  );
}
