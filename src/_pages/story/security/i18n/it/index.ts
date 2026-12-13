import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  breadcrumb: "Sicurezza",
  meta: {
    title: "Sicurezza e architettura dati | {{appName}}",
    category: "Sicurezza",
    description:
      "Dove {{appName}} archivia i dati in Germania, cifratura in transito e hashing, stato della cifratura a riposo e self-hosting open source.",
    imageAlt: "Sicurezza e architettura di {{appName}}",
    keywords:
      "{{appName}} sicurezza, cifratura a riposo, hosting Germania, sicurezza GDPR, architettura privacy IA",
  },
  printAriaLabel: "Stampa panoramica sicurezza",
  onThisPage: "In questa pagina",
  printButton: "Stampa",
  title: "Sicurezza e architettura dei dati",
  lastUpdated: "Verificato sull'architettura di produzione: 13 dicembre 2026",
  introduction:
    "Questa pagina documenta come {{appName}} archivia, isola e trasmette i dati sul servizio ospitato, includendo cosa è cifrato oggi e cosa non lo è.",
  summary: {
    title: "Riepilogo in linguaggio chiaro",
    body: "{{appName}} gira su server virtuali in Germania con TLS in transito, WireGuard tra i nodi, hash Argon2id per le password e chiavi API con hash SHA-256. Non possediamo una certificazione ISO 27001 o SOC 2 propria, e le chat sincronizzate e i file nel database e nello storage oggetti non sono attualmente cifrati a livello applicativo o di filesystem guest.",
  },
  sections: {
    location: {
      title: "Dove risiedono i tuoi dati",
      intro: "Posizioni di archiviazione per il servizio ospitato:",
      items: {
        servers:
          "I dati principali della piattaforma (account, chat private sincronizzate, memorie, file caricati e generati, dati di fatturazione) risiedono su server virtuali noleggiati da Hostinger in data center in Germania. Gestiamo direttamente PostgreSQL, MinIO e Redis senza altri fornitori cloud.",
        backups:
          "Backup giornalieri del database e mirror dello storage oggetti vengono scaricati via SSH su hardware controllato dall'operatore in Germania (7 copie giornaliere e 4 settimanali). I dati eliminati escono dai backup entro 35 giorni.",
        email:
          "Le email transazionali e di supporto girano su un server di posta gestito da noi in Svizzera (decisione di adeguatezza della Commissione UE).",
        incognito:
          "La cronologia testuale in incognito resta nella memoria locale del browser e non viene salvata nel nostro database. I media generati senza account vengono archiviati per il download ed eliminati automaticamente dopo 4 mesi.",
        api: "L'API /v1 è stateless: salva solo il record di fatturazione (modello e crediti addebitati), non i tuoi prompt né le risposte.",
      },
    },
    transit: {
      title: "Cifratura in transito",
      intro: "Come viene protetto il traffico tra client e infrastruttura:",
      items: {
        tls: "Tutte le connessioni web, API e WebSocket verso la piattaforma utilizzano HTTPS (TLS).",
        nodes:
          "La replica del database e la sincronizzazione dello storage oggetti tra i nostri nodi ad alta disponibilità in Germania avvengono su tunnel WireGuard cifrati.",
        admin:
          "Deploy, accesso amministrativo e download dei backup avvengono via SSH con chiavi Ed25519.",
      },
    },
    atRest: {
      title: "Archiviazione e cifratura a riposo",
      intro: "Stato esatto di credenziali, tabelle del database e file:",
      items: {
        passwords:
          "Le password utente non vengono mai salvate in chiaro. Sono sottoposte a hash con Argon2id.",
        apiKeys:
          "Le chiavi API vengono mostrate una sola volta alla creazione e salvate solo come hash SHA-256.",
        payments:
          "I numeri completi delle carte di pagamento non vengono mai salvati sui nostri server. I pagamenti con carta sono gestiti da Whop (vecchi abbonamenti da Stripe).",
        databaseAndFiles:
          "Chat sincronizzate, memorie, record degli account in PostgreSQL, file in MinIO e backup non sono attualmente cifrati a livello applicativo, di colonna o di disco del sistema guest. La protezione a riposo si basa su isolamento di rete, bucket privati, firewall host, accesso SSH solo tramite chiave e sicurezza fisica del data center.",
        selfHost:
          "Se il tuo contesto richiede volumi cifrati, storage oggetti con KMS o residenza dedicata sulla tua infrastruttura, puoi ospitare in self-hosting il codice open source sui tuoi volumi cifrati.",
      },
      selfHostLink: "Leggi la guida al self-hosting",
    },
    isolation: {
      title: "Isolamento di rete e controllo degli accessi",
      intro: "Misure tecniche a protezione dell'infrastruttura ospitata:",
      items: {
        firewall:
          "Un firewall host espone pubblicamente solo le porte web, DNS e SSH. PostgreSQL, MinIO e Redis sono interni e non raggiungibili da internet.",
        storage:
          "Il bucket media MinIO disabilita l'accesso anonimo. Ogni download passa attraverso l'applicazione previa verifica dei permessi dell'account o della sessione.",
        ssh: "L'amministrazione server usa autenticazione tramite chiave SSH con blocco automatico dei tentativi ripetuti falliti.",
        application:
          "I record sono legati al singolo account, le cartelle private sono visibili solo al proprietario e gli endpoint amministrativi applicano controlli basati sui ruoli.",
      },
    },
    upstream: {
      title: "Fornitori di modelli e accesso ai prompt",
      body: "{{appName}} non addestra modelli IA sui tuoi contenuti e non vende le tue chat. Quando invii un messaggio, generi media o chiami l'API, la richiesta va al fornitore del modello scelto (mai la tua email o l'ID account).",
      routing:
        "Archiviazione, conservazione, addestramento e garanzie per trasferimenti internazionali variano per fornitore. Verifica le condizioni pubblicate nella nostra Informativa sulla privacy prima di inviare dati sensibili.",
      providersLink:
        "Consulta tutti i fornitori IA e di ricerca nell'Informativa sulla privacy",
    },
    certifications: {
      title: "Certificazioni e conformità aziendale",
      own: "{{appName}} non possiede attualmente una propria certificazione ISO 27001, SOC 2 o certificazione indipendente analoga.",
      vendors:
        "Il nostro fornitore di hosting dichiara che Hostinger Operations, UAB è certificata ISO/IEC 27001:2022, e il sub-responsabile vocale Eden AI SAS dichiara la certificazione ISO/IEC 27001.",
      dpa: "I clienti aziendali che trattano dati personali possono firmare il nostro accordo sul trattamento dei dati ai sensi dell'art. 28 GDPR, che documenta misure tecniche e diritti di audit.",
      dpaLink: "Leggi l'accordo sul trattamento dei dati (art. 28 GDPR)",
    },
    verification: {
      title: "Eliminazione, esportazione e verifica",
      items: {
        exportDelete:
          "Esporta i dati del tuo account in JSON (con link di download per i file caricati e generati) oppure elimina l'account direttamente dalle Impostazioni.",
        retention:
          "L'eliminazione dell'account rimuove subito profilo, chat e memorie, cancella i file entro 1 ora e li elimina dai backup entro 35 giorni. I dati di fatturazione richiesti dalla legge fiscale restano pseudonimizzati per 8 anni.",
        openSource:
          "La piattaforma è open source (MIT, con il core del framework next-vibe sotto GPL-3.0). Chiunque può verificare codice di autenticazione, archiviazione e routing su GitHub.",
        status:
          "Disponibilità in tempo reale e storico degli incidenti a 90 giorni sono pubblicati nella pagina di stato pubblica.",
      },
      githubLink: "Esamina il codice sorgente su GitHub",
      statusLink: "Apri la pagina di stato pubblica",
      supportLink: "Contatta il supporto",
      reportPrefix:
        "Per segnalare un problema di sicurezza o richiedere un DPA firmato scrivi a",
    },
  },
};
