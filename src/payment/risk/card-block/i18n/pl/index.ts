import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Blokada płatności kartą",
  description: "Zablokuj płatności kartą na koncie lub zdejmij blokadę.",
  account: "Identyfikator konta",
  block: "Zablokuj płatności kartą",
  reason: "Powód do użytku wewnętrznego",
  save: "Zapisz decyzję",
  saved: "Zapisano decyzję o płatnościach kartą.",
  audit: "Identyfikator wpisu w rejestrze",
  state: "Płatności kartą",
  blocked: "Zablokowane",
  cleared: "Dozwolone",
  errors: {
    forbidden: "Wymagany jest dostęp administratora.",
    missing: "Nie znaleziono konta.",
    validation:
      "Podaj identyfikator konta i powód oraz zdecyduj, czy zablokować płatności kartą.",
    failed: "Nie udało się zapisać decyzji o płatnościach kartą.",
    checkoutBlocked: "Na tym koncie płatności kartą są zablokowane.",
  },
};
