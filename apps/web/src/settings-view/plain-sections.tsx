import { useEffect, useRef, useState } from 'react';
import { OnlineLookupSetting } from '../dictionary/pack-list';
import { packs } from '../dictionary/packs';
import { thisVersion } from '../offline/this-version';
import { TourButton } from '../onboarding/tour-button';
import { writeReport } from './diagnostics';
import { Section } from './section';
import { texts } from './texts';
import { useMediaQuery } from './use-media-query';

const list = (items: readonly string[]) => <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>;

export function PrivacySection() {
  return (
    <Section id="privacy" title={texts.privacy}>
      <p>{texts.privacyNone}</p>
      <h3>{texts.privacyStays}</h3>
      {list(texts.privacyStaysList)}
      <h3>{texts.privacyAsks}</h3>
      {list(texts.privacyAsksList)}
      <OnlineLookupSetting />
      <p>{texts.privacyHost}</p>
      <p>{texts.privacyShared}</p>
      <p><a href="/privacy">{texts.privacyPage}</a></p>
    </Section>
  );
}

export function AccessibilitySection() {
  const asked = [
    { label: texts.motion, isAsked: useMediaQuery('(prefers-reduced-motion: reduce)') },
    { label: texts.contrast, isAsked: useMediaQuery('(prefers-contrast: more)') },
    { label: texts.forced, isAsked: useMediaQuery('(forced-colors: active)') },
  ];
  return (
    <Section id="accessibility" title={texts.accessibility}>
      <p>{texts.accessibilityText}</p>
      <dl>
        {asked.map(({ label, isAsked }) => (
          <div key={label}><dt>{label}</dt><dd>{isAsked ? texts.isAsked : texts.isNotAsked}</dd></div>
        ))}
      </dl>
      <p>{texts.motionHint}</p>
      <p>{texts.accessibilityBook}</p>
    </Section>
  );
}

export function HelpSection() {
  return (
    <Section id="help" title={texts.help}>
      <p>{texts.helpText}</p>
      <div className="controls">
        <TourButton start={texts.replay} resume={texts.resume} />
        <a className="button" href="/help">{texts.helpPage}</a>
      </div>
    </Section>
  );
}

export function DiagnosticsSection() {
  const [report, setReport] = useState<string>();
  const [note, setNote] = useState('');
  const area = useRef<HTMLTextAreaElement>(null);
  // The button that was pressed is gone, and the facts are what it was pressed for.
  useEffect(() => { if (report) area.current?.focus(); }, [report]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(report!);
      setNote(texts.copied);
    } catch {
      area.current?.select();
      setNote(texts.notCopied);
    }
  }

  return (
    <Section id="diagnostics" title={texts.diagnostics}>
      <p>{texts.diagnosticsText}</p>
      <div className="controls">
        <a className="button" href="#device">{texts.checkDevice}</a>
        {!report && <button type="button" onClick={() => void writeReport().then(setReport)}>{texts.showReport}</button>}
        {report && <button type="button" className="primary" onClick={() => void copy()}>{texts.copy}</button>}
      </div>
      <p role="status">{note}</p>
      {/* Seen before it can be copied, so nobody passes on something they do not know. */}
      {report && <textarea ref={area} className="settings-report" aria-label={texts.report} readOnly rows={report.split('\n').length + 4} value={report} />}
    </Section>
  );
}

export function AboutSection() {
  return (
    <Section id="about" title={texts.about}>
      <p>{texts.aboutText}</p>
      <p className="settings-muted">{thisVersion ? texts.version(thisVersion.build) : texts.development}</p>
      <p>{texts.licencesText}</p>
      <ul>
        <li><a href="/licenses/THIRD-PARTY.txt">{texts.licences.app}</a></li>
        <li><a href="/licenses/ocr/NOTICE.txt">{texts.licences.ocr}</a></li>
        <li><a href={packs[0]!.licence.url}>{texts.licences.dictionary}</a></li>
        <li><a href="/licences">{texts.licences.page}</a></li>
      </ul>
    </Section>
  );
}
