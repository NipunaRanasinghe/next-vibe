import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Ryzyko płatności",
  whopScore: "Ocena ryzyka Whop: {{score}}",
  threeDsUnverified: "Brak potwierdzenia 3D Secure",
  countryMismatch: "Niezgodny kraj rozliczenia",
  addressMismatch: "Niespójny adres rozliczeniowy w USA",
  rapidLadder: "Rosnące kwoty zamówień tuż po rejestracji",
  lowUsage:
    "Niewielkie zużycie przed podniesieniem planu ({{credits}} kredytów)",
  assessmentScore: "Ryzyko płatności {{score}}/100",
  level: {
    low: "Niskie ryzyko",
    highUnclear: "Wysokie ryzyko, sprawa niejasna",
    clear: "Wyraźne ryzyko",
  },
  action: {
    none: "Brak działań",
    identityReview: "Wymagana weryfikacja tożsamości",
    refundReview: "Zwrot do rozpatrzenia",
    refunded: "Wykonano zwrot zapobiegawczy",
    refundFailed: "Nie udało się wykonać zwrotu zapobiegawczego",
  },
  signal: {
    processor: "Ocena operatora płatności",
    threeDs: "Brak potwierdzenia 3D Secure",
    paymentCountry: "Niezgodny kraj płatności",
    disposableEmail: "Jednorazowy adres e-mail",
    newEmailDomain: "Domena e-mail od niedawna w serwisie",
    emailCountry: "Inny kraj domeny e-mail i karty",
    address: "Niespójny adres rozliczeniowy w USA",
    ladder: "Rosnące kwoty zamówień tuż po rejestracji",
    lowUsage: "Niewielkie zużycie kredytów przed zakupem",
    fastPayment: "Szybka płatność po rejestracji",
    repeatedPayments: "Kilka płatności w krótkim czasie",
    paymentIdentities: "Kilka kart lub kont u operatora",
    processorBlocks: "Blokady operatora płatności",
    relatedAccounts: "Powiązane konta",
    priorRefunds: "Wcześniejsze zwroty",
    priorDisputes: "Wcześniejsze spory",
    confirmedFraud: "Wcześniejsze obciążenia zwrotne z powodu oszustwa",
  },
};
