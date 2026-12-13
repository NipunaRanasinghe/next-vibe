import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Kartenzahlung sperren oder freigeben",
  description:
    "Sperre die Kartenzahlung für ein Konto oder hebe die Sperre auf.",
  account: "Konto-ID",
  block: "Kartenzahlung sperren",
  reason: "Interner Grund",
  save: "Entscheidung speichern",
  saved: "Entscheidung zur Kartenzahlung gespeichert.",
  audit: "Protokoll-ID",
  state: "Kartenzahlung",
  blocked: "Gesperrt",
  cleared: "Freigegeben",
  errors: {
    forbidden: "Nur für Administratoren.",
    missing: "Konto nicht gefunden.",
    validation:
      "Gib die Konto-ID und einen Grund ein und lege fest, ob die Kartenzahlung gesperrt werden soll.",
    failed:
      "Die Entscheidung zur Kartenzahlung konnte nicht gespeichert werden.",
    checkoutBlocked: "Für dieses Konto ist die Kartenzahlung gesperrt.",
  },
};
