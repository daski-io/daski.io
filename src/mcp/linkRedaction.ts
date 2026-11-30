/**
 * Keeps a file's temporary download link out of what the free-skill tool
 * returns. The link is a bearer credential for the user's file, so every
 * provider-controlled string the tool returns passes through `redact`, which
 * replaces the link with "[file link]":
 *
 * - wherever a run of text that starts with the link's origin reaches into
 *   its path, from that origin to the end of the URL it belongs to (the next
 *   whitespace, control character, quote, `<` or `>`), so an echo that
 *   differs from the link after that point, or is cut short, is replaced
 *   whole;
 * - the same for a run that starts with its query string, or with the value
 *   of one of its query parameters (such as a signature), and reaches 16
 *   characters into it, when that string or value is at least 16 characters;
 * - in each of the forms a provider may echo it: as sent, URL-normalized,
 *   percent-decoded, percent-encoded, and HTML-escaped once or twice.
 *
 * Matching ignores case. A link rewritten in any other way, such as one whose
 * origin is changed or that is spelled out in another encoding, is not
 * recognized.
 *
 * The work is linear in the text's length: each string is lowercased once,
 * every anchor's matches are collected over that copy, the ranges are merged
 * and the result is built in one pass. Provider answers reach 1 MB, and this
 * runs on the site's only process.
 */
const FILE_LINK = '[file link]';
const ANCHOR = 16;

const decoded = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };
const escaped = (value: string) => value.replaceAll('&', '&amp;');
const encoded = (value: string) => { try { return encodeURIComponent(value); } catch { return value; } };
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
/** Lowercase ASCII only, so every index into the result is an index into the value. */
const lower = (value: string) => value.replace(/[A-Z]+/g, letters => letters.toLowerCase());

/** True where a URL ends: whitespace (as JavaScript's \s), a control character, a quote, `<` or `>`. */
function endsToken(code: number): boolean {
  if (code < 128) return code <= 32 || code === 34 || code === 39 || code === 96 || code === 60 || code === 62 || code === 127;
  return code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) || code === 0x2028 || code === 0x2029 ||
    code === 0x202f || code === 0x205f || code === 0x3000 || code === 0xfeff;
}

/** The forms of a value a provider may echo. */
function forms(value: string): string[] {
  return [value, decoded(value), escaped(value), escaped(escaped(value)), encoded(value)];
}

/** How many characters of a link's form are its origin: up to the path's first separator. */
function originLength(form: string): { length: number; separator: number } {
  const percent = /^https%3a%2f%2f/i.test(form);
  const separator = percent ? '%2f' : '/';
  const at = lower(form).indexOf(separator, percent ? 'https%3a%2f%2f'.length : 'https://'.length);
  return { length: at === -1 ? form.length : at, separator: separator.length };
}

/** The runs of text that start an echo of the link, lowercase, each once. */
function anchors(link: string): string[] {
  let parsed: URL | null = null;
  try { parsed = new URL(link); } catch { /* A link that does not parse is refused before use. */ }
  const found = new Set<string>();
  for (const form of new Set([link, ...(parsed ? [parsed.href] : [])].flatMap(forms))) {
    const origin = originLength(form);
    // The run passes the origin and the path's separator, and reaches one character into the path.
    found.add(lower(form.slice(0, origin.length + origin.separator + 1)));
  }
  const query = parsed?.search ?? '';
  const values = query.slice(1).split('&').map(part => part.slice(part.indexOf('=') + 1));
  for (const start of [query, ...values]) {
    for (const form of forms(start)) if (form.length >= ANCHOR) found.add(lower(form.slice(0, ANCHOR)));
  }
  return [...found].filter(anchor => anchor.length > 0);
}

function scrub(value: string, list: string[]): string {
  const text = lower(value);
  const length = value.length;
  // Where the URL containing each position ends, built on the first match only.
  let ends: Int32Array | null = null;
  const ranges: number[] = [];
  for (const anchor of list) {
    let from = 0;
    while (from < length) {
      const at = text.indexOf(anchor, from);
      if (at === -1) break;
      if (!ends) {
        ends = new Int32Array(length + 1);
        ends[length] = length;
        for (let index = length - 1; index >= 0; index -= 1) ends[index] = endsToken(value.charCodeAt(index)) ? index : ends[index + 1]!;
      }
      const end = ends[Math.min(at + anchor.length, length)]!;
      ranges.push(at, end);
      // Every later match before the URL's end lies inside this range.
      from = Math.max(end, at + 1);
    }
  }
  if (ranges.length === 0) return value;
  const order = Array.from({ length: ranges.length / 2 }, (_, index) => index).sort((a, b) => ranges[2 * a]! - ranges[2 * b]!);
  const parts: string[] = [];
  let written = 0;
  for (const index of order) {
    const start = ranges[2 * index]!;
    const end = ranges[2 * index + 1]!;
    if (end <= written) continue;
    if (start >= written) parts.push(value.slice(written, start), FILE_LINK);
    written = end;
  }
  parts.push(value.slice(written));
  return parts.join('');
}

/** A function that returns a copy of any JSON value with every echo of `link` replaced, keys included. */
export function linkRedactor(link: string | null | undefined): <T>(value: T) => T {
  if (!link) return value => value;
  const list = anchors(link);
  const walk = (value: unknown): unknown => typeof value === 'string' ? scrub(value, list)
    : Array.isArray(value) ? value.map(walk)
      : isRecord(value) ? Object.fromEntries(Object.entries(value).map(([key, item]) => [scrub(key, list), walk(item)])) : value;
  return <T>(value: T) => walk(value) as T;
}
