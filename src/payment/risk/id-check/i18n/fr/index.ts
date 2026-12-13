import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Exiger un contrôle d’identité",
  description:
    "Exigez une nouvelle validation d’identité pour accéder à l’API.",
  account: "ID du compte",
  require: "Exiger le contrôle",
  releaseHint:
    "Désactivez cette option pour lever le blocage manuel. Les règles liées au risque de paiement restent en vigueur.",
  reason: "Motif interne",
  save: "Enregistrer la décision",
  audit: "ID du journal",
  required: "Contrôle d’identité requis",
  released: "Blocage manuel levé",
  errors: {
    forbidden: "Accès administrateur requis.",
    missing: "Compte introuvable.",
    validation: "Indiquez le compte et le motif.",
    failed: "Impossible d’enregistrer la décision.",
  },
};
