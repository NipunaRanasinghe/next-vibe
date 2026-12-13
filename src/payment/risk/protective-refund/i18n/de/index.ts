import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Rückerstattung zum Schutz vor Kartenmissbrauch",
  description:
    "Alle Zahlungen eines Kontos oder ausgewählte Zahlungen erstatten. Die betroffenen Abos enden. Übrige Credits aus diesen Käufen entfallen.",
  account: "Konto-ID",
  payments: "Zahlungs-IDs",
  resume: "Vorgangs-ID zum Fortsetzen",
  validation:
    "Gib eine Konto-ID, eine Liste mit Zahlungs-IDs oder eine Vorgangs-ID ein.",
  confirm: "Rückerstattung bestätigen",
  case: "Erstattungsvorgang",
  complete: "Rückerstattung abgeschlossen",
  pending: "Einige Schritte sind noch offen",
  mailSent: "Kundenmail versendet",
  mailPending: "Kundenmail steht noch aus",
  mailUnconfirmed: "Zustellung der Kundenmail unbestätigt",
  email: {
    subject: "Wir haben deine Zahlungen erstattet",
    refunded:
      "Wir konnten die Kartenzahlung nicht bestätigen und haben dir {{amount}} vollständig erstattet.",
    free: "Den kostenlosen Tarif kannst du weiter nutzen.",
    crypto: "Mit Kryptowährung zahlen",
    reply:
      "Falls es deine Karte war, antworte auf diese E-Mail. Wir prüfen den Vorgang.",
  },
};
