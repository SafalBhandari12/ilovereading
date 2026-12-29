/** Programs that write the name of a document file into the title. */
const programPrefix = /^(microsoft (office )?(word|powerpoint|excel|publisher)|powerpoint presentation|libreoffice|openoffice|wordperfect)\b\s*[-:–]?\s*/i;
const fileEnding = /\.(docx?|rtf|odt|pages|txt|tex|dvi|e?ps|pdf|indd|indb|qx[dp]|pub|pptx?|xlsx?|html?|md|jpe?g|png|tiff?|p65|fm|book|cwk|wp[ds]?|ai|cdr|vp)$/i;
const placeholder = /^(untitled|unbenannt|sans titre|sin t[ií]tulo|document|dokument|doc|title|titel|no title|none|null|unknown|presentation|slide|layout|print|scan|scanned document|image|page|new document|cover|main|output|test|temp|book|e-?book|full|default|blank|pdf|www)[\s\-_.#(]*\d*\)?$/i;
const nobody = /^(unknown|anonymous|author|user|users?\d*|admin(istrator)?|owner|root|default|guest|none|null|n\/?a|pc|desktop|student|me|name|microsoft( office)?( user)?|hp|dell|lenovo|acer|asus|scanner|xerox|canon|adobe.*|calibre|.*\.(com|org|net)|creator|unspecified|various)$/i;

const letters = (text: string) => text.match(/\p{L}/gu)?.length ?? 0;

const pairs: Partial<Record<string, string>> = { '(': ')', '[': ']', '<': '>', '“': '”', '‘': '’', '"': '"', "'": "'" };

/** Without the brackets or quotes around all of it. In “(500) Days of Summer (Script)” they are two pairs. */
function unwrapped(line: string) {
  const [open, inner] = [line.charAt(0), line.slice(1, -1)];
  const close = pairs[open];
  if (!close || !inner || !line.endsWith(close)) return line;
  if (open === close) return inner.includes(open) ? line : inner;
  let depth = 0;
  for (const letter of inner) {
    depth += Number(letter === open) - Number(letter === close);
    if (depth < 0) return line;
  }
  return inner;
}

/** Null for text that a decoder has broken, that is no line of words, or that has no letters. */
function readable(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const line = text.normalize('NFC').replace(/[\p{Cc}\p{Zs}\p{Zl}\p{Zp}]+/gu, ' ').trim();
  if (/[\ufffd\p{Co}\p{Cn}]/u.test(line)) return null;
  // “Ã©” and the like: UTF-8 that was read as Latin-1.
  if (/[ÃÂ][\u0080-\u00bf]|â€/.test(line)) return null;
  // One Chinese character can be a whole word.
  return line.length <= 300 && (letters(line) >= 2 || /^\p{Lo}$/u.test(line)) ? unwrapped(line) : null;
}

/** The title in the PDF, or null when it is only what a program left there. Then the file name is better. */
export function cleanTitle(raw: unknown): string | null {
  // “1984” and “2666” are novels, any other number is an order number.
  const number = typeof raw === 'string' ? raw.trim() : '';
  if (/^[12]\d{3}$/.test(number)) return number;
  const line = readable(raw);
  if (!line || fileEnding.test(line) || programPrefix.test(line) || placeholder.test(line)) return null;
  if (/[\\/]\S*[\\/]|^[a-z]:\\|^(https?|file):|^www\./i.test(line)) return null;
  // Order numbers and codes such as “978-0-123” or “tmp_4F2A.1”.
  if (!/\s/.test(line) && (line.includes('_') || letters(line) < line.length / 2)) return null;
  return line;
}

export function cleanAuthor(raw: unknown): string | null {
  const line = readable(raw);
  if (!line || nobody.test(line) || fileEnding.test(line) || /@|^(https?|www)\b/i.test(line)) return null;
  // Accounts such as “jdoe42”.
  if (!/\s/.test(line) && /\d/.test(line)) return null;
  return line;
}
