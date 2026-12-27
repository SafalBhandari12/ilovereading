import { useState } from 'react';
import { Icon } from '../shell/icons';
import { Choice } from './choice';
import { passage, texts } from './texts';

export function OfflineDemo() {
  const [connection, setConnection] = useState<'on' | 'off'>('on');
  const words = texts.offline;
  return (
    <>
      <Choice label={words.connection} value={connection} onChange={setConnection} options={[{ value: 'on', label: words.on }, { value: 'off', label: words.off }]} />
      <div className="tour-screen" data-connection={connection}>
        <p role="status"><Icon name={connection === 'on' ? 'check' : 'warning'} />{connection === 'on' ? words.shown : words.shownOff}</p>
        <div className="tour-paper"><p>{passage.join(' ')}</p></div>
      </div>
    </>
  );
}
