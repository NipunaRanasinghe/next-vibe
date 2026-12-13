/**
 * Microsoft consumer mail (Outlook.com, Hotmail, Live, MSN). Microsoft
 * rate-limits mail from shared sender addresses, so a code to one of these
 * can arrive late. The confirmation step warns about it and offers a way out.
 */
const MICROSOFT_CONSUMER_LABELS: ReadonlySet<string> = new Set([
  "hotmail",
  "outlook",
  "live",
  "msn",
  "windowslive",
]);

/**
 * True for `hotmail`, `outlook`, `live`, `msn` on any country TLD
 * (`hotmail.co.uk`, `outlook.de`, `live.com.au`). A company domain such as
 * `live.example.com` is not Microsoft consumer mail.
 */
export function isMicrosoftConsumerMail(address: string): boolean {
  const at = address.lastIndexOf("@");
  if (at < 1) {
    return false;
  }
  const labels = address
    .slice(at + 1)
    .trim()
    .toLowerCase()
    .split(".");
  const [first, ...suffix] = labels;
  if (first === undefined || !MICROSOFT_CONSUMER_LABELS.has(first)) {
    return false;
  }
  if (suffix.length === 1) {
    return suffix[0] !== "";
  }
  // Second-level country suffixes: co.uk, com.au, com.br, co.jp
  return (
    suffix.length === 2 &&
    (suffix[0] === "co" || suffix[0] === "com") &&
    suffix[1] !== ""
  );
}
