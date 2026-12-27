import { useState } from 'react';
import { texts } from './texts';
import { TourButton } from './tour-button';
import { saveTour, useTourState } from './tour-state';
import './tour-invite.css';

/**
 * Offers the tour until it was started or declined. The tour never opens by itself. Has to stay in
 * the page while books are added, because the tour is open inside of it then.
 */
export default function TourInvite() {
  const state = useTourState();
  const [wasShown, setWasShown] = useState(false);
  if (!state || (state.status !== 'new' && !wasShown)) return null;
  const isOffered = state.status === 'new';
  if (isOffered && !wasShown) setWasShown(true);
  return (
    <aside className="tour-invite" aria-labelledby="tour-invite" data-past={isOffered ? undefined : ''}>
      <div>
        <h3 id="tour-invite">{texts.inviteTitle}</h3>
        <p>{texts.inviteText}</p>
      </div>
      <div className="controls">
        <TourButton start={texts.start} />
        <button type="button" className="tour-invite-no" onClick={() => saveTour({ status: 'left', step: 0 })}>{texts.notNow}</button>
      </div>
    </aside>
  );
}
