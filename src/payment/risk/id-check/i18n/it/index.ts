import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Richiedi verifica dell’identità",
  description:
    "Richiedi una nuova approvazione dell’identità per accedere all’API.",
  account: "ID account",
  require: "Richiedi verifica",
  releaseHint:
    "Disattiva per rimuovere il blocco manuale. Le regole sul rischio di pagamento restano in vigore.",
  reason: "Motivo interno",
  save: "Salva decisione",
  audit: "ID di registro",
  required: "Verifica richiesta",
  released: "Blocco manuale rimosso",
  errors: {
    forbidden: "Accesso amministratore richiesto.",
    missing: "Account non trovato.",
    validation: "Inserisci ID account e motivo.",
    failed: "Impossibile salvare la decisione.",
  },
};
