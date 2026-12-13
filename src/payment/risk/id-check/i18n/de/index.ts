import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Identitätsprüfung verlangen",
  description:
    "Für den API-Zugang ist eine neue Identitätsfreigabe erforderlich.",
  account: "Konto-ID",
  require: "Identitätsprüfung verlangen",
  releaseHint:
    "Zum Aufheben der manuellen Sperre ausschalten. Die Regeln zum Zahlungsrisiko gelten weiter.",
  reason: "Interne Begründung",
  save: "Entscheidung speichern",
  audit: "Protokoll-ID",
  required: "Identitätsprüfung erforderlich",
  released: "Manuelle Sperre aufgehoben",
  errors: {
    forbidden: "Nur für Administratoren.",
    missing: "Konto nicht gefunden.",
    validation: "Konto-ID und Begründung eingeben.",
    failed: "Die Entscheidung konnte nicht gespeichert werden.",
  },
};
