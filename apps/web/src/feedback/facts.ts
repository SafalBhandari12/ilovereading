import { checkBrowser } from '../browser-checks';
import { thisVersion } from '../offline/this-version';
import { texts } from './texts';

/**
 * Facts for somebody who looks for a fault, one on each line. This list is complete on purpose:
 * nothing about books, notes, searches or the amount of them, and nothing that a library knows.
 */
export async function collectFacts(): Promise<string> {
  const { fact } = texts;
  const checks = await checkBrowser();
  return [
    `${fact.version}: ${thisVersion?.build ?? fact.development}`,
    `${fact.browser}: ${navigator.userAgent}`,
    `${fact.screen}: ${fact.pixels(window.screen.width, window.screen.height)}`,
    `${fact.window}: ${fact.pixels(window.innerWidth, window.innerHeight)}`,
    ...checks.map(({ label, status }) => `${label}: ${status}`),
  ].join('\n');
}
