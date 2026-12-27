import { Icon } from '../shell/icons';
import type { IconName } from '../shell/icons';
import { texts } from './texts';

const icons: readonly IconName[] = ['library', 'notes', 'search', 'stats'];

/** A picture, not a control: everything lies inside the frame of the device. */
export function WelcomeDemo() {
  const { device, parts, picture } = texts.welcome;
  return (
    <div className="tour-device" role="img" aria-label={picture}>
      <div>
        {parts.map((part, index) => <span key={part}><Icon name={icons[index]!} />{part}</span>)}
      </div>
      <p><Icon name="lock" />{device}</p>
    </div>
  );
}
