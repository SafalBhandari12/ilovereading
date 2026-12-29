import { addFiles } from './import-queue';
import { texts } from './texts';

export const samples = [
  { name: 'Sample novel', label: texts.sampleNovel, url: '/fixtures/novel.pdf' },
  { name: 'Sample two-column paper', label: texts.samplePaper, url: '/fixtures/two-column.pdf' },
] as const;

/** Adds one of the PDFs that come with the app. False when it could not be loaded. */
export async function addSample({ name, url }: typeof samples[number]): Promise<boolean> {
  const blob = await fetch(url).then((response) => (response.ok ? response.blob() : null), () => null);
  if (blob) addFiles([new File([blob], `${name}.pdf`, { type: 'application/pdf' })]);
  return blob !== null;
}
