import { useEffect, useState } from 'react';
import { defaultIdleMinutes, idleChoices, readIdleMinutes, saveIdleMinutes } from './reading-time-setting';
import { texts } from './texts';

export function IdleSetting() {
  const [minutes, setMinutes] = useState(defaultIdleMinutes);
  const [message, setMessage] = useState('');
  useEffect(() => { readIdleMinutes().then(setMinutes, () => undefined); }, []);

  const change = async (next: number) => {
    setMessage('');
    try {
      await saveIdleMinutes(next);
      setMinutes(next);
      setMessage(texts.idleSaved);
    } catch {
      setMessage(texts.idleFailed);
    }
  };
  return (
    <div className="stats-setting">
      <label>
        {texts.idle}{' '}
        <select value={minutes} onChange={(event) => void change(Number(event.target.value))}>
          {idleChoices.map((choice) => <option key={choice} value={choice}>{texts.minutes(choice)}</option>)}
        </select>
      </label>
      <span role="status">{message}</span>
    </div>
  );
}
