import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Blocage des paiements par carte",
  description:
    "Bloquez les paiements par carte pour un compte ou levez le blocage.",
  account: "Identifiant du compte",
  block: "Bloquer les paiements par carte",
  reason: "Motif interne",
  save: "Enregistrer la décision",
  saved: "Décision enregistrée.",
  audit: "Identifiant de suivi",
  state: "Paiements par carte",
  blocked: "Bloqués",
  cleared: "Autorisés",
  errors: {
    forbidden: "Droits d’administration requis.",
    missing: "Compte introuvable.",
    validation:
      "Saisissez l’identifiant du compte, choisissez un état et indiquez le motif.",
    failed: "Impossible d’enregistrer la décision.",
    checkoutBlocked: "Les paiements par carte sont bloqués sur ce compte.",
  },
};
