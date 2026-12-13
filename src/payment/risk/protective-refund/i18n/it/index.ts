import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Rimborso di protezione",
  description:
    "Rimborsa tutti i pagamenti di un account o quelli selezionati. Chiudi gli abbonamenti interessati e rimuovi i crediti residui di quegli acquisti.",
  account: "ID account",
  payments: "ID dei pagamenti",
  resume: "ID del caso da riprendere",
  validation:
    "Indica un account, un elenco di pagamenti o un caso da riprendere.",
  confirm: "Conferma rimborso",
  case: "Caso di rimborso",
  complete: "Rimborso completato",
  pending: "Alcune operazioni sono ancora in sospeso",
  mailSent: "Email al cliente inviata",
  mailPending: "Email al cliente in attesa",
  mailUnconfirmed: "Consegna dell’email al cliente non confermata",
  email: {
    subject: "Abbiamo rimborsato i tuoi pagamenti",
    refunded:
      "Non abbiamo potuto verificare il pagamento con carta, quindi abbiamo rimborsato per intero {{amount}}.",
    free: "Puoi continuare a usare il piano gratuito.",
    crypto: "Paga in criptovaluta",
    reply:
      "Se la carta era tua, rispondi a questa email e riesamineremo il caso.",
  },
};
