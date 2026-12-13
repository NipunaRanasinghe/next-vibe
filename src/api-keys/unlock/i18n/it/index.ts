import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Accesso API",
  enums: {
    unlockSource: {
      noCardPayment: "Nessun pagamento con carta",
      waitingPeriod: "Periodo di attesa concluso",
      verified: "Identità verificata",
      admin: "Account amministratore",
      locked: "Limitato",
    },
    verificationStatus: {
      pending: "In attesa di revisione",
      approved: "Approvata",
      rejected: "Respinta",
    },
    verificationKind: {
      idCheck: "Verifica dell’identità",
      appeal: "Richiesta di revisione",
    },
    unlockHold: {
      paymentRisk:
        "Verifica dell’identità richiesta dopo un pagamento con carta",
      rejectedCheck: "Verifica respinta",
      awaitingCardPayment:
        "Dopo un rimborso: in attesa di un nuovo pagamento con carta",
    },
    documentType: {
      passport: "Passaporto",
      idCard: "Carta d’identità",
      drivingLicence: "Patente di guida",
    },
    rejectReason: {
      nameMismatch: "il nome non corrisponde a quello del pagamento con carta",
      unreadable: "la foto è troppo sfocata o tagliata per poterla leggere",
      notAnId:
        "il file non è un passaporto, una carta d’identità o una patente",
      expired: "il documento è scaduto",
      other: "da questa foto non siamo riusciti a confermarlo",
    },
    decision: {
      approve: "Approva",
      reject: "Respingi",
    },
  },
  errors: {
    validation: {
      title: "Controlla i dati",
      description: "Alcuni campi mancano o non sono validi.",
    },
    unauthorized: {
      title: "Prima accedi",
      description: "Accedi per vedere o sbloccare il tuo accesso API.",
    },
    server: {
      title: "Problema da parte nostra",
      description: "Non siamo riusciti a completare. Riprova tra un minuto.",
    },
    unknown: {
      title: "Errore imprevisto",
      description: "Qualcosa è andato storto. Riprova.",
    },
    network: {
      title: "Nessuna connessione",
      description: "Controlla la connessione e riprova.",
    },
    forbidden: {
      title: "Non consentito",
      description: "Il tuo account non può farlo.",
    },
    notFound: {
      title: "Non trovato",
      description: "Non troviamo questo account o questa verifica.",
    },
    conflict: {
      title: "Non possibile adesso",
      description:
        "È in conflitto con lo stato attuale. Ricarica la pagina e riprova.",
    },
    unsaved: {
      title: "Modifiche non salvate",
      description: "Prima invia o scarta le modifiche.",
    },
  },
  status: {
    title: "Sblocco API",
    titleShort: "Sblocco API",
    description:
      "Perché il tuo uso dell’API è limitato, quando si sblocca e come sbloccarlo subito con una verifica dell’identità.",
    response: {
      status: "Stato dello sblocco",
    },
    success: {
      title: "Stato caricato",
      description: "Lo stato di sblocco della tua API è aggiornato.",
    },
    widget: {
      paymentRiskTitle: "Verifica la tua identità per usare l’API",
      paymentRiskWhy:
        "Sono state usate carte rubate per acquistare crediti. Per usare l’API serve quindi una verifica d’identità approvata o un ricorso accolto, mentre qui puoi continuare a chattare.",
      paymentRiskError:
        "Per evitare acquisti di crediti con carte rubate, verifica la tua identità su {{url}}.",
      paymentRiskVerify: "Avvia la verifica dell’identità",
      paymentRiskSupport: "Contatta l’assistenza per la verifica",
      lockedTitle: "Per ora il tuo uso dell’API è limitato",
      why: "Sono state usate carte rubate per acquistare crediti, quindi l’API si sblocca del tutto {{days}} giorni dopo il primo pagamento con carta. Puoi usarla prima se la verifica d’identità viene approvata.",
      meanwhile:
        "Durante l’attesa, l’API e le istanze collegate condividono un limite di {{cap}} crediti. Qui puoi continuare a usare i tuoi crediti in chat.",
      usedInWindow:
        "{{spent}} crediti su {{cap}} usati tra API e istanze collegate",
      trusted:
        "In più {{credits}} crediti da pagamenti in cripto o regali, che l’API può usare per intero.",
      unlocksAt: "Si sblocca da solo il {{date}} (mancano {{remaining}}).",
      remainingDays: "{{count}} giorni",
      remainingHours: "{{count}} h",
      whyNoId:
        "Sono state usate carte rubate per acquistare crediti, quindi l’API si sblocca del tutto {{days}} giorni dopo il primo pagamento con carta.",
      afterRefund:
        "Un pagamento su questo account è stato rimborsato o contestato. L’API completa si sblocca {{days}} giorni dopo il tuo prossimo pagamento con carta. I pagamenti in crypto valgono subito sull’API.",
      rejectedHold:
        "La tua verifica è stata respinta, quindi questo account non si sblocca da solo. Puoi chiederci di rivedere la decisione.",
      appealPending:
        "Hai chiesto un riesame il {{date}}. Una persona del nostro team leggerà la richiesta e ti scriverà per comunicarti l’esito.",
      appealRejected:
        "Abbiamo esaminato la tua richiesta e non possiamo sbloccare l’API.",
      appealRejectedReason:
        "Abbiamo esaminato la tua richiesta e non possiamo sbloccare l’API: {{reason}}.",
      appealHint:
        "Ci è sfuggito qualcosa? Spiegaci cosa dobbiamo sapere e una persona del nostro team riesaminerà il tuo caso.",
      appealCta: "Chiedi una revisione",
      appealLater: "Puoi chiedere una nuova revisione dal {{date}}.",
      idCheckSoon: "La verifica dell’identità arriva presto.",
      code: "Il tuo codice per il selfie:",
      codeHow:
        "Scrivi questo codice a mano su un foglietto. Poi scatta un selfie tenendo il documento e il foglietto, con viso, documento e codice leggibili. Esempio: un foglietto con scritto {{example}} accanto al tuo passaporto.",
      codeExpires: "Valido fino al {{date}}. Dopo ricevi un nuovo codice.",
      pending:
        "Hai inviato la verifica il {{date}}. La nostra assistente IA Thea se ne occupa e ti comunicheremo l’esito via e-mail.",
      rejected: "La tua verifica dell’identità è stata respinta: {{reason}}.",
      verifyCta: "Sblocca ora con la verifica dell’identità",
      unlockedTitle: "Accesso API completo",
      source: {
        noCardPayment:
          "Nessun pagamento con carta su questo account, quindi non c’è nulla da sbloccare.",
        waitingPeriod:
          "Sbloccato: il tuo primo pagamento con carta risale a più di {{days}} giorni fa.",
        verified: "Sbloccato grazie alla tua verifica dell’identità approvata.",
        appeal: "Sbloccato dopo l’esame della tua richiesta.",
        admin: "Account amministratore: mai limitato.",
      },
      loading: "Caricamento dello stato API…",
      remoteRiskError:
        "Per evitare acquisti di crediti con carte rubate, il fornitore collegato ti chiede di verificare la tua identità su {{url}}.",
      remoteAllowanceError:
        "Il fornitore collegato limita l’uso dei crediti per evitare acquisti con carte rubate e i {{remaining}} crediti che ti restano non bastano per questa richiesta ({{url}}).",
      remoteVerify: "Apri la verifica d’identità",
      remoteReviewPrivacy:
        "L’assistente IA Thea verifica il documento e il selfie usando il pagamento con carta e il codice monouso, e la decisione avvia la cancellazione delle foto dalla casella di verifica.",
      remoteErrorWithPrivacy: "{{reason}} {{privacy}}",
      reviewPrivacy:
        "La nostra assistente IA Thea verifica il documento e il selfie usando il pagamento con carta e il codice monouso. La decisione avvia la cancellazione delle foto dalla nostra casella di verifica, e puoi chiedere a una persona di riesaminare il caso.",
    },
  },
  submit: {
    title: "Sblocca l’API con la verifica dell’identità",
    titleShort: "Verifica identità",
    description:
      "Verifichiamo i documenti perché sono state usate carte rubate per acquistare crediti. La nostra assistente IA Thea verifica il documento e il selfie usando il pagamento con carta e il codice, e la decisione avvia la cancellazione delle foto dalla casella di verifica.",
    intro:
      "Verifichiamo i documenti perché sono state usate carte rubate per acquistare crediti. Invia una foto del passaporto, della carta d’identità o della patente e un selfie in cui mostri il documento e il codice.",
    privacy: {
      title: "Che fine fa la tua foto",
      aiReview:
        "La nostra assistente IA Thea confronta il nome sul documento con quello riportato nel pagamento, confronta il tuo volto con la foto del documento e verifica il codice scritto a mano. Poi decide se approvare la verifica.",
      provider:
        "Anthropic (USA) elabora le foto e i dati per il controllo con l’IA, direttamente o tramite OpenRouter.",
      human:
        "Se Thea respinge la verifica, puoi chiedere qui che una persona riesamini la decisione.",
      noStorage:
        "Le foto arrivano nella nostra casella di verifica. Nel database conserviamo il fascicolo della verifica.",
      deletion:
        "La decisione avvia la cancellazione dell’e-mail con le foto dalla nostra casella di verifica. Conserviamo il fascicolo e un’impronta digitale del file per rilevare quando più account inviano lo stesso documento.",
      redact:
        "Puoi oscurare il numero del documento. Lascia visibili il nome, la foto, il tipo di documento e la data di scadenza.",
      linkPrefix: "Tutti i dettagli:",
      link: "Informativa sulla privacy, verifica dell’identità per l’API",
    },
    fields: {
      documentType: {
        label: "Documento",
        description: "Quale documento c’è nella foto.",
      },
      document: {
        label: "Foto del documento",
        description:
          "JPG, PNG, WebP, HEIC o PDF, fino a 8 MB. Il lato con il tuo nome e la tua foto.",
        validation: {
          required: "Aggiungi una foto del documento.",
          tooLarge: "Il file supera gli 8 MB.",
        },
      },
      selfie: {
        label: "Selfie con documento e codice",
        description:
          "Tu, con il documento accanto a un foglietto su cui hai scritto a mano il codice monouso della pagina delle chiavi API. JPG, PNG, WebP o HEIC, fino a 8 MB.",
        validation: {
          required: "Aggiungi il selfie con documento e codice.",
        },
      },
      consent: {
        label:
          "Acconsento che l’assistente IA Thea esamini la foto del mio documento e i dati del pagamento con carta e decida se sbloccare il mio accesso all’API. Anthropic (USA) elabora le foto e i dati di verifica e posso chiedere a una persona di riesaminare la decisione.",
        description:
          "Consenso obbligatorio ai sensi degli articoli 6, paragrafo 1, lettera a, e 22, paragrafo 2, lettera c, del GDPR. Puoi revocarlo quando vuoi.",
        validation: {
          required:
            "Spunta la casella perché Thea possa esaminare il tuo documento.",
        },
      },
      biometricConsent: {
        label:
          "Acconsento che Thea confronti il mio volto nel selfie con la foto sul documento. Il confronto può comportare il trattamento di dati biometrici.",
        description:
          "Serve un consenso distinto (articolo 9, paragrafo 2, lettera a, del GDPR). La decisione avvia la cancellazione del selfie dalla casella di verifica.",
        validation: {
          required:
            "Spunta la casella perché Thea possa confrontare il selfie con il documento.",
        },
      },
    },
    response: {
      verificationId: "Verifica identità",
      status: "Stato",
    },
    backButton: "Indietro",
    submitButton: {
      label: "Invia per la verifica",
      loading: "Invio in corso…",
    },
    success: {
      title: "Verifica inviata",
      description:
        "La nostra assistente IA Thea verifica le foto usando il pagamento con carta e il codice. Ti comunicheremo l’esito via e-mail.",
    },
    done: "Grazie per aver inviato le foto. La nostra assistente IA Thea le verifica usando il pagamento con carta e il codice, poi ti comunicheremo l’esito via e-mail.",
    errors: {
      alreadyUnlocked:
        "Il tuo accesso API è già sbloccato. Nessuna verifica necessaria.",
      alreadyPending:
        "Hai già inviato una verifica. Aspetta l’esito prima di inviarne un’altra.",
      badDocument:
        "Non riusciamo a leggere questo file. Invia un JPG, PNG, WebP, HEIC o PDF fino a 8 MB.",
      badSelfie:
        "Non riusciamo a leggere il selfie. Invia un JPG, PNG, WebP o HEIC fino a 8 MB.",
      mailFailed:
        "Non siamo riusciti a inviare le foto alla casella di verifica. Riprova tra qualche minuto.",
      disabled:
        "Al momento non puoi caricare un documento d’identità. Trovi le istruzioni nella pagina «Chiavi API».",
      useAppeal:
        "La tua verifica è stata respinta. Invece di inviarne una nuova, chiedi una revisione.",
      selfieRequired:
        "Aggiungi il selfie con il documento e il codice scritto a mano. Ci servono entrambe le foto.",
      codeExpired:
        "Il tuo codice è scaduto. Ricarica la pagina per averne uno nuovo e rifai il selfie.",
    },
  },
  appeal: {
    title: "Chiedi la revisione della tua verifica",
    titleShort: "Chiedi revisione",
    description:
      "Verifichiamo i documenti perché sono state usate carte rubate per acquistare crediti. Se abbiamo respinto la tua verifica, puoi chiedere che una persona del nostro team riesamini la decisione.",
    intro:
      "Verifichiamo i documenti perché sono state usate carte rubate per acquistare crediti. Dicci cosa dobbiamo sapere e una persona del nostro team esaminerà la richiesta.",
    privacy: {
      decision:
        "Una persona del nostro team decide sul ricorso. Se invii nuove foto, le usiamo per controllare il pagamento con carta e la nostra assistente IA Thea può aiutare nel confronto.",
      deletion:
        "La decisione avvia la cancellazione delle nuove foto dalla casella di verifica. Conserviamo il tuo messaggio e il fascicolo, inclusa un’impronta digitale del file se hai inviato un nuovo documento.",
    },
    fields: {
      message: {
        label: "Il tuo messaggio",
        description: "Da 10 a 1.000 caratteri. Cosa dovremmo sapere?",
        placeholder:
          "La carta è della mia compagna, condividiamo questo account.",
        validation: {
          tooShort: "Scrivi almeno 10 caratteri.",
          tooLong: "Resta sotto i 1.000 caratteri.",
        },
      },
      documentType: {
        label: "Documento (facoltativo)",
        description: "Quale documento compare nella nuova foto.",
      },
      document: {
        label: "Nuova foto di un documento (facoltativa)",
        description:
          "JPG, PNG, WebP, HEIC o PDF, fino a 8 MB. Solo se una nuova foto aiuta.",
      },
      consent: {
        label:
          "Acconsento che unbottled.ai esamini le mie nuove foto e i dati del pagamento con carta per il mio ricorso. La decisione spetta a una persona e l’assistente IA Thea può aiutare nel confronto tramite Anthropic (USA).",
        description: "Serve solo se aggiungi una foto.",
      },
    },
    response: {
      verificationId: "Richiesta di revisione",
      status: "Stato",
    },
    backButton: "Indietro",
    submitButton: {
      label: "Invia richiesta",
      loading: "Invio in corso...",
    },
    success: {
      title: "Richiesta inviata",
      description:
        "Una persona del nostro team leggerà la tua richiesta e ti invierà l’esito via e-mail.",
    },
    done: "Grazie per averci spiegato cos’è successo. Una persona del nostro team esaminerà il ricorso e ti comunicherà l’esito via e-mail.",
    errors: {
      notRejected:
        "Puoi chiedere una revisione solo dopo una verifica respinta.",
      alreadyPending:
        "Hai già una richiesta in attesa. Aspetta l’esito prima di inviarne un’altra.",
      cooldown: "Puoi chiedere una nuova revisione dal {{date}}.",
      documentDisabled:
        "Il caricamento delle foto non è ancora disponibile. Invia il messaggio senza foto.",
      documentTypeRequired: "Scegli quale documento compare nella foto.",
      mailFailed:
        "Non siamo riusciti a inviare la richiesta alla casella di verifica. Riprova tra qualche minuto.",
    },
  },
  review: {
    list: {
      title: "Verifiche da esaminare",
      titleShort: "Verifiche",
      description:
        "Verifiche d’identità e ricorsi aiutano a prevenire gli acquisti con carte rubate. Le foto dei documenti e i selfie sono nella casella di verifica.",
      response: {
        pending: "In attesa di decisione",
      },
      success: {
        title: "Elenco caricato",
        description: "Queste verifiche aspettano una decisione.",
      },
      widget: {
        empty: "Nessuna verifica in attesa.",
        submitted: "Inviata: {{date}}",
        selfie: "selfie allegato",
        sameDocument: "Stesso file inviato da altri account: {{count}}",
        approve: "Approva",
        reject: "Respingi",
        noDocument: "nessun documento",
        message: "Messaggio: {{message}}",
        code: "codice {{code}}",
      },
    },
    decide: {
      title: "Decidi una verifica",
      titleShort: "Decidi",
      description:
        "Approva o respingi la verifica o il ricorso. Salvando la decisione, il sistema tenta di cancellare dalla casella di verifica l’e-mail e gli eventuali allegati.",
      fields: {
        verificationId: {
          label: "Verifica identità",
          description: "L’id nell’oggetto dell’email di revisione.",
        },
        decision: {
          label: "Decisione",
          description: "Approvare sblocca subito l’API.",
        },
        rejectReason: {
          label: "Motivo (in caso di rifiuto)",
          description:
            "Obbligatorio per una verifica, facoltativo per una richiesta di revisione. L’utente lo vede nell’email con l’esito.",
        },
      },
      response: {
        status: "Stato",
        decidedAt: "Deciso il",
        documentDeleted: "Email di revisione cancellata",
      },
      backButton: "Indietro",
      submitButton: {
        label: "Salva decisione",
        loading: "Salvataggio…",
      },
      success: {
        title: "Decisione salvata",
        description: "L’utente riceve un’email con l’esito.",
      },
      widget: {
        deleted:
          "Abbiamo cancellato l’e-mail di verifica e gli eventuali allegati dalla casella di verifica.",
        notDeleted:
          "La cancellazione dalla casella di verifica non è stata confermata. Cancella l’e-mail a mano in quella casella.",
      },
      errors: {
        reasonRequired: "Scegli un motivo per il rifiuto.",
        notPending: "Questa verifica non esiste o è già stata decisa.",
      },
    },
  },
  mail: {
    approved: {
      subject: "Il tuo accesso API è sbloccato",
      greeting: "Ciao {{name}},",
      body: "La tua verifica d’identità è stata approvata. Ora puoi usare tutti i tuoi crediti tramite l’API.",
    },
    rejected: {
      subject: "La tua verifica dell’identità non è andata a buon fine",
      greeting: "Ciao {{name}},",
      body: "Non abbiamo potuto approvare la tua verifica d’identità perché {{reason}}.",
      next: "Puoi chiedere un riesame dalla pagina delle chiavi API. In chat puoi continuare a usare i tuoi crediti.",
    },
    appealApproved: {
      subject: "Il tuo accesso API è sbloccato",
      greeting: "Ciao {{name}},",
      body: "Abbiamo accolto il tuo ricorso. Ora puoi usare tutti i tuoi crediti tramite l’API.",
    },
    appealRejected: {
      subject: "La tua richiesta di revisione non è andata a buon fine",
      greeting: "Ciao {{name}},",
      body: "Abbiamo esaminato il tuo ricorso e non abbiamo potuto sbloccare il tuo accesso all’API.",
      reason: "Motivo: {{reason}}.",
      next: "Puoi inviare una nuova richiesta dalla pagina delle chiavi API a partire dal {{date}}. In chat puoi continuare a usare i tuoi crediti.",
    },
    deleted:
      "Dopo la decisione abbiamo cancellato la foto del documento e il selfie dalla nostra casella di verifica.",
    link: "Le tue chiavi API: {{url}}",
    idReview:
      "Chiediamo di verificare l’identità perché sono state usate carte rubate per acquistare crediti. La nostra assistente IA Thea ha verificato il documento e il selfie usando il pagamento con carta e il codice monouso.",
    appealReview:
      "Verifichiamo i documenti perché sono state usate carte rubate per acquistare crediti. Una persona del nostro team ha esaminato il tuo ricorso.",
    appealPhotoReview:
      "Abbiamo usato le nuove foto che hai inviato per controllare il pagamento con carta.",
    deletionUnconfirmed:
      "Non abbiamo potuto confermare la cancellazione della foto del documento e del selfie dalla nostra casella di verifica.",
  },
};
