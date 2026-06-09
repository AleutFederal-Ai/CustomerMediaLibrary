/**
 * Allowed external video providers for the "Add URL" flow.
 *
 * Patterns require HTTPS and accept the common subdomain/path variants
 * users actually paste (mobile, music, live, shorts, private Vimeo
 * links with hashes, etc.). Keep this list tight — every new entry
 * widens the trust boundary.
 */

const ALLOWED_URL_PATTERNS: RegExp[] = [
  // YouTube — desktop, mobile, music, embed, shorts, live, /v/
  /^https:\/\/(www\.|m\.|music\.)?youtube\.com\/watch\?.*v=[\w-]+/,
  /^https:\/\/(www\.|m\.)?youtube\.com\/(embed|shorts|live|v)\/[\w-]+/,
  /^https:\/\/youtu\.be\/[\w-]+/,
  // Vimeo — public, private/unlisted (hash suffix), channels, groups,
  // showcase, owner dashboard (manage), review pages, player
  /^https:\/\/(www\.)?vimeo\.com\/(channels\/[\w-]+\/|groups\/[\w-]+\/videos\/|showcase\/\d+\/video\/|manage\/videos\/)?\d+(\/[\w-]+)?/,
  /^https:\/\/(www\.)?vimeo\.com\/[\w-]+\/review\/\d+\/[\w-]+/,
  /^https:\/\/player\.vimeo\.com\/video\/\d+/,
  // Dailymotion
  /^https:\/\/(www\.)?dailymotion\.com\/video\/[\w-]+/,
  /^https:\/\/dai\.ly\/[\w-]+/,
  // Rumble
  /^https:\/\/(www\.)?rumble\.com\/[\w-]+/,
];

/**
 * Strip whitespace and the `<` / `>` wrappers Outlook and some chat
 * clients add when users copy a URL from a hyperlink. Safe to call on
 * any user-supplied string.
 */
export function sanitizeSubmittedUrl(raw: string): string {
  return raw.trim().replace(/^<+/, "").replace(/>+$/, "").trim();
}

/**
 * Returns true iff the URL is HTTPS and matches one of the allowed
 * provider patterns. Never throws — returns false on malformed URLs.
 */
export function isAllowedUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return false;
    return ALLOWED_URL_PATTERNS.some((pattern) => pattern.test(url));
  } catch {
    return false;
  }
}

/**
 * Pull the YouTube video id out of a wide variety of YouTube URL shapes.
 * Returns null for non-YouTube URLs or URLs we don't recognize.
 */
export function extractYouTubeId(url: string): string | null {
  const patterns = [
    /(?:www\.|m\.|music\.)?youtube\.com\/watch\?.*v=([\w-]+)/,
    /youtu\.be\/([\w-]+)/,
    /(?:www\.|m\.)?youtube\.com\/embed\/([\w-]+)/,
    /(?:www\.|m\.)?youtube\.com\/shorts\/([\w-]+)/,
    /(?:www\.|m\.)?youtube\.com\/live\/([\w-]+)/,
    /(?:www\.|m\.)?youtube\.com\/v\/([\w-]+)/,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match?.[1]) return match[1];
  }
  return null;
}

export interface VimeoRef {
  id: string;
  /** Privacy hash for unlisted/private videos — required by the embed player. */
  hash?: string;
}

/**
 * Pull the Vimeo video id (and privacy hash, when present) out of the
 * URL shapes Vimeo hands out: public watch pages, unlisted links with a
 * hash suffix, channels/groups/showcase paths, the owner dashboard
 * (`/manage/videos/{id}`), review pages, and player embeds.
 * Returns null for non-Vimeo URLs or URLs we don't recognize.
 */
export function extractVimeoRef(url: string): VimeoRef | null {
  const patterns = [
    /vimeo\.com\/(?:channels\/[\w-]+\/|groups\/[\w-]+\/videos\/|showcase\/\d+\/video\/|manage\/videos\/)?(\d+)(?:\/([\w-]+))?/,
    /vimeo\.com\/[\w-]+\/review\/(\d+)\/([\w-]+)/,
    /player\.vimeo\.com\/video\/(\d+)/,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match?.[1]) {
      // Some share links carry the privacy hash as ?h= instead of a path segment
      let hash: string | undefined = match[2];
      if (!hash) {
        try {
          hash = new URL(url).searchParams.get("h") ?? undefined;
        } catch {
          // ignore — extraction patterns may match fragments of non-URLs
        }
      }
      return { id: match[1], hash };
    }
  }
  return null;
}

/**
 * Rewrite recognized Vimeo URLs to their canonical watch-page form so the
 * lightbox embed works regardless of which variant was pasted. Non-Vimeo
 * URLs are returned unchanged.
 */
export function canonicalizeMediaUrl(url: string): string {
  const vimeo = extractVimeoRef(url);
  if (!vimeo) return url;
  return vimeo.hash
    ? `https://vimeo.com/${vimeo.id}/${vimeo.hash}`
    : `https://vimeo.com/${vimeo.id}`;
}
