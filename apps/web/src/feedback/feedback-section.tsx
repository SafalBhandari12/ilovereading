import { Section } from '../settings-view/section';
import { texts } from './texts';

/** The way to the form, for the settings page. */
export default function FeedbackSection() {
  return (
    <Section id="feedback" title={texts.title}>
      <p>{texts.sectionIntro}</p>
      <div className="controls"><a className="button" href="#feedback">{texts.open}</a></div>
      <p className="settings-muted">{texts.noAnalytics}</p>
    </Section>
  );
}
