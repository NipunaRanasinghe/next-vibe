import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Confidentialité bancaire",
  description:
    "Vérifiez les opérations des comptes mixtes avant leur transfert en comptabilité.",
  connection: "Connexion bancaire",
  empty: "Aucune opération n’attend d’examen pour cette connexion.",
  selectConnection:
    "Choisissez une connexion bancaire pour afficher ses réglages.",
  policy: "Paramètres de confidentialité",
  policyDescription:
    "Définissez quelles opérations peuvent être transférées en comptabilité.",
  mode: "Mode",
  retention: "Conservation en jours",
  rules: "Règles",
  rulesUsed: "{{count}} règles sur {{max}} utilisées",
  rulesSearch: "Rechercher une règle",
  rulesPrevious: "Précédent",
  rulesNext: "Suivant",
  rulesPage: "Page {{page}} sur {{pages}}",
  suggestions: "Fournisseurs suggérés",
  inbox: "Opérations à examiner",
  decision: "Décision concernant cette opération",
  decisionDescription:
    "Importez l’opération professionnelle ou effacez les détails de l’opération privée.",
  operation: "Action sur la règle",
  ruleField: "Champ à comparer",
  ruleMatch: "Type de correspondance",
  literal: "Texte à comparer",
  outcome: "Résultat",
  ruleSupplier: "Fournisseur pour les totaux (facultatif)",
  chooseSupplier: "Choisir un fournisseur",
  clearSupplier: "Retirer le fournisseur",
  identity: "Identifiant de l’opération",
  always: "Toujours appliquer cette décision à ce même tiers",
  apply: "Appliquer",
  saved: "Enregistré",
  ruleSaved: "Règle enregistrée",
  ruleFailed: "La décision a été enregistrée. La règle n’a pas pu l’être.",
  addSuggestion: "Ajouter comme règle professionnelle",
  editPolicy: "Modifier les paramètres",
  editRule: "Ajouter ou modifier une règle",
  approving: "Import professionnel en attente",
  privateAction: "Privé",
  businessAction: "Professionnel",
  expires: "Expire le {{date}}",
  businessExplanation:
    "En mode professionnel, les nouvelles opérations sans règle passent en comptabilité.",
  privateExplanation:
    "En mode compte privé, aucun solde bancaire professionnel n'est conservé : les opérations professionnelles validées sont comptabilisées en apports ou prélèvements de l'exploitant.",
  modes: {
    mixed: "Compte mixte",
    business: "Compte exclusivement professionnel",
    private: "Compte privé (apports/prélèvements)",
  },
  outcomes: {
    business: "Professionnelle",
    private: "Privée",
  },
  ruleFields: {
    counterparty: "Tiers",
    iban: "IBAN",
    description: "Description",
  },
  matches: {
    equals: "Exacte",
    contains: "Contient",
    startsWith: "Commence par",
  },
  operations: {
    policy: "Modifier les paramètres",
    set: "Ajouter ou remplacer la règle",
    remove: "Supprimer la règle",
  },
  errors: {
    rulesFull:
      "Cette connexion compte déjà {{max}} règles. Supprimez celles qui ne servent plus, puis ajoutez la nouvelle.",
    forbidden: "Cette connexion bancaire ne vous appartient pas.",
    invalid: "Vérifiez les champs et réessayez.",
    conflict: "L’opération a changé ou ses justificatifs ont expiré.",
    unavailable: "L’opération de confidentialité a échoué.",
    import: "L’opération approuvée n’a pas pu être importée.",
  },
  firstSetupHint:
    "Le filtre de confidentialité est actif. Les opérations conformes à vos règles professionnelles vont au grand livre. Les inconnues attendent 30 jours dans la boîte de vérification, les privées sont effacées.",
  ruleLiteral: "Reconnaître par",
  ruleLiteralHint:
    "Raccourcissez à la partie toujours présente, par exemple UAI pour un paiement par carte.",
  autoMatched: "Rapproché d'une facture",
  progress: "{{done}} sur {{total}} triées",
  sentToBooks: "{{name}} passe en comptabilité",
  keptPrivate: "{{name}} reste privé, détails effacés",
  matchedBill: "rapproché d'une facture",
  inboxDone: "Plus rien à vérifier",
  inboxDoneHint:
    "Les nouvelles opérations inconnues arrivent ici après chaque import et y restent 30 jours.",
  unnamed: "Opération bancaire",
  remember: "Retenir pour la prochaine fois",
  supplierSuggested: "Proposé d'après le libellé bancaire.",
  laterAction: "Plus tard",
  upNext: "À suivre ({{count}})",
};
