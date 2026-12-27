import { writePdf } from './reflow-pdf';

/** One page whose words come after so many states that PDF.js cannot give them all back. */
export function nestedPdf(depth: number) {
  const content = `${'q '.repeat(depth)}BT /F1 18 Tf 60 720 Td (Below many states) Tj ET`;
  return writePdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]);
}
