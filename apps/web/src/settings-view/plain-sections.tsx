import { Section } from './section';
import { texts } from './texts';


export function DiagnosticsSection() {
  return (
    <Section id="diagnostics" title={texts.diagnostics}>
      <p>{texts.diagnosticsText}</p>
      <div className="controls">
        <a className="button" href="#device">{texts.checkDevice}</a>
      </div>
    </Section>
  );
}

export function AboutSection() {
  return (
    <Section id="about" title={texts.about}>
      <p>{texts.aboutText}</p>
      <p>{texts.licencesText}</p>
      <ul>
        <li><a href="/licenses/THIRD-PARTY.txt">{texts.licences.app}</a></li>
        <li><a href="/licenses/ocr/NOTICE.txt">{texts.licences.ocr}</a></li>
        <li><a href="/dictionary/en/LICENSE.txt">{texts.licences.dictionary}</a></li>
      </ul>
    </Section>
  );
}
