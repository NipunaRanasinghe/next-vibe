import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Riziko platby",
  whopScore: "Skóre rizika Whop: {{score}}",
  threeDsUnverified: "3D Secure neoverené",
  countryMismatch: "Odlišná krajina fakturácie",
  addressMismatch: "Nesúlad vo fakturačnej adrese v USA",
  rapidLadder: "Rastúce sumy objednávok krátko po registrácii",
  lowUsage:
    "Nízka spotreba pred prechodom na vyšší plán ({{credits}} kreditov)",
  assessmentScore: "Riziko platby {{score}}/100",
  level: {
    low: "Nízke riziko",
    highUnclear: "Vysoké riziko, nejasný prípad",
    clear: "Jednoznačné riziko",
  },
  action: {
    none: "Bez opatrenia",
    identityReview: "Vyžaduje sa overenie totožnosti",
    refundReview: "Vrátenie platby na posúdenie",
    refunded: "Platba preventívne vrátená",
    refundFailed: "Preventívne vrátenie platby sa nepodarilo",
  },
  signal: {
    processor: "Riziko podľa spracovateľa platby",
    threeDs: "3D Secure neoverené",
    paymentCountry: "Odlišná krajina platby",
    disposableEmail: "Jednorazový e-mail",
    newEmailDomain: "E-mailová doména sa v službe objavila nedávno",
    emailCountry: "E-mail a karta uvádzajú rôzne krajiny",
    address: "Nesúlad vo fakturačnej adrese v USA",
    ladder: "Rastúce sumy objednávok krátko po registrácii",
    lowUsage: "Nízka spotreba kreditov pred nákupom",
    fastPayment: "Platba krátko po registrácii",
    repeatedPayments: "Viac platieb za krátky čas",
    paymentIdentities: "Viac kariet alebo účtov u spracovateľa",
    processorBlocks: "Platby zablokované spracovateľom",
    relatedAccounts: "Prepojené účty",
    priorRefunds: "Predchádzajúce vrátené platby",
    priorDisputes: "Predchádzajúce spory",
    confirmedFraud: "Predchádzajúce spätné zúčtovania pre podvod",
  },
};
