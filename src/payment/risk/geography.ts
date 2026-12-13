// Geographic groups derived from Unicode CLDR 49 territory containment (UN M49).
// https://github.com/unicode-org/cldr-json/blob/main/cldr-json/cldr-core/supplemental/territoryContainment.json
const continents = {
  africa:
    "AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EA EG EH ER ET GA GH GM GN " +
    "GQ GW IC IO KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC " +
    "SD SH SL SN SO SS ST SZ TD TF TG TN TZ UG YT ZA ZM ZW",
  asia:
    "AE AF AM AZ BD BH BN BT CN CY GE HK ID IL IN IQ IR JO JP KG KH KP " +
    "KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TJ " +
    "TL TM TR TW UZ VN YE",
  europe:
    "AD AL AT AX BA BE BG BY CH CQ CZ DE DK EE ES FI FO FR GB GG GI GR " +
    "HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS " +
    "RU SE SI SJ SK SM UA VA XK",
  northAmerica:
    "AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM " +
    "KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI",
  southAmerica: "AR BO BR BV CL CO EC FK GF GS GY PE PY SR UY VE",
  oceania:
    "AS AU CC CK CX FJ FM GU HM KI MH MP NC NF NR NU NZ PF PG PN PW QO " +
    "SB TK TO TV UM VU WF WS",
};

const continentByCountry = new Map(
  Object.entries(continents).flatMap(([continent, countries]) =>
    countries
      .split(" ")
      .map((country): [string, string] => [country, continent]),
  ),
);

/** Prefer recorded IP geography to a locale region, which is a preference. */
export function knownCountry(value: string | null | undefined): string | null {
  const code = value?.trim().toUpperCase();
  return code && /^[A-Z]{2}$/u.test(code) && code !== "ZZ" ? code : null;
}

export function crossContinentBillingMismatch(
  billingCountry: string | null,
  checkoutCountry: string | null,
  leadCountry: string | null,
): boolean {
  if (!billingCountry) {
    return false;
  }
  const billing = continentByCountry.get(billingCountry);
  const locations = [checkoutCountry, leadCountry].filter(
    (country) => country !== null,
  );
  return (
    billing !== undefined &&
    locations.length > 0 &&
    locations.every((country) => {
      const continent = continentByCountry.get(country);
      return continent !== undefined && continent !== billing;
    })
  );
}
