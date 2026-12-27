import { useEffect, useState } from 'react';

/** Why the picture stands still, or null when it may move. */
export type Stillness = 'reduced-motion' | 'weak-device' | 'low-battery' | null;

type Battery = EventTarget & { charging: boolean; level: number };
type DeviceHints = Navigator & {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
  getBattery?: () => Promise<Battery>;
};

/** Only some browsers tell. Unknown values count as a capable device. */
export function isWeakDevice(device: DeviceHints) {
  return (device.deviceMemory ?? 8) <= 2 || (device.hardwareConcurrency || 8) <= 2 || device.connection?.saveData === true;
}

/** Watches what the device asks for. The user's own choice comes on top. */
export function useStillness(): Stillness {
  const [reduces, setReduces] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [isLow, setIsLow] = useState(false);
  const [isWeak] = useState(() => isWeakDevice(navigator));

  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduces(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    let battery: Battery | undefined;
    let isGone = false;
    const update = () => { if (battery) setIsLow(!battery.charging && battery.level <= 0.2); };
    (navigator as DeviceHints).getBattery?.().then((found) => {
      if (isGone) return;
      battery = found;
      update();
      battery.addEventListener('levelchange', update);
      battery.addEventListener('chargingchange', update);
    }).catch(() => undefined);
    return () => {
      isGone = true;
      battery?.removeEventListener('levelchange', update);
      battery?.removeEventListener('chargingchange', update);
    };
  }, []);

  if (reduces) return 'reduced-motion';
  if (isWeak) return 'weak-device';
  return isLow ? 'low-battery' : null;
}
