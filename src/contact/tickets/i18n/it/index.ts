import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    supportTickets: "Ticket di assistenza",
    bugReports: "Segnalazioni di bug",
    featureRequests: "Richieste di funzionalità",
    supportQueue: "Coda di assistenza",
  },

  enums: {
    assignee: {
      me: "Assegnati a me",
      unassigned: "Non assegnati",
    },
    category: {
      bug: "Bug",
      featureRequest: "Richiesta di funzionalità",
      question: "Domanda",
      billing: "Fatturazione",
      other: "Altro",
    },
    author: {
      user: "Cliente",
      support: "Assistenza",
      note: "Nota interna",
    },
    replyKind: {
      reply: "Risposta al cliente",
      note: "Nota interna",
      userEmail: "Email del cliente",
    },
  },

  /** Contact status values, labelled in this scope too. */
  status: {
    new: "Aperto",
    inProgress: "In corso",
    waitingForUser: "In attesa del cliente",
    resolved: "Risolto",
    closed: "Chiuso",
  },
  /** Contact priority values, labelled in this scope too. */
  priority: {
    low: "Bassa",
    medium: "Media",
    high: "Alta",
    urgent: "Urgente",
  },
  /** Contact form subjects, labelled in this scope too. */
  subject: {
    helpSupport: "Aiuto e assistenza",
    generalInquiry: "Richiesta generale",
    technicalSupport: "Supporto tecnico",
    accountQuestion: "Domanda sull'account",
    billingQuestion: "Domanda di fatturazione",
    salesInquiry: "Richiesta commerciale",
    featureRequest: "Richiesta di funzionalità",
    bugReport: "Segnalazione di un errore",
    feedback: "Feedback",
    complaint: "Reclamo",
    partnership: "Partnership",
    other: "Altro",
  },

  fields: {
    assignee: "Assegnato a",
    supportAgents: "Team di supporto",
    accessToken: {
      label: "Token di accesso",
      description:
        "Arriva dal link al ticket in una mail del supporto. Apre solo questo ticket, senza accesso.",
    },
    id: "ID",
    ticketId: {
      label: "Ticket",
      description:
        "Riferimento del ticket, ad esempio T-42, oppure l'ID del ticket.",
      placeholder: "T-42",
    },
    ticketRef: "Ticket",
    ticketUrl: "Link al ticket",
    title: "Titolo",
    category: "Categoria",
    status: "Stato",
    priority: "Priorità",
    subject: "Oggetto del modulo di contatto",
    messageCount: "Messaggi",
    lastMessagePreview: "Ultimo messaggio",
    lastMessageAuthor: "Ultimo da",
    lastActivityAt: "Ultima attività",
    createdAt: "Aperto il",
    authorType: "Da",
    authorName: "Nome",
    body: "Messaggio",
    emailDelivered: "Email consegnata",
    sourceMailbox: "Casella",
    requesterName: "Cliente",
    requesterEmail: "Email",
    isGuest: "Ospite",
    waitingOnSupport: "Da rispondere",
    userId: "ID utente",
    leadId: "ID del contatto",
    locale: "Lingua",
    page: "Inviato dalla pagina",
  },

  list: {
    title: "I miei ticket di assistenza",
    titleShort: "Ticket di assistenza",
    description:
      "Le sue segnalazioni di bug, richieste di funzionalità e domande all'assistenza, con lo stato e l'ultima risposta. Trova qui le risposte, senza cercarle nella posta.",
    openCount: "Ticket aperti",
    status: {
      label: "Stato",
      description: "Mostra solo i ticket con questi stati.",
      placeholder: "Tutti gli stati",
    },
    success: {
      title: "Ticket caricati",
      description: "I suoi ticket di assistenza sono aggiornati.",
    },
  },

  detail: {
    title: "Ticket di assistenza",
    titleShort: "Ticket",
    description:
      "Uno dei suoi ticket con l'intera conversazione: i suoi messaggi e ogni risposta dell'assistenza.",
    success: {
      title: "Ticket caricato",
      description: "Ecco l'intera conversazione.",
    },
  },

  reply: {
    title: "Rispondere a un ticket di assistenza",
    titleShort: "Rispondi",
    description:
      "Aggiunga un messaggio a uno dei suoi ticket. Se era risolto o chiuso, si riapre e l'assistenza riceve il messaggio.",
    message: {
      label: "Messaggio",
      description: "Cosa vuole dire all'assistenza.",
      placeholder: "Scriva la sua risposta…",
    },
    response: {
      success:
        "Il suo messaggio è nel ticket {{ticketRef}}. L'assistenza l'ha ricevuto.",
    },
    success: {
      title: "Messaggio inviato",
      description: "L'assistenza ha ricevuto il suo messaggio.",
    },
  },

  resolve: {
    title: "Segnare un ticket di assistenza come risolto",
    titleShort: "Segna come risolto",
    description:
      "Confermi che uno dei suoi ticket di assistenza è risolto. Passa a risolto; un nuovo messaggio lo riapre.",
    response: {
      success:
        "Il ticket {{ticketRef}} è risolto. Scriva quando vuole per riaprirlo.",
    },
    success: {
      title: "Ticket risolto",
      description: "Bene che funzioni. Il ticket è chiuso come risolto.",
    },
  },

  autoResolve: {
    title: "Chiudere da soli i ticket senza risposta",
    titleShort: "Risoluzione automatica ticket",
    description:
      "Segna come risolti i ticket in attesa del cliente senza risposta da 7 giorni. Se il cliente scrive dopo, il ticket si riapre. Gira ogni giorno.",
    dryRun: {
      label: "Prova a vuoto",
      description: "Conta solo i ticket da chiudere, senza modificare nulla.",
    },
    resolved: "Risolti",
    due: "Da chiudere",
    success: {
      title: "Controllo completato",
      description: "I ticket senza risposta sono risolti.",
    },
    taskName: "Ticket di assistenza: risoluzione automatica",
    taskDescription:
      "Ogni giorno: risolve i ticket in attesa del cliente senza risposta da 7 giorni.",
  },

  notes: {
    feedbackNoAccount:
      "Nessun account su questo ticket, quindi gli 800 crediti feedback non sono stati assegnati. Chiedi l'email dell'account e assegnali a mano.",
  },
  mailSync: {
    reviewedMatches:
      "Corrispondenze verificate (un ticket e un Message-ID per riga)",
    title: "Archivia nei ticket le risposte dalle caselle",
    titleShort: "Sync mail dei ticket",
    description:
      "Legge la cartella Inviata e la posta in arrivo delle caselle del supporto e archivia nel ticket ogni mail tra supporto e cliente: risposte scritte da un programma di posta e le repliche del cliente. Abbina prima con il riferimento [#T-42] o il thread della mail, altrimenti con l'indirizzo del cliente finché il ticket è aperto. Un ticket nuovo passa poi in attesa del cliente. Solo lettura, ogni 5 minuti. Aumenta i giorni per recuperare ticket vecchi.",
    dryRun: {
      label: "Prova a vuoto",
      description: "Mostra solo cosa verrebbe archiviato. Non cambia nulla.",
    },
    days: {
      label: "Giorni da rileggere",
      description:
        "Quanti giorni indietro si leggono le due cartelle. 2 nel giro normale, di più per recuperare ticket vecchi.",
    },
    mailboxes: "Caselle",
    listed: "Mail trovate",
    repliesFiled: "Risposte archiviate",
    answersFiled: "Repliche dei clienti archiviate",
    alreadyOnTicket: "Già nel ticket",
    feedbackCreditsGranted: "Crediti feedback assegnati",
    ticketRefs: "Ticket",
    failedMailboxes: "Caselle non raggiungibili",
    success: {
      title: "Caselle sincronizzate",
      description: "Ogni risposta al cliente è nel suo ticket.",
    },
    taskName: "Ticket di supporto: sincronizza le risposte dalle caselle",
    taskDescription:
      "Ogni 5 minuti: porta nei ticket le risposte inviate dalle caselle del supporto e le repliche dei clienti.",
    errors: {
      notConfigured:
        "Su questa istanza non è configurata una casella del supporto.",
      mailbox:
        "Impossibile leggere le caselle del supporto. Controlla il log degli errori.",
    },
  },
  mailIntake: {
    title: "Archivia nei ticket le risposte via mail",
    titleShort: "Mail dei ticket",
    description:
      "Legge le mail non lette nella casella del supporto con un riferimento ticket come [#T-42]. Se il mittente è il cliente del ticket, il nuovo testo entra nel ticket come suo messaggio, il ticket si riapre e la mail risulta letta. Le altre mail restano non lette. Gira ogni 5 minuti.",
    dryRun: {
      label: "Prova a vuoto",
      description: "Mostra solo cosa verrebbe archiviato. Non cambia nulla.",
    },
    limit: {
      label: "Mail per giro",
      description:
        "Quante delle mail dei ticket non lette più recenti legge ogni giro.",
    },
    scanned: "Mail lette",
    filed: "Archiviate nei ticket",
    skipped: "Lasciate non lette",
    ticketRefs: "Ticket",
    success: {
      title: "Casella controllata",
      description: "Le risposte dei clienti sono nei loro ticket.",
    },
    taskName: "Ticket di supporto: archivia risposte via mail",
    taskDescription:
      "Ogni 5 minuti: porta nei ticket le risposte dei clienti arrivate nella casella del supporto.",
    errors: {
      notConfigured:
        "Su questa istanza non è configurata una casella del supporto.",
      mailbox:
        "Impossibile leggere la casella del supporto. Controlla il log degli errori.",
    },
  },
  admin: {
    list: {
      title: "Coda di assistenza",
      titleShort: "Coda di assistenza",
      description:
        "Tutti i ticket arrivati dal modulo di contatto e dallo strumento di contatto dell'IA. Filtri per stato, categoria e priorità; ne apra uno per rispondere.",
      countsByStatus: "Ticket per stato",
      summary:
        "{{open}} aperti · {{waiting}} in attesa del cliente · {{done}} chiusi",
      empty: "Nessun ticket corrisponde a questi filtri.",
      search: {
        label: "Cerca",
        description: "Nome, email, testo del messaggio o numero del ticket.",
        placeholder: "T-42, nome o testo…",
      },
      category: {
        label: "Categoria",
        description: "Mostra solo queste categorie.",
        placeholder: "Tutte le categorie",
      },
      priority: {
        label: "Priorità",
        description: "Mostra solo queste priorità.",
        placeholder: "Tutte le priorità",
      },
      assignee: {
        label: "Responsabile",
        description: "Mostra i ticket assegnati a te o a nessuno.",
        placeholder: "Chiunque",
      },
      presets: {
        mine: "I miei ticket",
        unassigned: "Non assegnati",
        needsReply: "Da rispondere",
        waiting: "In attesa del cliente",
        bugs: "Bug",
        features: "Richieste di funzionalità",
      },
      success: {
        title: "Coda caricata",
        description: "La coda di assistenza è aggiornata.",
      },
    },
    detail: {
      title: "Ticket di assistenza (vista assistenza)",
      titleShort: "Ticket",
      description:
        "Il ticket come lo vede l'assistenza: dati del cliente, l'intera conversazione e le note interne.",
      success: {
        title: "Ticket caricato",
        description: "Ecco conversazione e note.",
      },
    },
    update: {
      assignee: {
        description:
          "Admin del supporto responsabile del ticket. Vuoto toglie l'assegnazione. La prima risposta a un ticket non assegnato lo assegna a chi risponde.",
      },
      title: "Aggiornare un ticket di assistenza",
      titleShort: "Aggiorna ticket",
      description: "Cambia stato, priorità o categoria di un ticket.",
      status: {
        description: "Nuovo stato. Il cliente lo vede nel suo ticket.",
      },
      priority: {
        description: "Quanto è urgente per l'assistenza.",
      },
      category: {
        description:
          "Bug, richiesta di funzionalità, domanda, fatturazione o altro.",
      },
      success: {
        title: "Ticket aggiornato",
        description: "Modifica salvata.",
      },
    },
    reply: {
      title: "Rispondere a un ticket di assistenza (assistenza)",
      titleShort: "Risposta dell'assistenza",
      description:
        "Risponde al ticket di un cliente: la risposta resta nel ticket e gli arriva via email con il link. Usi il tipo 'nota' per una nota interna, oppure 'email del cliente' per archiviare un'email inviata dal cliente. L'email parte dalla casella del supporto, quindi la risposta del cliente torna al supporto. Il supporto risponde ai ticket con questo strumento.",
      body: {
        label: "Messaggio",
        description: "Risposta, nota o testo dell'email del cliente.",
        placeholder: "Scriva la risposta…",
      },
      kind: {
        label: "Tipo",
        description:
          "La risposta va al cliente via email. La nota interna resta all'assistenza. Email del cliente archivia un'email che ha inviato.",
      },
      status: {
        label: "Stato dopo l'invio",
        description:
          "Se lo lascia vuoto: una risposta imposta 'in attesa del cliente', un'email del cliente archiviata riapre il ticket, una nota non cambia lo stato.",
      },
      skipFeedbackCredits: {
        label: "Niente crediti feedback (spam o duplicato)",
        description:
          "Segnalazioni di bug e richieste di funzioni da utenti registrati ricevono 800 crediti alla prima risposta. Spunta in caso di spam o duplicati.",
      },
      feedbackCredits: "Crediti feedback assegnati",
      response: {
        mailed:
          "Risposta salvata in {{ticketRef}} e inviata al cliente via email.",
        noAddress:
          "Risposta salvata in {{ticketRef}}. Il cliente non ha lasciato un indirizzo email, quindi la vede solo nel ticket.",
        mailFailed:
          "Risposta salvata in {{ticketRef}}, ma l'email al cliente non è partita. Controlli il registro errori e la invii di nuovo.",
        note: "Nota interna salvata in {{ticketRef}}.",
        userEmail: "Email del cliente archiviata in {{ticketRef}}.",
      },
      success: {
        title: "Salvato nel ticket",
        description: "Il messaggio è nel ticket.",
      },
    },
  },

  widget: {
    customerSupportActivity: "Richieste di assistenza",
    unassigned: "Nessuno",
    assigneeMe: "{{name}} (io)",
    loading: "Caricamento del ticket…",
    you: "Lei",
    supportBy: "Assistenza · {{name}}",
    noteBy: "Nota interna · {{name}}",
    waitingForYou: "In attesa della sua risposta",
    waitingHint:
      "L'assistenza ha risposto. Se il problema non è ancora risolto, risponda qui sotto e il ticket si riapre.",
    markSolved: "È risolto",
    autoResolveHint:
      "Senza risposta entro {{days}} giorni, viene chiuso come risolto.",
    backToList: "Tutti i ticket",
    openedOn: "Aperto il {{date}}",
    send: "Invia",
    sending: "Invio…",
    save: "Salva",
    saving: "Salvataggio…",
    replyHint: "L'assistenza vede subito la sua risposta.",
    reopenHint: "Questo ticket è chiuso. Se risponde, si riapre.",
    filters: {
      all: "Tutti",
      open: "Aperti",
      waiting: "Attendono lei",
      done: "Chiusi",
    },
    newTicket: "Nuovo ticket",
    emptyTitle: "Ancora nessun ticket di assistenza",
    emptyHint:
      "Qui compaiono le segnalazioni di bug, le richieste di funzionalità e le domande che invia all'assistenza, con ogni risposta.",
    openTicket: "Apri il ticket {{ticketRef}}",
    guest: "Ospite",
    noEmail: "Nessuna email indicata",
    noPriority: "Nessuna priorità",
    account: "Account",
    requester: "Cliente",
    triage: "Smistamento",
    mailDelivered: "Inviata al cliente via email",
    mailFailed: "Email al cliente non riuscita",
    sentByMail: "Inviata via mail da {{mailbox}}",
    receivedByMail: "Ricevuta via mail su {{mailbox}}",
    composer: {
      reply: {
        placeholder: "Risponda al cliente…",
        send: "Invia risposta",
        hint: "Va a {{email}} e resta nel ticket.",
        noEmail:
          "Nessuna email registrata: il cliente lo vede solo nel ticket.",
      },
      note: {
        placeholder: "Nota per il team di assistenza…",
        send: "Salva nota",
      },
      userEmail: {
        placeholder: "Incolli l'email del cliente…",
        send: "Archivia email del cliente",
      },
    },
  },

  email: {
    reply: {
      subject: "{{tag}} Re: {{title}}",
      title: "L'assistenza ha risposto al ticket {{ticketRef}}",
      previewText: "Nuova risposta su: {{title}}",
      greeting: "Gentile {{name}},",
      intro:
        "L'assistenza ha risposto al suo ticket {{ticketRef}} ({{title}}):",
      cta: "Apra il suo ticket",
      answerHint:
        "Risponda dalla pagina del ticket, oppure risponda a questa email lasciando il numero del ticket nell'oggetto.",
    },
    userMessage: {
      subject: "{{tag}} Nuovo messaggio da {{name}}: {{title}}",
      title: "Nuovo messaggio nel ticket {{ticketRef}}",
      previewText: "{{name}} ha scritto nel suo ticket",
      intro:
        "{{name}} ha aggiunto un messaggio al ticket {{ticketRef}} ({{title}}):",
      cta: "Apri il ticket",
    },
  },

  emailTemplates: {
    category: "Ticket di assistenza",
    reply: {
      name: "Risposta a un ticket di assistenza",
      description:
        "La risposta dell'assistenza a un cliente, con il link al ticket e il numero del ticket nell'oggetto.",
    },
    userMessage: {
      name: "Ticket di assistenza: nuovo messaggio del cliente",
      description:
        "Avvisa l'assistenza che un cliente ha aggiunto un messaggio al suo ticket.",
    },
  },

  errors: {
    assigneeNotSupport:
      "Solo un admin del supporto può essere responsabile di un ticket.",
    ticketNotFound: "Nessun ticket {{ticketId}} trovato per questo account.",
    database: "Impossibile leggere o salvare il ticket: {{error}}",
    messageNotSaved: "Il messaggio non è stato salvato. Riprovi.",
    nothingToUpdate:
      "Indichi uno stato, una priorità o una categoria da cambiare.",
    validation: {
      title: "Controlli i dati",
      description: "Alcuni campi mancano o non sono validi.",
    },
    network: {
      title: "Problema di connessione",
      description: "La richiesta non ha raggiunto il server. Riprovi.",
    },
    unauthorized: {
      title: "Accesso richiesto",
      description: "Acceda per vedere i suoi ticket di assistenza.",
    },
    forbidden: {
      title: "Non consentito",
      description: "Il suo account non può aprire questa pagina.",
    },
    notFound: {
      title: "Ticket non trovato",
      description: "Questo ticket non esiste o appartiene a un'altra persona.",
    },
    serverError: {
      title: "Errore del server",
      description:
        "Qualcosa si è rotto da parte nostra. Riprovi tra un minuto.",
    },
    unknown: {
      title: "Errore imprevisto",
      description: "Qualcosa è andato storto. Riprovi.",
    },
    unsavedChanges: {
      title: "Modifiche non salvate",
      description: "Prima invii o scarti il messaggio.",
    },
    conflict: {
      title: "Il ticket è cambiato",
      description:
        "Qualcuno ha aggiornato questo ticket. Ricarichi la pagina e riprovi.",
    },
  },
};
