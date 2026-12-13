import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Wymagaj weryfikacji tożsamości",
  description:
    "Zażądaj ponownego potwierdzenia tożsamości przed udostępnieniem API.",
  account: "ID konta",
  require: "Wymagaj weryfikacji",
  releaseHint:
    "Wyłącz, aby zdjąć ręczną blokadę. Zasady oceny ryzyka płatności nadal obowiązują.",
  reason: "Uzasadnienie wewnętrzne",
  save: "Zapisz decyzję",
  audit: "ID wpisu w rejestrze",
  required: "Weryfikacja wymagana",
  released: "Ręczna blokada zdjęta",
  errors: {
    forbidden: "Wymagane uprawnienia administratora.",
    missing: "Nie znaleziono konta.",
    validation: "Podaj ID konta i uzasadnienie.",
    failed: "Nie udało się zapisać decyzji.",
  },
};
