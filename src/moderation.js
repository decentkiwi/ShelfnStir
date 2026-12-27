// First-pass filter for text that other people will see (comments and display
// names). It is deliberately small: it stops links, the usual form of comment
// spam, and a few phrases that are never acceptable. Everything subtler is
// handled by reports and `npm run moderate`.
const LINK = /https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|co|ru|xyz|top|shop|info|biz|me|link|site|online)\b/i;
const BLOCKED_PHRASES = [/\bkill (yo)?urself\b/i, /\bkys\b/i, /\bgo die\b/i, /\bi('| wi)ll (kill|hurt|rape) (you|u)\b/i, /\bheil hitler\b/i];

// Distinct signed-in people who must report a comment before it is hidden
// automatically, pending review.
export const REPORTS_TO_HIDE = 3;

export const REPORT_REASONS = ["spam", "abuse", "unsafe", "personal-info", "other"];

export function contentProblem(text) {
  if (LINK.test(text)) return "Links aren't allowed in comments";
  if (BLOCKED_PHRASES.some((phrase) => phrase.test(text))) return "Please keep comments respectful";
  return null;
}
