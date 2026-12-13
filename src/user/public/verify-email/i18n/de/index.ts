import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  category: "Konto",
  title: "E-Mail bestätigen",
  titleShort: "E-Mail bestätigen",
  description:
    "Bestätige deine E-Mail-Adresse über den Link, den wir dir geschickt haben. Ohne Token wird der Link erneut gesendet.",
  tag: "email-bestaetigen",
  token: {
    label: "Bestätigungs-Token",
    description:
      "Aus dem Link in deiner Bestätigungs-E-Mail. Leer lassen, um die E-Mail erneut zu senden.",
    placeholder: "Token aus der E-Mail",
  },
  response: {
    verified: "Bestätigt",
    message: "Status",
    email: "E-Mail",
    emailChanged: "E-Mail geändert",
  },
  widget: {
    heroTitle: "E-Mail bestätigen",
    heroDescription: "Ein Klick, und deine Adresse ist bestätigt.",
    confirmButton: "E-Mail bestätigen",
    confirming: "Wird bestätigt...",
    doneTitle: "E-Mail bestätigt",
    doneDescription: "Deine Adresse ist bestätigt. Alles erledigt.",
    resend: "Neuen Link senden",
    continue: "Weiter",
    changedTitle: "E-Mail geändert",
    changedDescription:
      "Du meldest dich ab jetzt mit {{email}} an. Die alte Adresse ist nicht mehr aktiv.",
  },
  accountChallenge: {
    settings: "Kontoeinstellungen",
    prompt:
      "Gib den sechsstelligen Code ein, den wir an {{email}} geschickt haben. Er gilt 30 Minuten. Du kannst auch den Link in der E-Mail öffnen und dich danach anmelden.",
    mail: "Bestätige deine E-Mail-Adresse über den Link unten. Beim Anmelden kannst du auch diesen Code eingeben. Er gilt 30 Minuten.",
    notice:
      "Bestätige deine E-Mail-Adresse {{email}}. Bis dahin kannst du dein Konto weiter nutzen.",
    undeliverable:
      "Die E-Mail an {{email}} konnte nicht zugestellt werden. Wenn du angemeldet bist, prüfe die Adresse in den Einstellungen. Sonst wende dich an den Support.",
    invalid:
      "Der Code ist falsch oder abgelaufen. Prüfe die neueste E-Mail oder fordere einen neuen Code an.",
    cooldown: "Warte fünf Minuten, bevor du eine neue E-Mail anforderst.",
    dismiss: "Ausblenden",
  },
  creditsPrompt: {
    title: "E-Mail bestätigen, Gratis-Credits erhalten",
    description:
      "Klick auf den Link in unserer E-Mail, dann bekommt dein Konto jeden Monat {{credits}} Gratis-Credits.",
    resend: "Link erneut senden",
    sending: "Wird gesendet...",
    sent: "Link an {{email}} gesendet. Schau auch im Spam-Ordner nach.",
  },
  email: {
    subject: "E-Mail bestätigen: {{credits}} Gratis-Credits bei {{appName}}",
    title: "E-Mail bestätigen",
    previewText:
      "Ein Klick bestätigt deine Adresse und aktiviert deine Gratis-Credits.",
    greeting: "Hallo {{name}},",
    body: "Dein Konto steht. Bestätige diese Adresse und es bekommt jeden Monat {{credits}} Gratis-Credits. Ganz ohne Karte.",
    newsletter:
      "Derselbe Klick bestätigt auch dein Newsletter-Abo: Dein Konto erhält jeden Monat {{credits}} Gratis-Credits zusätzlich, solange du abonniert bleibst.",
    button: "Bestätigen und Credits erhalten",
    reminder: {
      subject: "Deine {{credits}} Gratis-Credits warten noch",
      previewText: "Ein Klick auf den Link schaltet sie frei.",
      body: "Du hast gestern dein {{appName}}-Konto erstellt, aber diese Adresse ist noch nicht bestätigt. Bis dahin liegen deine {{credits}} Gratis-Credits pro Monat auf Eis. Ein Klick genügt.",
    },
    expiry:
      "Dieser Link ist {{days}} Tage gültig. Falls du kein Konto erstellt hast, ignoriere diese E-Mail.",
    signoff: "Dein {{appName}} Team",
  },
  emailTemplates: {
    name: "E-Mail-Bestätigung",
    description:
      "Wird nach der Registrierung und auf Anfrage gesendet, um die Konto-E-Mail zu bestätigen",
    category: "Konto",
  },
  errors: {
    emailTaken:
      "Diese Adresse gehört inzwischen zu einem anderen Konto. Deine E-Mail bleibt unverändert.",
    invalidToken:
      "Dieser Bestätigungslink ist ungültig oder abgelaufen. Fordere in den Einstellungen einen neuen an.",
    userNotFound: "Konto nicht gefunden.",
    failed: "Die E-Mail konnte nicht bestätigt werden.",
    needLogin: "Melde dich an, um die Bestätigungs-E-Mail erneut zu senden.",
    validation: {
      title: "Validierungsfehler",
      description: "Prüfe deine Eingabe und versuche es erneut",
    },
    unauthorized: {
      title: "Nicht autorisiert",
      description: "Melde dich an, um die Bestätigungs-E-Mail erneut zu senden",
    },
    server: {
      title: "Serverfehler",
      description: "Bestätigung wegen eines Serverfehlers fehlgeschlagen",
    },
    unknown: {
      title: "Unbekannter Fehler",
      description: "Ein unerwarteter Fehler ist aufgetreten",
    },
    network: {
      title: "Netzwerkfehler",
      description: "Netzwerkverbindung fehlgeschlagen",
    },
    forbidden: {
      title: "Zugriff verweigert",
      description: "Dafür fehlt dir die Berechtigung",
    },
    notFound: {
      title: "Nicht gefunden",
      description: "Konto konnte nicht gefunden werden",
    },
    unsavedChanges: {
      title: "Ungespeicherte Änderungen",
      description: "Du hast ungespeicherte Änderungen",
    },
    conflict: {
      title: "Konflikt",
      description: "Ein Konflikt ist aufgetreten",
    },
  },
  success: {
    title: "Erledigt",
    description: "E-Mail-Bestätigung aktualisiert",
    verified: "Deine E-Mail ist bestätigt.",
    alreadyVerified: "Deine E-Mail ist bereits bestätigt.",
    emailChanged: "Erledigt. Deine E-Mail lautet jetzt {{email}}.",
    sent: "Bestätigungs-E-Mail gesendet. Schau in dein Postfach.",
  },
};
