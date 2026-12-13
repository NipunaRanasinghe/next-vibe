import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Blocco dei pagamenti con carta",
  description: "Blocca o riattiva i pagamenti con carta per un account.",
  account: "ID account",
  block: "Blocca i pagamenti con carta",
  reason: "Motivo interno",
  save: "Salva decisione",
  saved: "Decisione salvata.",
  audit: "ID di registro",
  state: "Pagamenti con carta",
  blocked: "Bloccati",
  cleared: "Consentiti",
  errors: {
    forbidden: "Servono i permessi di amministratore.",
    missing: "Account non trovato.",
    validation:
      "Inserisci l’ID dell’account, scegli lo stato e indica il motivo.",
    failed: "Impossibile salvare la decisione.",
    checkoutBlocked: "I pagamenti con carta sono bloccati per questo account.",
  },
};
