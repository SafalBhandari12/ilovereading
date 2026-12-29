import { setPreparation, useBackground } from './background-work';
import { sayFailure } from './notice';
import { texts } from './texts';

/** Switches the background preparation of texts. Shown in the library and in the settings. */
export function PreparationSetting() {
  const { isOn, isRead } = useBackground();
  // A box that shows another choice than the stored one would be believed.
  if (!isRead) return null;
  return (
    <div className="library-setting">
      <label>
        <input
          type="checkbox" checked={isOn}
          onChange={(event) => { setPreparation(event.currentTarget.checked).catch((error: unknown) => sayFailure(error, '')); }}
        />
        <span>{texts.preparation}</span>
      </label>
      <p>{texts.preparationHint}</p>
    </div>
  );
}
