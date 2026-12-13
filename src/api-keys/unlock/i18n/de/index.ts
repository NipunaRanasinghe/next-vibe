import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "API-Zugang",
  enums: {
    unlockSource: {
      noCardPayment: "Keine Kartenzahlung",
      waitingPeriod: "Wartezeit abgelaufen",
      verified: "Ausweis geprüft",
      admin: "Admin-Konto",
      locked: "Eingeschränkt",
    },
    verificationStatus: {
      pending: "Wartet auf Prüfung",
      approved: "Freigegeben",
      rejected: "Abgelehnt",
    },
    verificationKind: {
      idCheck: "Ausweisprüfung",
      appeal: "Überprüfungsantrag",
    },
    unlockHold: {
      paymentRisk: "Identitätsprüfung nach Kartenzahlung erforderlich",
      rejectedCheck: "Ausweisprüfung abgelehnt",
      awaitingCardPayment:
        "Nach einer Erstattung: wartet auf eine neue Kartenzahlung",
    },
    documentType: {
      passport: "Reisepass",
      idCard: "Personalausweis",
      drivingLicence: "Führerschein",
    },
    rejectReason: {
      nameMismatch:
        "der Name stimmt nicht mit dem Namen aus der Kartenzahlung überein",
      unreadable: "das Foto ist zu unscharf oder angeschnitten",
      notAnId:
        "die Datei zeigt keinen Reisepass, Personalausweis oder Führerschein",
      expired: "das Dokument ist abgelaufen",
      other: "auf diesem Foto konnten wir es nicht bestätigen",
    },
    decision: {
      approve: "Freigeben",
      reject: "Ablehnen",
    },
  },
  errors: {
    validation: {
      title: "Eingaben prüfen",
      description: "Einige Felder fehlen oder sind ungültig.",
    },
    unauthorized: {
      title: "Bitte zuerst anmelden",
      description:
        "Melde dich an, um deinen API-Zugang zu sehen oder freizuschalten.",
    },
    server: {
      title: "Fehler auf unserer Seite",
      description:
        "Das hat nicht geklappt. Versuch es in einer Minute noch mal.",
    },
    unknown: {
      title: "Unerwarteter Fehler",
      description: "Etwas ist schiefgelaufen. Versuch es noch mal.",
    },
    network: {
      title: "Keine Verbindung",
      description: "Prüfe deine Verbindung und versuch es noch mal.",
    },
    forbidden: {
      title: "Nicht erlaubt",
      description: "Dein Konto darf das nicht.",
    },
    notFound: {
      title: "Nicht gefunden",
      description: "Wir finden dieses Konto oder diese Ausweisprüfung nicht.",
    },
    conflict: {
      title: "Gerade nicht möglich",
      description:
        "Das passt nicht zum aktuellen Stand. Lade neu und versuch es noch mal.",
    },
    unsaved: {
      title: "Ungespeicherte Änderungen",
      description: "Sende oder verwirf zuerst deine Änderungen.",
    },
  },
  status: {
    title: "API-Freischaltung",
    titleShort: "API-Freischaltung",
    description:
      "Warum deine API-Nutzung begrenzt ist, wann sie freigeschaltet wird und wie du sie per Ausweisprüfung sofort freischaltest.",
    response: {
      status: "Freischaltungsstatus",
    },
    success: {
      title: "Status geladen",
      description: "Dein API-Freischaltungsstatus ist aktuell.",
    },
    widget: {
      paymentRiskTitle: "API-Zugang per Ausweis freischalten",
      paymentRiskWhy:
        "Mit gestohlenen Karten wurden Credits gekauft, deshalb brauchst du für die API eine erfolgreiche Ausweisprüfung oder einen bestätigten Einspruch. Hier im Chat kannst du weitermachen.",
      paymentRiskError:
        "Um Käufe mit gestohlenen Karten zu verhindern, bitten wir dich um eine Ausweisprüfung unter {{url}}.",
      paymentRiskVerify: "Identitätsprüfung starten",
      paymentRiskSupport: "Hilfe bei der Identitätsprüfung anfragen",
      lockedTitle: "Deine API-Nutzung ist vorerst begrenzt",
      why: "Mit gestohlenen Karten wurden Credits gekauft, deshalb ist die API erst {{days}} Tage nach deiner ersten Kartenzahlung voll nutzbar. Mit einer erfolgreichen Ausweisprüfung geht es früher.",
      meanwhile:
        "Während der Wartezeit teilen sich die API und verbundene Instanzen ein Limit von {{cap}} Credits. Hier im Chat kannst du deine Credits weiter nutzen.",
      usedInWindow:
        "{{spent}} von {{cap}} Credits über die API und verbundene Instanzen verbraucht",
      trusted:
        "Dazu kommen {{credits}} Credits aus Krypto-Zahlungen oder Geschenken, die die API voll nutzen kann.",
      unlocksAt:
        "Wird am {{date}} automatisch freigeschaltet (noch {{remaining}}).",
      remainingDays: "{{count}} Tage",
      remainingHours: "{{count}} Std.",
      whyNoId:
        "Mit gestohlenen Karten wurden Credits gekauft, deshalb ist die API erst {{days}} Tage nach deiner ersten Kartenzahlung voll nutzbar.",
      afterRefund:
        "Eine Zahlung auf diesem Konto wurde erstattet oder angefochten. Die volle API wird {{days}} Tage nach deiner nächsten Kartenzahlung freigeschaltet. Krypto-Zahlungen gelten sofort für die API.",
      rejectedHold:
        "Deine Ausweisprüfung wurde abgelehnt, deshalb schaltet sich dieses Konto nicht von selbst frei. Du kannst uns bitten, die Entscheidung zu überprüfen.",
      appealPending:
        "Du hast am {{date}} um eine erneute Prüfung gebeten. Jemand aus unserem Team liest deine Nachricht und schickt dir das Ergebnis per E-Mail.",
      appealRejected:
        "Wir haben deinen Antrag geprüft und können die API nicht freischalten.",
      appealRejectedReason:
        "Wir haben deinen Antrag geprüft und können die API nicht freischalten: {{reason}}.",
      appealHint:
        "Haben wir etwas übersehen? Schreib uns, was wir wissen sollten, damit jemand aus unserem Team deinen Fall prüfen kann.",
      appealCta: "Überprüfung beantragen",
      appealLater:
        "Eine neue Überprüfung kannst du ab dem {{date}} beantragen.",
      idCheckSoon: "Die Ausweisprüfung kommt bald.",
      code: "Dein Code für das Selfie:",
      codeHow:
        "Schreib diesen Code von Hand auf einen Zettel. Mach dann ein Selfie, auf dem du deinen Ausweis und den Zettel hältst: Gesicht, Ausweis und Code müssen lesbar sein. Beispiel: ein Zettel mit {{example}} neben deinem Reisepass.",
      codeExpires: "Gültig bis {{date}}. Danach bekommst du einen neuen Code.",
      pending:
        "Deine Ausweisprüfung ist am {{date}} eingegangen. Unsere KI-Assistentin Thea prüft sie und du bekommst das Ergebnis per E-Mail.",
      rejected: "Deine Ausweisprüfung wurde abgelehnt: {{reason}}.",
      verifyCta: "Jetzt per Ausweis freischalten",
      unlockedTitle: "Voller API-Zugang",
      source: {
        noCardPayment:
          "Auf diesem Konto gibt es keine Kartenzahlung, also auch nichts freizuschalten.",
        waitingPeriod:
          "Freigeschaltet: Deine erste Kartenzahlung liegt mehr als {{days}} Tage zurück.",
        verified: "Freigeschaltet durch deine bestätigte Ausweisprüfung.",
        appeal: "Freigeschaltet nach Prüfung deines Antrags.",
        admin: "Admin-Konto: nie begrenzt.",
      },
      loading: "API-Status wird geladen…",
      remoteRiskError:
        "Um Creditkäufe mit gestohlenen Karten zu verhindern, bittet dich der verbundene Anbieter um eine Ausweisprüfung unter {{url}}.",
      remoteAllowanceError:
        "Der verbundene Anbieter begrenzt den Verbrauch, um Käufe mit gestohlenen Karten zu verhindern, und die verbleibenden {{remaining}} Credits reichen für diese Anfrage nicht aus ({{url}}).",
      remoteVerify: "Zur Ausweisprüfung",
      remoteReviewPrivacy:
        "Die KI-Assistentin Thea prüft deinen Ausweis und dein Selfie anhand deiner Kartenzahlung und deines Einmalcodes, und mit der Entscheidung startet die Löschung der Fotos aus dem Prüfpostfach.",
      reviewPrivacy:
        "Unsere KI-Assistentin Thea prüft deinen Ausweis und dein Selfie anhand deiner Kartenzahlung und deines Einmalcodes. Mit der Entscheidung startet die Löschung der Bilder aus dem Prüfpostfach, und du kannst die Entscheidung von einem Menschen prüfen lassen.",
      remoteErrorWithPrivacy: "{{reason}} {{privacy}}",
    },
  },
  submit: {
    title: "API per Ausweisprüfung freischalten",
    titleShort: "Ausweisprüfung",
    description:
      "Wir prüfen Ausweise, weil mit gestohlenen Karten Credits gekauft wurden. Unsere KI-Assistentin Thea prüft Ausweis und Selfie anhand der Kartenzahlung und des Einmalcodes, und mit der Entscheidung startet die Löschung der Bilder aus dem Prüfpostfach.",
    intro:
      "Wir prüfen Ausweise, weil mit gestohlenen Karten Credits gekauft wurden. Schick uns ein Foto deines Reisepasses, Personalausweises oder Führerscheins und ein Selfie mit dem Dokument und dem Code.",
    privacy: {
      title: "Was mit deinem Foto passiert",
      aiReview:
        "Unsere KI-Assistentin Thea gleicht den Namen auf dem Ausweis mit der Kartenzahlung ab, vergleicht dein Gesicht mit dem Ausweisfoto und prüft den handschriftlichen Code. Dann entscheidet Thea über die Freigabe.",
      provider:
        "Für die KI-Prüfung verarbeitet Anthropic (USA) die Fotos und die Prüfdaten direkt oder über OpenRouter.",
      human:
        "Wenn Thea deine Prüfung ablehnt, kannst du die Entscheidung hier von einem Menschen überprüfen lassen.",
      noStorage:
        "Die Bilder gehen in unser Prüfpostfach. In unserer Datenbank führen wir den Prüfvermerk.",
      deletion:
        "Mit der Entscheidung startet die Löschung der E-Mail mit deinen Bildern aus unserem Prüfpostfach. Wir behalten den Prüfvermerk und einen digitalen Fingerabdruck der Datei, um dieselbe Datei bei mehreren Konten zu erkennen.",
      redact:
        "Du kannst die Ausweisnummer schwärzen. Lass Name, Foto, Dokumentart und Ablaufdatum sichtbar.",
      linkPrefix: "Alle Details:",
      link: "Datenschutzerklärung, Ausweisprüfung für die API",
    },
    fields: {
      documentType: {
        label: "Dokument",
        description: "Welches Dokument auf dem Foto zu sehen ist.",
      },
      document: {
        label: "Foto des Dokuments",
        description:
          "JPG, PNG, WebP, HEIC oder PDF, bis 8 MB. Die Seite mit deinem Namen und Foto.",
        validation: {
          required: "Füge ein Foto deines Dokuments hinzu.",
          tooLarge: "Die Datei ist größer als 8 MB.",
        },
      },
      selfie: {
        label: "Selfie mit Ausweis und Code",
        description:
          "Du, mit dem Ausweis neben einem Zettel, auf dem dein Einmalcode von der Seite mit den API-Schlüsseln handschriftlich steht. JPG, PNG, WebP oder HEIC, bis 8 MB.",
        validation: {
          required: "Füge das Selfie mit Ausweis und Code hinzu.",
        },
      },
      consent: {
        label:
          "Ich willige ein, dass die KI-Assistentin Thea mein Ausweisfoto und meine Kartenzahlung prüft und über die Freigabe der API entscheidet. Anthropic (USA) verarbeitet die Bilder und Prüfdaten, und ich kann eine Prüfung durch einen Menschen verlangen.",
        description:
          "Erforderlich nach Art. 6 Abs. 1 lit. a und Art. 22 Abs. 2 lit. c DSGVO. Du kannst deine Einwilligung jederzeit widerrufen.",
        validation: {
          required: "Setz den Haken, damit Thea deinen Ausweis prüfen darf.",
        },
      },
      biometricConsent: {
        label:
          "Ich willige ein, dass Thea mein Gesicht auf dem Selfie mit dem Ausweisfoto vergleicht. Dabei können biometrische Daten verarbeitet werden.",
        description:
          "Gesonderte Einwilligung nach Art. 9 Abs. 2 lit. a DSGVO. Mit der Entscheidung startet die Löschung des Selfies aus dem Prüfpostfach.",
        validation: {
          required:
            "Setz den Haken, damit Thea dein Selfie mit dem Ausweis abgleichen darf.",
        },
      },
    },
    response: {
      verificationId: "Ausweisprüfung",
      status: "Status",
    },
    backButton: "Zurück",
    submitButton: {
      label: "Zur Prüfung senden",
      loading: "Wird gesendet…",
    },
    success: {
      title: "Ausweisprüfung gesendet",
      description:
        "Unsere KI-Assistentin Thea prüft deine Bilder anhand deiner Kartenzahlung und des Codes. Das Ergebnis kommt per E-Mail.",
    },
    done: "Danke für deine Bilder. Unsere KI-Assistentin Thea prüft sie anhand deiner Kartenzahlung und des Codes, und das Ergebnis kommt per E-Mail.",
    errors: {
      alreadyUnlocked:
        "Dein API-Zugang ist schon freigeschaltet. Keine Ausweisprüfung nötig.",
      alreadyPending:
        "Du hast bereits eine Ausweisprüfung gesendet. Warte das Ergebnis ab, bevor du eine neue schickst.",
      badDocument:
        "Diese Datei können wir nicht lesen. Sende ein JPG, PNG, WebP, HEIC oder PDF bis 8 MB.",
      badSelfie:
        "Das Selfie können wir nicht lesen. Sende ein JPG, PNG, WebP oder HEIC bis 8 MB.",
      mailFailed:
        "Wir konnten die Bilder nicht ans Prüfpostfach senden. Versuch es in ein paar Minuten noch einmal.",
      disabled:
        "Du kannst derzeit keinen Ausweis hochladen. Unter „API-Schlüssel“ erfährst du, wie es weitergeht.",
      useAppeal:
        "Deine Ausweisprüfung wurde abgelehnt. Beantrage eine Überprüfung, statt eine neue Ausweisprüfung zu senden.",
      selfieRequired:
        "Füge das Selfie mit Ausweis und handgeschriebenem Code hinzu. Wir brauchen beide Fotos.",
      codeExpired:
        "Dein Code ist abgelaufen. Lade die Seite neu, um einen neuen Code zu bekommen, und mach das Selfie noch einmal.",
    },
  },
  appeal: {
    title: "Überprüfung deiner Ausweisprüfung beantragen",
    titleShort: "Überprüfung beantragen",
    description:
      "Wir prüfen Ausweise, weil mit gestohlenen Karten Credits gekauft wurden. Wenn wir deinen Ausweis abgelehnt haben, kannst du die Entscheidung von jemandem aus unserem Team prüfen lassen.",
    intro:
      "Wir prüfen Ausweise, weil mit gestohlenen Karten Credits gekauft wurden. Schreib uns, was wir wissen sollten, damit jemand aus unserem Team deinen Fall prüfen kann.",
    privacy: {
      decision:
        "Über deinen Einspruch entscheidet jemand aus unserem Team. Neue Bilder dienen dazu, die Kartenzahlung zu prüfen, und unsere KI-Assistentin Thea kann beim Abgleich helfen.",
      deletion:
        "Mit der Entscheidung startet die Löschung neuer Bilder aus unserem Prüfpostfach. Wir behalten deine Nachricht und den Prüfvermerk sowie bei einem neuen Dokument den digitalen Fingerabdruck der Datei.",
    },
    fields: {
      message: {
        label: "Deine Nachricht",
        description: "10 bis 1.000 Zeichen. Was sollten wir wissen?",
        placeholder:
          "Die Karte gehört meiner Partnerin, wir teilen uns dieses Konto.",
        validation: {
          tooShort: "Schreib mindestens 10 Zeichen.",
          tooLong: "Bitte höchstens 1.000 Zeichen.",
        },
      },
      documentType: {
        label: "Dokument (optional)",
        description: "Welches Dokument auf dem neuen Foto zu sehen ist.",
      },
      document: {
        label: "Neues Foto eines Dokuments (optional)",
        description:
          "JPG, PNG, WebP, HEIC oder PDF, bis 8 MB. Nur wenn ein neues Foto weiterhilft.",
      },
      consent: {
        label:
          "Ich willige ein, dass unbottled.ai meine neuen Bilder und meine Kartenzahlung für den Einspruch prüft. Ein Mensch entscheidet, und unsere KI-Assistentin Thea kann beim Abgleich mit Hilfe von Anthropic (USA) unterstützen.",
        description: "Nur nötig, wenn du ein Foto anhängst.",
      },
    },
    response: {
      verificationId: "Überprüfungsantrag",
      status: "Status",
    },
    backButton: "Zurück",
    submitButton: {
      label: "Antrag senden",
      loading: "Wird gesendet…",
    },
    success: {
      title: "Überprüfungsantrag gesendet",
      description:
        "Jemand aus unserem Team liest deine Nachricht und schickt dir das Ergebnis per E-Mail.",
    },
    done: "Danke, dass du uns deinen Fall geschildert hast. Jemand aus unserem Team prüft ihn und schickt dir das Ergebnis per E-Mail.",
    errors: {
      notRejected:
        "Eine Überprüfung ist nur nach einer abgelehnten Ausweisprüfung möglich.",
      alreadyPending:
        "Du hast schon einen offenen Antrag. Warte auf das Ergebnis, bevor du einen neuen sendest.",
      cooldown: "Eine neue Überprüfung kannst du ab dem {{date}} beantragen.",
      documentDisabled:
        "Fotos hochladen geht noch nicht. Sende deine Nachricht ohne Foto.",
      documentTypeRequired: "Wähle, welches Dokument auf dem Foto ist.",
      mailFailed:
        "Wir konnten deine Anfrage nicht ans Prüfpostfach senden. Versuch es in ein paar Minuten noch einmal.",
    },
  },
  review: {
    list: {
      title: "Offene Ausweisprüfungen",
      titleShort: "Ausweisprüfungen",
      description:
        "Ausweisprüfungen und Einsprüche helfen, Käufe mit gestohlenen Karten zu verhindern. Ausweisfotos und Selfies liegen im Prüfpostfach.",
      response: {
        pending: "Wartet auf Entscheidung",
      },
      success: {
        title: "Liste geladen",
        description: "Diese Ausweisprüfungen warten auf eine Entscheidung.",
      },
      widget: {
        empty: "Keine offenen Ausweisprüfungen.",
        submitted: "Gesendet: {{date}}",
        selfie: "Selfie angehängt",
        sameDocument: "Identische Datei von anderen Konten: {{count}}",
        approve: "Freigeben",
        reject: "Ablehnen",
        noDocument: "kein Dokument",
        message: "Nachricht: {{message}}",
        code: "Code {{code}}",
      },
    },
    decide: {
      title: "Über Ausweisprüfung entscheiden",
      titleShort: "Entscheiden",
      description:
        "Genehmige oder lehne die Ausweisprüfung oder den Einspruch ab. Beim Speichern versucht das System, die Prüfmail samt Anhängen aus dem Prüfpostfach zu löschen.",
      fields: {
        verificationId: {
          label: "Ausweisprüfung",
          description: "Die ID aus dem Betreff der Prüf-Mail.",
        },
        decision: {
          label: "Entscheidung",
          description: "Freigeben schaltet die API sofort frei.",
        },
        rejectReason: {
          label: "Grund (bei Ablehnung)",
          description:
            "Pflicht bei einer Ausweisprüfung, optional bei einem Überprüfungsantrag. Steht für den Nutzer in der Ergebnis-Mail.",
        },
      },
      response: {
        status: "Status",
        decidedAt: "Entschieden am",
        documentDeleted: "Prüf-Mail gelöscht",
      },
      backButton: "Zurück",
      submitButton: {
        label: "Entscheidung speichern",
        loading: "Wird gespeichert…",
      },
      success: {
        title: "Entscheidung gespeichert",
        description: "Der Nutzer bekommt eine E-Mail mit dem Ergebnis.",
      },
      widget: {
        deleted:
          "Die Prüfmail samt Anhängen wurde aus dem Prüfpostfach gelöscht.",
        notDeleted:
          "Die Löschung aus dem Prüfpostfach ist unbestätigt. Lösche die Prüfmail dort von Hand.",
      },
      errors: {
        reasonRequired: "Wähle einen Grund für die Ablehnung.",
        notPending:
          "Diese Ausweisprüfung gibt es nicht, oder sie ist schon entschieden.",
      },
    },
  },
  mail: {
    approved: {
      subject: "Dein API-Zugang ist freigeschaltet",
      greeting: "Hallo {{name}},",
      body: "Deine Ausweisprüfung ist abgeschlossen. Du kannst jetzt alle deine Credits über die API nutzen.",
    },
    rejected: {
      subject: "Deine Ausweisprüfung hat nicht geklappt",
      greeting: "Hallo {{name}},",
      body: "Wir konnten deine Ausweisprüfung nicht bestätigen, weil {{reason}}.",
      next: "Auf deiner Seite mit den API-Schlüsseln kannst du eine Überprüfung dieser Entscheidung beantragen. Im Chat funktionieren deine Credits weiter.",
    },
    appealApproved: {
      subject: "Dein API-Zugang ist freigeschaltet",
      greeting: "Hallo {{name}},",
      body: "Dein Einspruch war erfolgreich. Du kannst jetzt alle deine Credits über die API nutzen.",
    },
    appealRejected: {
      subject: "Dein Überprüfungsantrag wurde abgelehnt",
      greeting: "Hallo {{name}},",
      body: "Wir haben deinen Einspruch geprüft und konnten deinen API-Zugang nicht freigeben.",
      reason: "Grund: {{reason}}.",
      next: "Ab dem {{date}} kannst du auf deiner Seite mit den API-Schlüsseln einen neuen Antrag senden. Im Chat funktionieren deine Credits weiter.",
    },
    deleted:
      "Nach der Entscheidung haben wir dein Ausweisfoto und dein Selfie aus unserem Prüfpostfach gelöscht.",
    link: "Deine API-Schlüssel: {{url}}",
    idReview:
      "Wir prüfen Ausweise, weil mit gestohlenen Karten Credits gekauft wurden. Unsere KI-Assistentin Thea hat deinen Ausweis und dein Selfie anhand deiner Kartenzahlung und deines Einmalcodes geprüft.",
    appealReview:
      "Wir prüfen Ausweise, weil mit gestohlenen Karten Credits gekauft wurden. Jemand aus unserem Team hat deinen Einspruch geprüft.",
    appealPhotoReview:
      "Neue Bilder haben wir zur Prüfung deiner Kartenzahlung verwendet.",
    deletionUnconfirmed:
      "Wir konnten die Löschung deines Ausweisfotos und deines Selfies aus unserem Prüfpostfach nicht bestätigen.",
  },
};
