import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Contestations de remboursements de sécurité",
  customer: {
    title: "Contestations de remboursements",
    description:
      "Retrouvez les paiements remboursés par mesure de sécurité et suivez vos contestations.",
    appeal: "Contester ce remboursement",
    decidedOn: "Décision rendue le {{date}}",
    identity: "Gérer la vérification d’identité pour l’API",
  },
  submit: {
    title: "Contester un remboursement",
    description:
      "Décrivez la situation. Ne joignez ni numéro de carte ni pièce d’identité.",
    message: "Que s’est-il passé ?",
    send: "Envoyer la contestation",
    done: "Votre contestation a bien été reçue.",
  },
  review: {
    title: "Contestations de remboursements de sécurité",
    description:
      "Examinez les contestations des clients après un remboursement par mesure de sécurité.",
    allStatuses: "Tous les statuts",
    clearFilters: "Effacer les filtres",
    empty: "Aucune contestation ne correspond à ces filtres.",
    customer: "Identifiant du compte",
    identity: "Vérification d’identité pour l’API",
    noIdentity: "Aucune vérification enregistrée",
    submittedAt: "Reçue le",
    decidedAt: "Décision rendue le",
    reviewer: "Identifiant de la personne chargée de l’examen",
    deletedReviewer: "Compte supprimé",
    decide: "Statuer sur la contestation",
    decideDescription: "Consignez la décision et les motifs qui la justifient.",
    note: "Note interne",
    noteHint:
      "Indiquez sur quels éléments repose la décision. Cette note reste interne.",
    save: "Enregistrer la décision",
    saved: "Décision enregistrée.",
  },
  fields: {
    transaction: "Identifiant du paiement",
    status: "Statut",
    page: "Page",
    more: "Autres résultats",
    appealId: "Identifiant de la contestation",
    decision: "Décision",
  },
  status: {
    pending: "En attente d’examen",
    approved: "Acceptée",
    rejected: "Rejetée",
  },
  decision: {
    approve: "Accepter la contestation",
    reject: "Rejeter la contestation",
  },
  paging: {
    previous: "Page précédente",
    next: "Page suivante",
  },
  errors: {
    validation: "Vérifiez les champs et réessayez.",
    network: "Connexion interrompue. Réessayez.",
    unauthorized: "Connectez-vous pour continuer.",
    forbidden: "L’examen des contestations est réservé aux administrateurs.",
    notFound: "Cette contestation est introuvable.",
    ineligible: "Vous ne pouvez pas contester le remboursement de ce paiement.",
    selfReview: "Un autre administrateur doit examiner votre contestation.",
    conflict: "Cette contestation a déjà fait l’objet d’une décision.",
    server: "La demande n’a pas abouti. Réessayez.",
    unsaved: "Vous avez des modifications non enregistrées.",
  },
};
