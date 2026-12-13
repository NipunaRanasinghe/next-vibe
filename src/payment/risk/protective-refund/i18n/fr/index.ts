import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Remboursement de protection",
  description:
    "Remboursez les paiements d’un compte ou une sélection. Résiliez les abonnements concernés et retirez les crédits restants issus de ces achats.",
  account: "Identifiant du compte",
  payments: "Identifiants des paiements",
  resume: "Identifiant du dossier à reprendre",
  validation:
    "Indiquez un compte, une liste de paiements ou un dossier à reprendre.",
  confirm: "Confirmer le remboursement",
  case: "Dossier de remboursement",
  complete: "Remboursement terminé",
  pending: "Certaines actions restent à traiter",
  mailSent: "E-mail au client envoyé",
  mailPending: "E-mail au client en attente",
  mailUnconfirmed: "Remise de l’e-mail au client non confirmée",
  email: {
    subject: "Nous avons remboursé vos paiements",
    refunded:
      "Nous n’avons pas pu vérifier le paiement par carte. Nous vous avons donc remboursé {{amount}} intégralement.",
    free: "Vous pouvez continuer à utiliser l’offre gratuite.",
    crypto: "Payer en cryptomonnaie",
    reply:
      "Si c’était votre carte, répondez à cet e-mail et nous examinerons votre dossier.",
  },
};
