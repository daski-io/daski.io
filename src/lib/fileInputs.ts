/**
 * A free skill's file inputs, as the gateway publishes them in
 * `freeSkills[].fileInputs` of `/public/v3/services`: each names an input
 * field that takes an HTTPS link to a file and can also take the file itself,
 * uploaded to `uploadUrl` on the provider's own origin.
 *
 * The rules are the declaration's: 1 to 4 entries with distinct fields, 1 to
 * 16 lowercase media types without parameters, a size limit from 1 byte to
 * 100 MB, and an upload address that is credential-free HTTPS on the agent
 * card's origin. Any defect voids the whole declaration: the skill is still
 * listed, as taking a link only. Keys this site does not know are ignored.
 */
export interface FreeSkillFileInput {
  /** The skill input property that otherwise takes an HTTPS link to the file. */
  field: string;
  /** Lowercase `type/subtype` values without parameters. */
  mediaTypes: string[];
  maxBytes: number;
  uploadUrl: string;
}

export const FILE_INPUT_FIELD = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/;
const MAX_ENTRIES = 4;
const MAX_MEDIA_TYPES = 16;
const MAX_BYTES = 104_857_600;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function uploadUrl(value: unknown, cardOrigin: string): string {
  if (typeof value !== 'string' || value.length > 2_048) throw new Error('file upload URL is invalid');
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.origin !== cardOrigin) {
    throw new Error('file upload URL is invalid');
  }
  return url.href;
}

/** The declaration, or an error when any part of it breaks the rules. */
export function parseFileInputs(value: unknown, cardOrigin: string): FreeSkillFileInput[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_ENTRIES) throw new Error('file inputs are invalid');
  const fields = new Set<string>();
  return value.map((entry) => {
    if (!isRecord(entry)) throw new Error('file input is invalid');
    const { field, mediaTypes, maxBytes } = entry;
    if (typeof field !== 'string' || !FILE_INPUT_FIELD.test(field) || fields.has(field)) {
      throw new Error('file input field is invalid');
    }
    fields.add(field);
    if (!Array.isArray(mediaTypes) || mediaTypes.length < 1 || mediaTypes.length > MAX_MEDIA_TYPES ||
      mediaTypes.some((type) => typeof type !== 'string' || !MEDIA_TYPE.test(type))) {
      throw new Error('file input media types are invalid');
    }
    if (!Number.isSafeInteger(maxBytes) || (maxBytes as number) < 1 || (maxBytes as number) > MAX_BYTES) {
      throw new Error('file input size limit is invalid');
    }
    return { field, mediaTypes: [...mediaTypes] as string[], maxBytes: maxBytes as number, uploadUrl: uploadUrl(entry.uploadUrl, cardOrigin) };
  });
}

/**
 * The declaration of a free skill whose agent card is at `agentCardUrl`:
 * empty when the gateway publishes none (an older gateway, or a skill that
 * takes no file) and when it is malformed, which is never used.
 */
export function optionalFileInputs(value: unknown, agentCardUrl: string | null): FreeSkillFileInput[] {
  if (value === undefined || value === null || !agentCardUrl) return [];
  try {
    return parseFileInputs(value, new URL(agentCardUrl).origin);
  } catch {
    return [];
  }
}

/** A size limit in words: "20 MB", "1.5 MB", "512 KB". */
export function fileSizeLimit(bytes: number): string {
  const [unit, size]: [string, number] = bytes >= 1_048_576 ? ['MB', bytes / 1_048_576]
    : bytes >= 1_024 ? ['KB', bytes / 1_024] : [bytes === 1 ? 'byte' : 'bytes', bytes];
  return `${Number.isInteger(size) ? size : Number(size.toFixed(1))} ${unit}`;
}
