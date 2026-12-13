const commonTypos: Readonly<Record<string, string>> = {
  "gmial.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gmal.com": "gmail.com",
  "gnail.com": "gmail.com",
  "gmaill.com": "gmail.com",
  "gimail.com": "gmail.com",
  "gmail.co": "gmail.com",
  "gmail.cm": "gmail.com",
  "gmail.om": "gmail.com",
  "hotmial.com": "hotmail.com",
  "hotmai.com": "hotmail.com",
  "hotmal.com": "hotmail.com",
  "homail.com": "hotmail.com",
  "hotamil.com": "hotmail.com",
  "hotmail.co": "hotmail.com",
  "yahooo.com": "yahoo.com",
  "yaho.com": "yahoo.com",
  "yhoo.com": "yahoo.com",
  "yahho.com": "yahoo.com",
  "yahoo.co": "yahoo.com",
  "outlok.com": "outlook.com",
  "outllook.com": "outlook.com",
  "outloook.com": "outlook.com",
  "otulook.com": "outlook.com",
  "outlook.co": "outlook.com",
  "iclod.com": "icloud.com",
  "icoud.com": "icloud.com",
  "icloud.co": "icloud.com",
  "protonmial.com": "protonmail.com",
  "protonmal.com": "protonmail.com",
};

/** Non-existent .com keyboard transpositions/extras (never real ccTLDs). */
const COM_TLD_TYPO = /\.(con|cmo|comm|cim|vom|xom|ocm|coim)$/;

export function suggestSignupEmail(input: string): string | null {
  const [local, domain, extra] = input.trim().split("@");
  if (!local || !domain || extra !== undefined) {
    return null;
  }
  const normalized = domain.toLowerCase();
  const suffixFixed = normalized.replace(COM_TLD_TYPO, ".com");
  const suggested = Object.hasOwn(commonTypos, suffixFixed)
    ? commonTypos[suffixFixed]
    : suffixFixed;
  return suggested && suggested !== normalized ? `${local}@${suggested}` : null;
}
