import { useEffect, useState } from 'react';
import { formatBytes } from './format';
import './storage.css';
import { isKeptByBrowser, requestKeeping } from './persistence';

/** How much is stored, how much fits, and whether the browser may take it away. `revision` looks again. */
export function StorageUse({ revision }: { revision: number }) {
  const [estimate, setEstimate] = useState<StorageEstimate>();
  const [persistent, setPersistent] = useState<boolean>();
  const [refused, setRefused] = useState(false);

  useEffect(() => {
    let active = true;
    navigator.storage.estimate().then((value) => { if (active) setEstimate(value); }, () => undefined);
    void isKeptByBrowser().then((value) => { if (active) setPersistent(value); });
    return () => { active = false; };
  }, [revision]);

  async function requestPersistence() {
    const granted = await requestKeeping();
    setPersistent(granted);
    setRefused(!granted);
  }

  return (
    <section aria-labelledby="storage-use">
      <h3 id="storage-use">Storage on this device</h3>
      {estimate?.usage !== undefined && estimate.quota !== undefined && (
        <>
          <meter
            className="storage-meter" aria-label="Storage in use" min={0} max={estimate.quota} low={estimate.quota * .8}
            high={estimate.quota * .95} optimum={0} value={estimate.usage}
          />
          <p>
            This app uses about {formatBytes(estimate.usage)}, including files saved for offline use.
            The browser allows up to about {formatBytes(estimate.quota)}.
          </p>
        </>
      )}
      {persistent === true && (
        <p>The browser will keep stored books when the device runs low on space. Clearing site data still removes them.</p>
      )}
      {persistent === false && (
        <>
          <p>The browser may remove stored books when the device runs low on space. Keep your originals.</p>
          <button type="button" onClick={() => void requestPersistence()}>Ask the browser to keep books</button>
        </>
      )}
      <p role="status">{refused && 'The browser did not agree. Some browsers only allow this for installed or often used sites.'}</p>
    </section>
  );
}
