import { useEffect, useId, useRef, useState } from 'react';
import type { ComponentType } from 'react';
import { Icon } from '../shell/icons';
import { AddDemo } from './add-demo';
import { LooksDemo } from './looks-demo';
import { MarksDemo } from './marks-demo';
import { OfflineDemo } from './offline-demo';
import { ProgressDemo } from './progress-demo';
import { SearchDemo } from './search-demo';
import { texts } from './texts';
import { saveTour } from './tour-state';
import { ViewsDemo } from './views-demo';
import { WelcomeDemo } from './welcome-demo';
import './tour.css';

const steps: readonly { text: { title: string; text: string[] }; link?: { href: string; label: string }; Demo: ComponentType }[] = [
  { text: texts.welcome, Demo: WelcomeDemo },
  { text: texts.offline, Demo: OfflineDemo, link: { href: '#settings/offline', label: texts.offline.link } },
  { text: texts.add, Demo: AddDemo },
  { text: texts.views, Demo: ViewsDemo },
  { text: texts.looks, Demo: LooksDemo },
  { text: texts.marks, Demo: MarksDemo },
  { text: texts.search, Demo: SearchDemo },
  { text: texts.progress, Demo: ProgressDemo, link: { href: '#settings/backup', label: texts.progress.backup } },
];

export default function Tour({ firstStep, onClose }: { firstStep: number; onClose: () => void }) {
  const [step, setStep] = useState(Math.min(firstStep, steps.length - 1));
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const { text, link, Demo } = steps[step]!;
  const isLast = step === steps.length - 1;

  useEffect(() => {
    const element = dialog.current;
    const before = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (before instanceof HTMLElement && before.isConnected && document.activeElement === document.body) before.focus();
    };
  }, []);

  // Also at the start, so that a screen reader begins with the first step and not with a button.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    dialog.current?.querySelector('.tour-body')?.scrollTo(0, 0);
  }, [step]);

  const leave = () => {
    saveTour({ status: 'left', step });
    onClose();
  };
  const goOn = () => {
    if (!isLast) return setStep(step + 1);
    saveTour({ status: 'done', step: 0 });
    onClose();
  };

  return (
    <dialog ref={dialog} className="tour" aria-label={texts.title} onCancel={(event) => { event.preventDefault(); leave(); }}>
      <header>
        <p>{texts.step(step + 1, steps.length)}</p>
        <span className="tour-steps" aria-hidden="true">{steps.map((_, index) => <span key={index} data-done={index <= step ? '' : undefined} />)}</span>
        <button type="button" className="tour-close" aria-label={texts.close} onClick={leave}><Icon name="close" /></button>
      </header>
      <div className="tour-body" key={step}>
        <div className="tour-words">
          <h2 ref={heading} id={`${id}-title`} tabIndex={-1}><span className="visually-hidden">{`${texts.step(step + 1, steps.length)}: `}</span>{text.title}</h2>
          {text.text.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
          {link && <p><a href={link.href} onClick={leave}>{link.label}</a></p>}
        </div>
        <div className="tour-demo" role="group" aria-label={texts.tryIt}><Demo /></div>
      </div>
      <footer>
        {!isLast && <button type="button" className="tour-skip" onClick={leave}>{texts.skip}</button>}
        {step > 0 && <button type="button" onClick={() => setStep(step - 1)}>{texts.back}</button>}
        <button type="button" className="primary" onClick={goOn}>{isLast ? texts.finish : texts.next}</button>
      </footer>
    </dialog>
  );
}
