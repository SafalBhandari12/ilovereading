import { useTheme } from '../theme';
import type { ThemeChoice } from '../theme';
import { Section } from './section';
import { texts } from './texts';

const choices: readonly ThemeChoice[] = ['system', 'light', 'dark'];

export function AppearanceSection() {
  const { choice, setChoice } = useTheme();
  return (
    <Section id="appearance" title={texts.appearance}>
      <fieldset className="settings-themes">
        <legend>{texts.theme}</legend>
        <div>
          {choices.map((value) => (
            <label key={value}>
              <input type="radio" name="theme" checked={choice === value} onChange={() => setChoice(value)} />
              <span className="settings-theme" data-look={value} aria-hidden="true"><span /><span /></span>
              <span>{texts.themes[value]}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="settings-muted">{texts.themeHint}</p>
    </Section>
  );
}
