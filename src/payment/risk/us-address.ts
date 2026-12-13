/**
 * Three-digit ZIP prefixes whose Census ZCTAs only intersect one state on land.
 * Source: https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/
 * Unmapped and cross-state prefixes are skipped. This is a consistency check,
 * so a matching state does not establish that the full ZIP or address exists.
 */
const zipStates: ReadonlyArray<readonly [number, number, string]> = [
  [6, 7, "PR"],
  [8, 8, "VI"],
  [9, 9, "PR"],
  [10, 27, "MA"],
  [29, 29, "RI"],
  [30, 34, "NH"],
  [36, 38, "NH"],
  [39, 49, "ME"],
  [50, 54, "VT"],
  [56, 59, "VT"],
  [60, 62, "CT"],
  [64, 69, "CT"],
  [70, 89, "NJ"],
  [100, 149, "NY"],
  [150, 191, "PA"],
  [193, 196, "PA"],
  [197, 198, "DE"],
  [200, 200, "DC"],
  [202, 205, "DC"],
  [206, 212, "MD"],
  [214, 217, "MD"],
  [220, 245, "VA"],
  [247, 268, "WV"],
  [271, 285, "NC"],
  [287, 289, "NC"],
  [290, 299, "SC"],
  [300, 300, "GA"],
  [302, 306, "GA"],
  [308, 310, "GA"],
  [312, 319, "GA"],
  [320, 331, "FL"],
  [333, 339, "FL"],
  [341, 342, "FL"],
  [344, 344, "FL"],
  [346, 347, "FL"],
  [349, 349, "FL"],
  [350, 352, "AL"],
  [354, 367, "AL"],
  [369, 369, "AL"],
  [370, 374, "TN"],
  [378, 379, "TN"],
  [381, 382, "TN"],
  [384, 384, "TN"],
  [386, 386, "MS"],
  [389, 397, "MS"],
  [398, 398, "GA"],
  [400, 408, "KY"],
  [410, 418, "KY"],
  [420, 421, "KY"],
  [423, 425, "KY"],
  [427, 427, "KY"],
  [430, 458, "OH"],
  [460, 479, "IN"],
  [480, 499, "MI"],
  [500, 508, "IA"],
  [511, 512, "IA"],
  [514, 514, "IA"],
  [520, 524, "IA"],
  [527, 528, "IA"],
  [530, 532, "WI"],
  [534, 535, "WI"],
  [537, 544, "WI"],
  [546, 549, "WI"],
  [550, 551, "MN"],
  [553, 554, "MN"],
  [556, 559, "MN"],
  [563, 566, "MN"],
  [571, 571, "SD"],
  [573, 573, "SD"],
  [575, 575, "SD"],
  [581, 581, "ND"],
  [583, 583, "ND"],
  [587, 588, "ND"],
  [590, 591, "MT"],
  [593, 597, "MT"],
  [599, 599, "MT"],
  [600, 620, "IL"],
  [622, 629, "IL"],
  [630, 631, "MO"],
  [633, 635, "MO"],
  [637, 641, "MO"],
  [644, 648, "MO"],
  [650, 656, "MO"],
  [658, 658, "MO"],
  [660, 662, "KS"],
  [664, 664, "KS"],
  [666, 668, "KS"],
  [670, 679, "KS"],
  [680, 681, "NE"],
  [685, 686, "NE"],
  [688, 688, "NE"],
  [700, 701, "LA"],
  [703, 708, "LA"],
  [710, 714, "LA"],
  [716, 716, "AR"],
  [718, 718, "AR"],
  [720, 722, "AR"],
  [724, 725, "AR"],
  [727, 729, "AR"],
  [730, 731, "OK"],
  [734, 738, "OK"],
  [740, 741, "OK"],
  [743, 749, "OK"],
  [750, 754, "TX"],
  [756, 770, "TX"],
  [772, 797, "TX"],
  [800, 806, "CO"],
  [808, 810, "CO"],
  [812, 812, "CO"],
  [814, 816, "CO"],
  [821, 826, "WY"],
  [830, 830, "WY"],
  [832, 832, "ID"],
  [835, 837, "ID"],
  [841, 841, "UT"],
  [843, 844, "UT"],
  [846, 847, "UT"],
  [850, 853, "AZ"],
  [855, 857, "AZ"],
  [859, 859, "AZ"],
  [863, 864, "AZ"],
  [870, 871, "NM"],
  [874, 875, "NM"],
  [877, 883, "NM"],
  [891, 891, "NV"],
  [893, 893, "NV"],
  [895, 895, "NV"],
  [897, 897, "NV"],
  [900, 900, "CA"],
  [902, 908, "CA"],
  [910, 928, "CA"],
  [930, 937, "CA"],
  [939, 941, "CA"],
  [943, 961, "CA"],
  [968, 968, "HI"],
  [970, 975, "OR"],
  [977, 978, "OR"],
  [980, 986, "WA"],
  [988, 989, "WA"],
  [992, 992, "WA"],
  [994, 994, "WA"],
  [995, 999, "AK"],
];

// A few unambiguous city labels only. Many US place names recur across states.
const cityStates = new Map([
  ["los angeles", "CA"],
  ["new york", "NY"],
  ["new york city", "NY"],
  ["san francisco", "CA"],
  ["seattle", "WA"],
]);

type Address = {
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
};

export function usAddressStates(address: Address): {
  state: string | null;
  zipState: string | null;
  cityState: string | null;
} {
  const zip = address.postal_code?.trim() ?? "";
  const prefix = /^\d{5}(?:-\d{4})?$/.test(zip)
    ? Number(zip.slice(0, 3))
    : null;
  const zipState =
    prefix === null
      ? undefined
      : zipStates.find(
          ([first, last]) => prefix >= first && prefix <= last,
        )?.[2];
  const cityState = cityStates.get(address.city?.trim().toLowerCase() ?? "");
  const rawState =
    address.state?.trim().toUpperCase().replace(/^US-/, "") ?? "";
  const state = /^[A-Z]{2}$/.test(rawState) ? rawState : undefined;
  return {
    state: state ?? null,
    zipState: zipState ?? null,
    cityState: cityState ?? null,
  };
}

export function usAddressMismatch(address: Address): boolean {
  return (
    new Set(Object.values(usAddressStates(address)).filter(Boolean)).size > 1
  );
}
