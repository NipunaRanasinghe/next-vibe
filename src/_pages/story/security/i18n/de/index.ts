import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  breadcrumb: "Sicherheit",
  meta: {
    title: "Sicherheit & Datenarchitektur | {{appName}}",
    category: "Sicherheit",
    description:
      "Wo {{appName}} Daten in Deutschland speichert, wie TLS, WireGuard und Hashing arbeiten, aktueller Stand der Ruhespeicherung und Self-Hosting.",
    imageAlt: "Sicherheit und Architektur von {{appName}}",
    keywords:
      "{{appName}} Sicherheit, Verschlüsselung im Ruhezustand, Hosting Deutschland, DSGVO Sicherheit, KI Datenschutz Architektur",
  },
  printAriaLabel: "Sicherheitsübersicht drucken",
  onThisPage: "Auf dieser Seite",
  printButton: "Drucken",
  title: "Sicherheit und Datenarchitektur",
  lastUpdated: "Geprüft gegen die Produktionsarchitektur: 13. Dezember 2026",
  introduction:
    "Diese Seite dokumentiert, wie {{appName}} Daten auf dem gehosteten Dienst speichert, isoliert und überträgt, einschließlich dessen, was heute verschlüsselt ist und was nicht.",
  summary: {
    title: "Kurzfassung in Klartext",
    body: "{{appName}} läuft auf virtuellen Servern in Deutschland mit TLS bei der Übertragung, WireGuard zwischen den Knoten, Argon2id-Passwort-Hashes und SHA-256-gehashten API-Schlüsseln. Wir besitzen keine eigene ISO-27001- oder SOC-2-Zertifizierung, und synchronisierte Chats sowie Dateien in Datenbank und Objektspeicher sind derzeit nicht auf Anwendungs- oder Gast-Dateisystemebene verschlüsselt.",
  },
  sections: {
    location: {
      title: "Wo deine Daten gespeichert sind",
      intro: "Speicherorte für den gehosteten Dienst:",
      items: {
        servers:
          "Primäre Plattformdaten (Konten, synchronisierte private Chats, Erinnerungen, hochgeladene und erzeugte Dateien, Zahlungsdaten) laufen auf virtuellen Servern von Hostinger in Rechenzentren in Deutschland. PostgreSQL, MinIO-Objektspeicher und Redis betreiben wir selbst ohne separaten Cloud-Speicheranbieter.",
        backups:
          "Tägliche Datenbank-Dumps und Objektspeicher-Spiegelungen werden über SSH auf vom Betreiber kontrollierte Hardware in Deutschland gezogen (7 Tages- und 4 Wochenkopien). Gelöschte Daten rotieren spätestens nach 35 Tagen aus den Backups.",
        email:
          "Transaktions- und Support-E-Mails laufen über einen selbst betriebenen Mailserver in der Schweiz (Angemessenheitsbeschluss der EU-Kommission).",
        incognito:
          "Inkognito-Chatverläufe bleiben im lokalen Speicher deines Browsers und werden nicht in unserer Datenbank gespeichert. Medien ohne Konto werden für den Download zwischengespeichert und nach 4 Monaten automatisch gelöscht.",
        api: "Die /v1-API ist zustandslos: Gespeichert wird nur der Abrechnungsdatensatz (Modell und belastete Credits), nicht deine Prompts oder Antworten.",
      },
    },
    transit: {
      title: "Verschlüsselung bei der Übertragung",
      intro:
        "Wie Datenverkehr zwischen Clients und Infrastruktur geschützt wird:",
      items: {
        tls: "Alle Web-, API- und WebSocket-Verbindungen zur Plattform nutzen HTTPS (TLS).",
        nodes:
          "Datenbankreplikation und Objektspeicher-Abgleich zwischen unseren Hochverfügbarkeitsknoten in Deutschland laufen über verschlüsselte WireGuard-Tunnel.",
        admin:
          "Deployments, administrativer Zugriff und Backup-Abrufe erfolgen über SSH mit Ed25519-Schlüsseln.",
      },
    },
    atRest: {
      title: "Speicherung und Verschlüsselung im Ruhezustand",
      intro: "Genauer Stand bei Zugangsdaten, Datenbanktabellen und Dateien:",
      items: {
        passwords:
          "Benutzerpasswörter werden niemals im Klartext gespeichert. Sie werden mit Argon2id gehasht.",
        apiKeys:
          "API-Schlüssel werden bei der Erstellung einmal angezeigt und nur als SHA-256-Hash gespeichert.",
        payments:
          "Vollständige Kreditkartennummern werden nie auf unseren Servern gespeichert. Kartenzahlungen laufen über Whop (bestehende Alt-Abos über Stripe).",
        databaseAndFiles:
          "Synchronisierte Chats, Erinnerungen, Kontodaten in PostgreSQL, Dateien in MinIO und Backups sind derzeit nicht auf Anwendungs-, Spalten- oder Gast-OS-Datenträgerebene verschlüsselt. Der Schutz im Ruhezustand basiert auf Netzwerkisolation, privaten Bucket-Rechten, Host-Firewall, reinem SSH-Schlüsselzugriff und der physischen Sicherheit des Rechenzentrums.",
        selfHost:
          "Wenn dein Einsatzfall verschlüsselte Volumes, KMS-gestützten Objektspeicher oder volle Datenhoheit auf eigener Infrastruktur verlangt, kannst du den Open-Source-Code auf eigenen verschlüsselten Laufwerken selbst hosten.",
      },
      selfHostLink: "Zur Self-Hosting-Anleitung",
    },
    isolation: {
      title: "Netzwerkisolation und Zugriffskontrolle",
      intro: "Technische Maßnahmen zum Schutz der gehosteten Infrastruktur:",
      items: {
        firewall:
          "Eine Host-Firewall öffnet nur die öffentlichen Web-, DNS- und SSH-Ports. PostgreSQL, MinIO und Redis laufen intern und sind aus dem öffentlichen Internet nicht erreichbar.",
        storage:
          "Der MinIO-Medien-Bucket sperrt anonymen Zugriff. Jeder Dateidownload wird nach Prüfung der Konto- oder Sitzungsrechte über die Anwendung ausgeliefert.",
        ssh: "Serveradministration erfolgt über SSH-Schlüssel mit automatischer Sperre nach wiederholten Fehlversuchen.",
        application:
          "Datensätze sind kontogebunden, private Ordner sind nur für ihren Eigentümer sichtbar, und administrative Endpunkte erzwingen rollenbasierte Rechte.",
      },
    },
    upstream: {
      title: "Vorgelagerte Modellanbieter und Prompt-Zugriff",
      body: "{{appName}} trainiert keine KI-Modelle mit deinen Inhalten und verkauft keine Chats. Wenn du eine Nachricht sendest, Medien erzeugst oder die API aufrufst, geht die Anfrage an den Anbieter des gewählten Modells (niemals mit deiner E-Mail-Adresse oder Konto-ID).",
      routing:
        "Speicherung, Aufbewahrung, Trainingsrichtlinien und Drittland-Garantien hängen vom jeweiligen Modellanbieter ab. Prüfe die veröffentlichten Bedingungen in unserer Datenschutzerklärung, bevor du sensible Daten sendest.",
      providersLink:
        "Alle KI- und Suchanbieter in der Datenschutzerklärung ansehen",
    },
    certifications: {
      title: "Zertifizierungen und Geschäftskunden",
      own: "{{appName}} besitzt derzeit keine eigene ISO-27001-, SOC-2- oder vergleichbare unabhängige Sicherheitszertifizierung.",
      vendors:
        "Unser Hosting-Anbieter gibt an, dass Hostinger Operations, UAB nach ISO/IEC 27001:2022 zertifiziert ist, und der Sprach-Unterauftragsverarbeiter Eden AI SAS gibt eine ISO/IEC-27001-Zertifizierung an.",
      dpa: "Geschäftskunden, die personenbezogene Daten verarbeiten, können unseren Auftragsverarbeitungsvertrag nach Art. 28 DSGVO abschließen, inklusive technischer und organisatorischer Maßnahmen sowie Prüfrechten.",
      dpaLink: "Auftragsverarbeitungsvertrag (Art. 28 DSGVO) lesen",
    },
    verification: {
      title: "Löschung, Export und Überprüfung",
      items: {
        exportDelete:
          "Exportiere deine Kontodaten als JSON (mit Download-Links für hochgeladene und erzeugte Dateien) oder lösche dein Konto direkt in den Einstellungen.",
        retention:
          "Die Kontolöschung entfernt Profil, Chats und Erinnerungen sofort, löscht hochgeladene und erzeugte Dateien innerhalb von 1 Stunde und überschreibt Backups innerhalb von 35 Tagen. Steuerrechtliche Abrechnungsdaten bleiben pseudonymisiert 8 Jahre gespeichert.",
        openSource:
          "Die Plattform ist Open Source (MIT, mit dem next-vibe-Framework-Kern unter GPL-3.0). Authentifizierung, Speicherung und Routing sind auf GitHub einsehbar.",
        status:
          "Aktuelle Verfügbarkeit und 90-Tage-Vorfallhistorie stehen auf der öffentlichen Statusseite.",
      },
      githubLink: "Quellcode auf GitHub prüfen",
      statusLink: "Öffentliche Statusseite ansehen",
      supportLink: "Support kontaktieren",
      reportPrefix:
        "Für Sicherheitsmeldungen oder einen unterzeichneten AVV schreibe an",
    },
  },
};
