import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Rischio di pagamento",
  whopScore: "Punteggio di rischio Whop: {{score}}",
  threeDsUnverified: "3D Secure non verificato",
  countryMismatch: "Paese di fatturazione diverso",
  addressMismatch: "Indirizzo di fatturazione USA incoerente",
  rapidLadder: "Importi crescenti subito dopo l’iscrizione",
  lowUsage:
    "Pochi crediti usati prima del passaggio a un piano superiore ({{credits}})",
  assessmentScore: "Rischio di pagamento {{score}}/100",
  level: {
    low: "Rischio basso",
    highUnclear: "Rischio alto, caso incerto",
    clear: "Rischio evidente",
  },
  action: {
    none: "Nessuna azione",
    identityReview: "Verifica dell’identità richiesta",
    refundReview: "Rimborso da valutare",
    refunded: "Rimborso precauzionale eseguito",
    refundFailed: "Rimborso precauzionale non riuscito",
  },
  signal: {
    processor: "Rischio secondo il gestore dei pagamenti",
    threeDs: "3D Secure non verificato",
    paymentCountry: "Paese del pagamento diverso",
    disposableEmail: "Indirizzo email usa e getta",
    newEmailDomain: "Dominio email comparso da poco sul servizio",
    emailCountry: "Il dominio email e la carta indicano paesi diversi",
    address: "Indirizzo di fatturazione USA incoerente",
    ladder: "Importi crescenti subito dopo l’iscrizione",
    lowUsage: "Pochi crediti usati prima dell’acquisto",
    fastPayment: "Pagamento subito dopo l’iscrizione",
    repeatedPayments: "Più pagamenti ravvicinati",
    paymentIdentities: "Più carte o account del gestore",
    processorBlocks: "Pagamenti bloccati dal gestore",
    relatedAccounts: "Account collegati",
    priorRefunds: "Rimborsi precedenti",
    priorDisputes: "Contestazioni precedenti",
    confirmedFraud: "Storni precedenti per frode",
  },
};
