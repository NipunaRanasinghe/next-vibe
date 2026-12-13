import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Ricorsi sui rimborsi di sicurezza",
  customer: {
    title: "Ricorsi sui rimborsi",
    description:
      "Consulta i pagamenti rimborsati per motivi di sicurezza e segui l’esito dei tuoi ricorsi.",
    appeal: "Contesta il rimborso",
    decidedOn: "Decisione del {{date}}",
    identity: "Gestisci la verifica dell’identità per l’API",
  },
  submit: {
    title: "Contesta un rimborso",
    description:
      "Raccontaci cos’è successo. Ometti numeri di carte e documenti d’identità.",
    message: "Cos’è successo?",
    send: "Invia il ricorso",
    done: "Abbiamo ricevuto il tuo ricorso.",
  },
  review: {
    title: "Ricorsi sui rimborsi di sicurezza",
    description:
      "Esamina i ricorsi dei clienti sui pagamenti rimborsati per motivi di sicurezza.",
    allStatuses: "Tutti gli stati",
    clearFilters: "Azzera i filtri",
    empty: "Nessun ricorso corrisponde ai filtri.",
    customer: "ID account",
    identity: "Verifica dell’identità per l’API",
    noIdentity: "Nessuna verifica registrata",
    submittedAt: "Ricorso ricevuto il",
    decidedAt: "Data della decisione",
    reviewer: "ID di chi ha esaminato il ricorso",
    deletedReviewer: "Account eliminato",
    decide: "Decidi sul ricorso",
    decideDescription: "Registra l’esito della valutazione e il suo motivo.",
    note: "Nota interna",
    noteHint:
      "Indica gli elementi su cui si basa la decisione. La nota resta interna.",
    save: "Salva la decisione",
    saved: "Decisione salvata.",
  },
  fields: {
    transaction: "ID del pagamento",
    status: "Stato",
    page: "Pagina",
    more: "Altri risultati",
    appealId: "ID del ricorso",
    decision: "Decisione",
  },
  status: {
    pending: "In attesa di esame",
    approved: "Accolto",
    rejected: "Respinto",
  },
  decision: {
    approve: "Accogli il ricorso",
    reject: "Respingi il ricorso",
  },
  paging: {
    previous: "Pagina precedente",
    next: "Pagina successiva",
  },
  errors: {
    validation: "Controlla i campi e riprova.",
    network: "Connessione interrotta. Riprova.",
    unauthorized: "Accedi per continuare.",
    forbidden: "Servono i permessi di amministratore per esaminare i ricorsi.",
    notFound: "Ricorso non trovato.",
    ineligible: "Il rimborso di questo pagamento non può essere contestato.",
    selfReview:
      "Il tuo ricorso deve essere esaminato da un altro amministratore.",
    conflict: "Per questo ricorso è già stata registrata una decisione.",
    server: "Non siamo riusciti a completare la richiesta. Riprova.",
    unsaved: "Ci sono modifiche da salvare.",
  },
};
