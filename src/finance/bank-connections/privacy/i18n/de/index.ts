import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Privatsphäre bei Bankkonten",
  description:
    "Prüfen Sie gemischte Kontobewegungen vor der Übernahme in die Buchhaltung.",
  connection: "Bankverbindung",
  empty: "Für diese Verbindung gibt es keine offenen Prüfungen.",
  selectConnection:
    "Wählen Sie eine Bankverbindung, um ihre Einstellungen zu öffnen.",
  policy: "Datenschutzeinstellungen",
  policyDescription:
    "Legen Sie fest, welche Bankbewegungen in die Buchhaltung gelangen.",
  mode: "Kontomodus",
  retention: "Aufbewahrung in Tagen",
  rules: "Regeln",
  rulesUsed: "{{count}} von {{max}} Regeln belegt",
  rulesSearch: "Regeln durchsuchen",
  rulesPrevious: "Zurück",
  rulesNext: "Weiter",
  rulesPage: "Seite {{page}} von {{pages}}",
  suggestions: "Vorgeschlagene Lieferanten",
  inbox: "Offene Prüfungen",
  decision: "Entscheidung über die Buchung",
  decisionDescription:
    "Übernehmen Sie die Bewegung als geschäftlich oder löschen Sie die Details als privat.",
  operation: "Regelaktion",
  ruleField: "Prüffeld",
  ruleMatch: "Vergleich",
  literal: "Suchtext",
  outcome: "Ergebnis",
  ruleSupplier: "Lieferant für die Summen (optional)",
  chooseSupplier: "Lieferant auswählen",
  clearSupplier: "Lieferant entfernen",
  identity: "Kennung der Bewegung",
  always: "Diese Entscheidung immer auf genau diesen Zahlungspartner anwenden",
  apply: "Anwenden",
  saved: "Gespeichert",
  ruleSaved: "Regel gespeichert",
  ruleFailed:
    "Die Entscheidung wurde gespeichert. Die Regel konnte nicht gespeichert werden.",
  addSuggestion: "Als Geschäftsregel hinzufügen",
  editPolicy: "Datenschutz bearbeiten",
  editRule: "Regel hinzufügen oder ändern",
  approving: "Geschäftliche Übernahme ausstehend",
  privateAction: "Privat",
  businessAction: "Geschäftlich",
  expires: "Läuft am {{date}} ab",
  businessExplanation:
    "Im Geschäftskontomodus gelangen neue Bewegungen ohne Regel direkt in die Buchhaltung.",
  privateExplanation:
    "Im Privatkonto-Modus entsteht kein geschäftlicher Banksaldo: Freigegebene Betriebsbewegungen werden direkt als Privateinlage oder Privatentnahme gebucht.",
  modes: {
    mixed: "Gemischtes Konto",
    business: "Reines Geschäftskonto",
    private: "Privatkonto (Einlage/Entnahme)",
  },
  outcomes: {
    business: "Geschäftlich",
    private: "Privat",
  },
  ruleFields: {
    counterparty: "Zahlungspartner",
    iban: "IBAN",
    description: "Beschreibung",
  },
  matches: {
    equals: "Genau gleich",
    contains: "Enthält",
    startsWith: "Beginnt mit",
  },
  operations: {
    policy: "Einstellungen ändern",
    set: "Regel hinzufügen oder ersetzen",
    remove: "Regel entfernen",
  },
  errors: {
    rulesFull:
      "Für diese Bankverbindung gibt es schon {{max}} Regeln. Löschen Sie Regeln, die Sie nicht mehr brauchen, und legen Sie dann die neue an.",
    forbidden: "Diese Bankverbindung gehört Ihnen nicht.",
    invalid: "Prüfen Sie die Eingaben und versuchen Sie es erneut.",
    conflict: "Die Bewegung wurde geändert oder der Beleg ist abgelaufen.",
    unavailable: "Der Datenschutzvorgang konnte nicht abgeschlossen werden.",
    import: "Die freigegebene Bewegung konnte nicht übernommen werden.",
  },
  firstSetupHint:
    "Der Privatsphäre-Filter ist an. Umsätze, die zu Ihren Geschäftsregeln passen, kommen ins Hauptbuch. Unbekannte warten 30 Tage im Prüfeingang, private werden gelöscht.",
  ruleLiteral: "Erkennen an",
  ruleLiteralHint:
    "Kürzen Sie auf den Teil, der immer vorkommt, etwa UAI bei einer Kartenzahlung.",
  autoMatched: "Einer Rechnung zugeordnet",
  progress: "{{done}} von {{total}} einsortiert",
  sentToBooks: "{{name}} ist in der Buchhaltung",
  keptPrivate: "{{name}} bleibt privat, Details gelöscht",
  matchedBill: "einer Rechnung zugeordnet",
  inboxDone: "Nichts mehr zu prüfen",
  inboxDoneHint:
    "Neue unbekannte Umsätze landen nach jedem Import hier und bleiben 30 Tage.",
  unnamed: "Bankumsatz",
  remember: "Für das nächste Mal merken",
  supplierSuggested: "Aus dem Buchungstext vorgeschlagen.",
  laterAction: "Später",
  upNext: "Als Nächstes ({{count}})",
};
