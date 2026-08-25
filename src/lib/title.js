/*
  YouTube titles are written for search, not for reading:

    "New Naat Sharif 2026 | Aap Ka Main Ummati Hun | Syed Wali Ullah | Motivationa Naat |"

  Shown raw in a list of twenty-three, that is unreadable. This keeps the
  segment that actually names the piece and drops the padding around it.

  Deliberately conservative — if every segment looks like padding it gives
  the original back rather than guessing, because a wrong title is worse
  than an ugly one.
*/

/* Words that carry no information in this context. Genre words are here
   because every track in a naat playlist says "naat". */
const PADDING = new Set([
  'new', 'latest', 'best', 'top', 'full', 'official', 'exclusive',
  'hd', 'fhd', '4k', 'video', 'audio', 'song', 'track', 'version',
  'lyrical', 'lyrics', 'status', 'whatsapp', 'shorts', 'reels',
  'beautiful', 'most', 'heart', 'touching', 'emotional', 'soulful',
  'motivational', 'motivationa', 'viral', 'trending', 'superhit', 'hit',
  'naat', 'naats', 'sharif', 'shareef', 'hamd', 'hamde', 'ghazal',
  'ghazals', 'nasheed', 'nasheeds', 'kalam', 'kalaam', 'manqabat',
  'urdu', 'arabic', 'islamic', 'bari', 'taala', 'tala',
  'by', 'with', 'ft', 'feat', 'the', 'a', 'an', 'of', 'and', 'e',
]);

const SPLIT = /[|｜•·।]|\s[–—]\s|\s-\s/;

function isPadding(segment) {
  const words = segment
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);

  if (!words.length) return true;
  // A year, a bare number, or nothing but filler.
  return words.every((w) => PADDING.has(w) || /^\d{1,4}$/.test(w));
}

export function cleanTitle(raw) {
  if (!raw || typeof raw !== 'string') return raw || '';

  const parts = raw.split(SPLIT).map((s) => s.trim()).filter(Boolean);
  if (parts.length <= 1) return raw.trim();

  const meaningful = parts.filter((p) => !isPadding(p));

  // Everything looked like padding — hand back what we were given.
  const best = meaningful[0] || parts[0] || raw;

  return best.replace(/\s{2,}/g, ' ').replace(/[\s|·•-]+$/, '').trim();
}
