import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    supportTickets: "Support-Tickets",
    bugReports: "Fehlermeldungen",
    featureRequests: "Funktionswünsche",
    supportQueue: "Support-Warteschlange",
  },

  enums: {
    assignee: {
      me: "Mir zugewiesen",
      unassigned: "Nicht zugewiesen",
    },
    category: {
      bug: "Fehler",
      featureRequest: "Funktionswunsch",
      question: "Frage",
      billing: "Abrechnung",
      other: "Sonstiges",
    },
    author: {
      user: "Kunde",
      support: "Support",
      note: "Interne Notiz",
    },
    replyKind: {
      reply: "Antwort an den Kunden",
      note: "Interne Notiz",
      userEmail: "E-Mail des Kunden",
    },
  },

  /** Contact status values, labelled in this scope too. */
  status: {
    new: "Offen",
    inProgress: "In Bearbeitung",
    waitingForUser: "Wartet auf Kunden",
    resolved: "Gelöst",
    closed: "Geschlossen",
  },
  /** Contact priority values, labelled in this scope too. */
  priority: {
    low: "Niedrig",
    medium: "Mittel",
    high: "Hoch",
    urgent: "Dringend",
  },
  /** Contact form subjects, labelled in this scope too. */
  subject: {
    helpSupport: "Hilfe & Support",
    generalInquiry: "Allgemeine Anfrage",
    technicalSupport: "Technischer Support",
    accountQuestion: "Kontofrage",
    billingQuestion: "Abrechnungsfrage",
    salesInquiry: "Vertriebsanfrage",
    featureRequest: "Feature-Anfrage",
    bugReport: "Fehlerbericht",
    feedback: "Feedback",
    complaint: "Beschwerde",
    partnership: "Partnerschaft",
    other: "Sonstiges",
  },

  fields: {
    assignee: "Zuständig",
    supportAgents: "Support-Team",
    accessToken: {
      label: "Zugangstoken",
      description:
        "Aus dem Ticket-Link in einer Support-Mail. Öffnet genau dieses Ticket ohne Anmeldung.",
    },
    id: "ID",
    ticketId: {
      label: "Ticket",
      description: "Ticketnummer wie T-42 oder die Ticket-ID.",
      placeholder: "T-42",
    },
    ticketRef: "Ticket",
    ticketUrl: "Ticket-Link",
    title: "Titel",
    category: "Kategorie",
    status: "Status",
    priority: "Priorität",
    subject: "Betreff im Kontaktformular",
    messageCount: "Nachrichten",
    lastMessagePreview: "Letzte Nachricht",
    lastMessageAuthor: "Zuletzt von",
    lastActivityAt: "Letzte Aktivität",
    createdAt: "Eröffnet",
    authorType: "Von",
    authorName: "Name",
    body: "Nachricht",
    emailDelivered: "E-Mail zugestellt",
    sourceMailbox: "Postfach",
    requesterName: "Kunde",
    requesterEmail: "E-Mail",
    isGuest: "Gast",
    waitingOnSupport: "Antwort fällig",
    userId: "Benutzer-ID",
    leadId: "Lead-ID",
    locale: "Sprache",
    page: "Gesendet von Seite",
  },

  list: {
    title: "Meine Support-Tickets",
    titleShort: "Support-Tickets",
    description:
      "Ihre Fehlermeldungen, Funktionswünsche und Fragen an den Support, mit Status und letzter Antwort. Antworten finden Sie hier, Sie müssen nicht Ihr Postfach durchsuchen.",
    openCount: "Offene Tickets",
    status: {
      label: "Status",
      description: "Nur Tickets mit diesen Status anzeigen.",
      placeholder: "Alle Status",
    },
    success: {
      title: "Tickets geladen",
      description: "Ihre Support-Tickets sind auf dem neuesten Stand.",
    },
  },

  detail: {
    title: "Support-Ticket",
    titleShort: "Ticket",
    description:
      "Eines Ihrer Support-Tickets mit dem gesamten Verlauf: Ihre Nachrichten und jede Antwort des Supports.",
    success: {
      title: "Ticket geladen",
      description: "Der gesamte Verlauf wird angezeigt.",
    },
  },

  reply: {
    title: "Auf ein Support-Ticket antworten",
    titleShort: "Antworten",
    description:
      "Schreiben Sie eine Nachricht zu einem Ihrer Support-Tickets. Ein gelöstes oder geschlossenes Ticket wird wieder geöffnet, und der Support erhält Ihre Nachricht.",
    message: {
      label: "Nachricht",
      description: "Was Sie dem Support mitteilen möchten.",
      placeholder: "Ihre Antwort…",
    },
    response: {
      success:
        "Ihre Nachricht steht im Ticket {{ticketRef}}. Der Support hat sie erhalten.",
    },
    success: {
      title: "Nachricht gesendet",
      description: "Der Support hat Ihre Nachricht erhalten.",
    },
  },

  resolve: {
    title: "Support-Ticket als gelöst markieren",
    titleShort: "Als gelöst markieren",
    description:
      "Bestätigen Sie, dass eines Ihrer Support-Tickets gelöst ist. Es wird als gelöst geschlossen; eine neue Nachricht öffnet es wieder.",
    response: {
      success:
        "Ticket {{ticketRef}} ist gelöst. Mit einer neuen Nachricht öffnen Sie es jederzeit wieder.",
    },
    success: {
      title: "Ticket gelöst",
      description:
        "Schön, dass es funktioniert. Das Ticket ist als gelöst geschlossen.",
    },
  },

  autoResolve: {
    title: "Ruhende Support-Tickets automatisch lösen",
    titleShort: "Tickets automatisch lösen",
    description:
      "Setzt Tickets, die seit 7 Tagen ohne Antwort auf den Kunden warten, auf gelöst. Schreibt der Kunde später, öffnet sich das Ticket wieder. Läuft täglich.",
    dryRun: {
      label: "Probelauf",
      description: "Nur fällige Tickets zählen, nichts ändern.",
    },
    resolved: "Gelöst",
    due: "Fällig",
    success: {
      title: "Durchlauf beendet",
      description: "Ruhende Tickets sind auf gelöst gesetzt.",
    },
    taskName: "Support-Tickets: automatisch lösen",
    taskDescription:
      "Täglich: Tickets, die seit 7 Tagen ohne Kundenantwort warten, auf gelöst setzen.",
  },

  notes: {
    feedbackNoAccount:
      "Kein Konto am Ticket, daher keine 800 Feedback-Credits. Nach der Konto-E-Mail fragen und die Credits von Hand gutschreiben.",
  },
  mailSync: {
    reviewedMatches: "Geprüfte Zuordnungen (Ticket und Message-ID je Zeile)",
    title: "Antworten aus dem Postfach in Tickets ablegen",
    titleShort: "Ticket-Mailabgleich",
    description:
      "Liest Gesendet-Ordner und Posteingang der Support-Postfächer und legt jede Mail zwischen Support und dem Kunden eines Tickets in diesem Ticket ab: Antworten aus dem Mailprogramm und die Rückmeldungen des Kunden darauf. Zuordnung zuerst über die Kennung [#T-42] oder den Mailverlauf, sonst über die Adresse des Kunden, solange das Ticket offen ist. Ein neues Ticket wartet danach auf den Kunden. Nur lesend, läuft alle 5 Minuten. Für ältere Tickets mehr Tage einstellen.",
    dryRun: {
      label: "Testlauf",
      description: "Nur melden, was abgelegt würde. Nichts ändern.",
    },
    days: {
      label: "Tage zurück",
      description:
        "So viele Tage zurück werden beide Ordner gelesen. 2 im regulären Lauf, mehr zum Nachtragen älterer Tickets.",
    },
    mailboxes: "Postfächer",
    listed: "Gefundene Mails",
    repliesFiled: "Abgelegte Antworten",
    answersFiled: "Abgelegte Kundenantworten",
    alreadyOnTicket: "Schon im Ticket",
    feedbackCreditsGranted: "Feedback-Credits vergeben",
    ticketRefs: "Tickets",
    failedMailboxes: "Nicht erreichbare Postfächer",
    success: {
      title: "Postfächer abgeglichen",
      description: "Jede Antwort an den Kunden steht im Ticket.",
    },
    taskName: "Support-Tickets: Antworten aus dem Postfach abgleichen",
    taskDescription:
      "Alle 5 Minuten: Antworten aus den Support-Postfächern und die Rückmeldungen der Kunden darauf in ihre Tickets übernehmen.",
    errors: {
      notConfigured:
        "Auf dieser Instanz ist kein Support-Postfach eingerichtet.",
      mailbox:
        "Die Support-Postfächer ließen sich nicht lesen. Fehlerprotokoll prüfen.",
    },
  },
  mailIntake: {
    title: "Mail-Antworten von Kunden den Tickets zuordnen",
    titleShort: "Ticket-Mail-Eingang",
    description:
      "Liest ungelesene Mails im Support-Postfach mit Ticket-Kennung wie [#T-42]. Ist der Absender der Kunde des Tickets, landet der neue Text als seine Nachricht im Ticket, das Ticket geht wieder auf und die Mail wird als gelesen markiert. Alle anderen Mails bleiben ungelesen. Läuft alle 5 Minuten.",
    dryRun: {
      label: "Testlauf",
      description: "Nur melden, was zugeordnet würde. Nichts ändern.",
    },
    limit: {
      label: "Mails pro Durchlauf",
      description:
        "So viele der neuesten ungelesenen Ticket-Mails liest ein Durchlauf.",
    },
    scanned: "Gelesene Mails",
    filed: "Im Ticket abgelegt",
    skipped: "Ungelesen gelassen",
    ticketRefs: "Tickets",
    success: {
      title: "Postfach geprüft",
      description: "Die Antworten der Kunden stehen in ihren Tickets.",
    },
    taskName: "Support-Tickets: Mail-Antworten zuordnen",
    taskDescription:
      "Alle 5 Minuten: Kundenantworten aus dem Support-Postfach in ihre Tickets übernehmen.",
    errors: {
      notConfigured:
        "Auf dieser Instanz ist kein Support-Postfach eingerichtet.",
      mailbox:
        "Das Support-Postfach ließ sich nicht lesen. Fehlerprotokoll prüfen.",
    },
  },
  admin: {
    list: {
      title: "Support-Warteschlange",
      titleShort: "Support-Warteschlange",
      description:
        "Alle Support-Tickets aus dem Kontaktformular und dem Kontakt-Tool der KI. Nach Status, Kategorie und Priorität filtern; Ticket öffnen, um zu antworten.",
      countsByStatus: "Tickets je Status",
      summary:
        "{{open}} offen · {{waiting}} warten auf Kunden · {{done}} erledigt",
      empty: "Keine Tickets passen zu diesen Filtern.",
      search: {
        label: "Suche",
        description: "Name, E-Mail, Nachrichtentext oder Ticketnummer.",
        placeholder: "T-42, Name oder Text…",
      },
      category: {
        label: "Kategorie",
        description: "Nur diese Kategorien anzeigen.",
        placeholder: "Alle Kategorien",
      },
      priority: {
        label: "Priorität",
        description: "Nur diese Prioritäten anzeigen.",
        placeholder: "Alle Prioritäten",
      },
      assignee: {
        label: "Zuständigkeit",
        description: "Nur Tickets, die dir oder noch niemandem gehören.",
        placeholder: "Alle",
      },
      presets: {
        mine: "Meine Tickets",
        unassigned: "Ohne Zuständigen",
        needsReply: "Antwort fällig",
        waiting: "Wartet auf Kunden",
        bugs: "Fehler",
        features: "Funktionswünsche",
      },
      success: {
        title: "Warteschlange geladen",
        description: "Die Support-Warteschlange ist auf dem neuesten Stand.",
      },
    },
    detail: {
      title: "Support-Ticket (Support-Ansicht)",
      titleShort: "Ticket",
      description:
        "Ein Ticket aus Sicht des Supports: Kundendaten, gesamter Verlauf und interne Notizen.",
      success: {
        title: "Ticket geladen",
        description: "Verlauf und Notizen werden angezeigt.",
      },
    },
    update: {
      assignee: {
        description:
          "Admin im Support, dem das Ticket gehört. Leer entfernt die Zuständigkeit. Die erste Antwort auf ein Ticket ohne Zuständigen weist es der antwortenden Person zu.",
      },
      title: "Support-Ticket bearbeiten",
      titleShort: "Ticket bearbeiten",
      description: "Status, Priorität oder Kategorie eines Tickets ändern.",
      status: {
        description: "Neuer Status. Der Kunde sieht ihn in seinem Ticket.",
      },
      priority: {
        description: "Wie dringend das für den Support ist.",
      },
      category: {
        description:
          "Fehler, Funktionswunsch, Frage, Abrechnung oder Sonstiges.",
      },
      success: {
        title: "Ticket aktualisiert",
        description: "Die Änderung ist gespeichert.",
      },
    },
    reply: {
      title: "Auf ein Support-Ticket antworten (Support)",
      titleShort: "Support-Antwort",
      description:
        "Ein Kundenticket beantworten: Die Antwort wird im Ticket gespeichert und dem Kunden mit einem Link dorthin gemailt. Art 'Interne Notiz' für eine interne Notiz, 'E-Mail des Kunden', um eine Mail des Kunden abzulegen. Die Mail geht aus dem Support-Postfach raus, die Antwort des Kunden landet also wieder beim Support. Mit diesem Tool beantwortet der Support Tickets.",
      body: {
        label: "Nachricht",
        description: "Antwort, Notiz oder der Text der Kundenmail.",
        placeholder: "Antwort schreiben…",
      },
      kind: {
        label: "Art",
        description:
          "Eine Antwort geht per Mail an den Kunden. Eine interne Notiz bleibt beim Support. 'E-Mail des Kunden' legt eine Mail ab, die er geschickt hat.",
      },
      status: {
        label: "Status danach",
        description:
          "Leer lassen: Eine Antwort setzt 'Wartet auf Kunden', eine abgelegte Kundenmail öffnet das Ticket wieder, eine Notiz lässt den Status unverändert.",
      },
      skipFeedbackCredits: {
        label: "Keine Feedback-Credits (Spam oder Duplikat)",
        description:
          "Fehlerberichte und Feature-Wünsche angemeldeter Nutzer bringen mit der ersten Antwort 800 Credits. Bei Spam oder Duplikaten anhaken.",
      },
      feedbackCredits: "Gutgeschriebene Feedback-Credits",
      response: {
        mailed:
          "Antwort in {{ticketRef}} gespeichert und an den Kunden gemailt.",
        noAddress:
          "Antwort in {{ticketRef}} gespeichert. Der Kunde hat keine E-Mail-Adresse hinterlassen und sieht sie nur im Ticket.",
        mailFailed:
          "Antwort in {{ticketRef}} gespeichert, aber die Mail an den Kunden ist fehlgeschlagen. Prüfen Sie das Fehlerprotokoll und senden Sie erneut.",
        note: "Interne Notiz in {{ticketRef}} gespeichert.",
        userEmail: "Mail des Kunden in {{ticketRef}} abgelegt.",
      },
      success: {
        title: "Im Ticket gespeichert",
        description: "Die Nachricht steht im Ticket.",
      },
    },
  },

  widget: {
    customerSupportActivity: "Supportanfragen",
    unassigned: "Niemand",
    assigneeMe: "{{name}} (ich)",
    loading: "Ticket wird geladen…",
    you: "Sie",
    supportBy: "Support · {{name}}",
    noteBy: "Interne Notiz · {{name}}",
    waitingForYou: "Wartet auf Ihre Antwort",
    waitingHint:
      "Der Support hat geantwortet. Ist das Problem noch nicht gelöst, antworten Sie unten, dann wird das Ticket wieder geöffnet.",
    markSolved: "Problem gelöst",
    autoResolveHint:
      "Kommt binnen {{days}} Tagen keine Antwort, schließen wir es als gelöst.",
    backToList: "Alle Tickets",
    openedOn: "Eröffnet am {{date}}",
    send: "Senden",
    sending: "Wird gesendet…",
    save: "Speichern",
    saving: "Wird gespeichert…",
    replyHint: "Der Support sieht Ihre Antwort sofort.",
    reopenHint:
      "Dieses Ticket ist geschlossen. Mit einer Antwort öffnen Sie es wieder.",
    filters: {
      all: "Alle",
      open: "Offen",
      waiting: "Wartet auf Sie",
      done: "Erledigt",
    },
    newTicket: "Neues Ticket",
    emptyTitle: "Noch keine Support-Tickets",
    emptyHint:
      "Fehlermeldungen, Funktionswünsche und Fragen an den Support erscheinen hier, mit jeder Antwort.",
    openTicket: "Ticket {{ticketRef}} öffnen",
    guest: "Gast",
    noEmail: "Keine E-Mail angegeben",
    noPriority: "Keine Priorität",
    account: "Konto",
    requester: "Kunde",
    triage: "Einordnung",
    mailDelivered: "An den Kunden gemailt",
    mailFailed: "Mail an den Kunden fehlgeschlagen",
    sentByMail: "Per Mail gesendet von {{mailbox}}",
    receivedByMail: "Per Mail eingegangen bei {{mailbox}}",
    composer: {
      reply: {
        placeholder: "Dem Kunden antworten…",
        send: "Antwort senden",
        hint: "Geht an {{email}} und ins Ticket.",
        noEmail: "Keine E-Mail hinterlegt: Der Kunde sieht das nur im Ticket.",
      },
      note: {
        placeholder: "Notiz für das Support-Team…",
        send: "Notiz speichern",
      },
      userEmail: {
        placeholder: "Mail des Kunden einfügen…",
        send: "Kundenmail ablegen",
      },
    },
  },

  email: {
    reply: {
      subject: "{{tag}} Re: {{title}}",
      title: "Neue Antwort vom Support zu Ticket {{ticketRef}}",
      previewText: "Neue Antwort zu: {{title}}",
      greeting: "Hallo {{name}},",
      intro:
        "der Support hat auf Ihr Ticket {{ticketRef}} ({{title}}) geantwortet:",
      cta: "Ticket öffnen",
      answerHint:
        "Antworten Sie auf der Ticketseite oder direkt auf diese Mail. Lassen Sie dabei die Ticketnummer im Betreff stehen.",
    },
    userMessage: {
      subject: "{{tag}} Neue Nachricht von {{name}}: {{title}}",
      title: "Neue Nachricht in Ticket {{ticketRef}}",
      previewText: "{{name}} hat in sein Ticket geschrieben",
      intro:
        "{{name}} hat eine Nachricht zu Ticket {{ticketRef}} ({{title}}) hinzugefügt:",
      cta: "Ticket öffnen",
    },
  },

  emailTemplates: {
    category: "Support-Tickets",
    reply: {
      name: "Antwort auf Support-Ticket",
      description:
        "Die Antwort des Supports an einen Kunden, mit Ticket-Link und Ticketnummer im Betreff.",
    },
    userMessage: {
      name: "Support-Ticket: neue Kundennachricht",
      description:
        "Informiert den Support, dass ein Kunde eine Nachricht zu seinem Ticket hinzugefügt hat.",
    },
  },

  errors: {
    assigneeNotSupport: "Nur Admins im Support können ein Ticket übernehmen.",
    ticketNotFound: "Kein Ticket {{ticketId}} für dieses Konto gefunden.",
    database:
      "Das Ticket konnte nicht gelesen oder gespeichert werden: {{error}}",
    messageNotSaved:
      "Die Nachricht wurde nicht gespeichert. Bitte versuchen Sie es erneut.",
    nothingToUpdate:
      "Geben Sie einen Status, eine Priorität oder eine Kategorie zum Ändern an.",
    validation: {
      title: "Eingaben prüfen",
      description: "Einige Felder fehlen oder sind ungültig.",
    },
    network: {
      title: "Verbindungsproblem",
      description:
        "Die Anfrage hat den Server nicht erreicht. Bitte versuchen Sie es erneut.",
    },
    unauthorized: {
      title: "Anmeldung erforderlich",
      description: "Melden Sie sich an, um Ihre Support-Tickets zu sehen.",
    },
    forbidden: {
      title: "Kein Zugriff",
      description: "Ihr Konto darf das nicht öffnen.",
    },
    notFound: {
      title: "Ticket nicht gefunden",
      description:
        "Dieses Ticket gibt es nicht oder es gehört zu einem anderen Konto.",
    },
    serverError: {
      title: "Serverfehler",
      description:
        "Bei uns ist etwas schiefgelaufen. Versuchen Sie es in einer Minute erneut.",
    },
    unknown: {
      title: "Unerwarteter Fehler",
      description: "Etwas ist schiefgelaufen. Bitte versuchen Sie es erneut.",
    },
    unsavedChanges: {
      title: "Ungespeicherte Änderungen",
      description: "Senden oder verwerfen Sie zuerst Ihre Nachricht.",
    },
    conflict: {
      title: "Ticket wurde geändert",
      description:
        "Jemand hat dieses Ticket gerade aktualisiert. Laden Sie neu und versuchen Sie es erneut.",
    },
  },
};
