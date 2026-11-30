/**
 * Keeps a file's temporary download link out of what the free-skill tool
 * returns. The link is a bearer credential for the user's file, so every
 * provider-controlled string the tool returns passes through `redact`, which
 * replaces the link with "[file link]":
 *
 * - wherever a run of text that starts with the link's origin reaches into
 *   its path, from that origin to the end of the URL it belongs to (the next
 *   whitespace, quote, `<` or `>`), so an echo that differs from the link
 *   after that point, or is cut short, is replaced whole;
 * - the same for a run that starts with its query string (when the query is
 *   at least 16 characters long) and reaches 16 characters into it;
 * - in each of the forms a provider may echo it: as sent, URL-normalized,
 *   percent-decoded, percent-encoded, and HTML-escaped once or twice.
 *
 * Matching ignores case. A link rewritten in any other way, such as one whose
 * origin is changed or that is spelled out in another encoding, is not
 * recognized.
 */
const FILE_LINK = '[file link]';
const TOKEN_END = /[\s"'`<>]/;
const QUERY_ANCHOR = 16;

const decoded = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };
const escaped = (value: string) => value.replaceAll('&', '&amp;');
const encoded = (value: string) => { try { return encodeURIComponent(value); } catch { return value; } };
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
/** Lowercase ASCII only, so every index into the result is an index into the value. */
const lower = (value: string) => value.replace(/[A-Z]+/g, letters => letters.toLowerCase());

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
  if (query.length >= QUERY_ANCHOR) for (const form of forms(query)) found.add(lower(form.slice(0, QUERY_ANCHOR)));
  return [...found];
}

function scrub(value: string, list: string[]): string {
  let out = value;
  for (const anchor of list) {
    let from = 0;
    while (from < out.length) {
      const at = lower(out).indexOf(anchor, from);
      if (at === -1) break;
      let end = at + anchor.length;
      while (end < out.length && !TOKEN_END.test(out[end]!)) end += 1;
      out = out.slice(0, at) + FILE_LINK + out.slice(end);
      from = at + FILE_LINK.length;
    }
  }
  return out;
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
