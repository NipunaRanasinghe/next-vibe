import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Einsprüche gegen Sicherheitserstattungen",
  customer: {
    title: "Erstattungen prüfen lassen",
    description:
      "Sieh, welche Zahlungen aus Sicherheitsgründen erstattet wurden und wie weit deine Einsprüche sind.",
    appeal: "Erstattung prüfen lassen",
    decidedOn: "Entschieden am {{date}}",
    identity: "Identitätsprüfung für die API verwalten",
  },
  submit: {
    title: "Erstattung prüfen lassen",
    description:
      "Schilder uns den Vorgang. Bitte gib keine Kartennummern oder Ausweisdokumente an.",
    message: "Was ist passiert?",
    send: "Einspruch einreichen",
    done: "Dein Einspruch ist eingegangen.",
  },
  review: {
    title: "Einsprüche gegen Sicherheitserstattungen",
    description:
      "Prüfe Einsprüche zu Zahlungen, die aus Sicherheitsgründen erstattet wurden.",
    allStatuses: "Alle Status",
    clearFilters: "Filter zurücksetzen",
    empty: "Zu diesen Filtern gibt es keine Einsprüche.",
    customer: "Konto-ID",
    identity: "Identitätsprüfung für die API",
    noIdentity: "Keine Prüfung vorhanden",
    submittedAt: "Eingang am",
    decidedAt: "Entschieden am",
    reviewer: "ID der prüfenden Person",
    deletedReviewer: "Konto gelöscht",
    decide: "Über Einspruch entscheiden",
    decideDescription: "Halte die Entscheidung mit ihrer Begründung fest.",
    note: "Prüfvermerk",
    noteHint:
      "Halte fest, worauf deine Entscheidung beruht. Der Vermerk bleibt intern.",
    save: "Entscheidung speichern",
    saved: "Entscheidung gespeichert.",
  },
  fields: {
    transaction: "Zahlungs-ID",
    status: "Status",
    page: "Seite",
    more: "Weitere Ergebnisse",
    appealId: "Einspruchs-ID",
    decision: "Entscheidung",
  },
  status: {
    pending: "Prüfung steht aus",
    approved: "Stattgegeben",
    rejected: "Abgelehnt",
  },
  decision: {
    approve: "Einspruch stattgeben",
    reject: "Einspruch ablehnen",
  },
  paging: {
    previous: "Vorherige Seite",
    next: "Nächste Seite",
  },
  errors: {
    validation: "Prüfe deine Eingaben und versuche es erneut.",
    network: "Verbindung unterbrochen. Versuche es erneut.",
    unauthorized: "Melde dich an, um fortzufahren.",
    forbidden: "Für die Prüfung von Einsprüchen brauchst du Adminrechte.",
    notFound: "Dieser Einspruch wurde nicht gefunden.",
    ineligible: "Für diese Zahlung kannst du keinen Einspruch einreichen.",
    selfReview:
      "Deinen Einspruch muss eine andere Person mit Adminrechten prüfen.",
    conflict: "Zu diesem Einspruch liegt bereits eine Entscheidung vor.",
    server:
      "Die Anfrage konnte nicht abgeschlossen werden. Versuche es erneut.",
    unsaved: "Du hast ungespeicherte Änderungen.",
  },
};
