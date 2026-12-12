import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    supportTickets: "Tickets de support",
    bugReports: "Signalements de bugs",
    featureRequests: "Suggestions de fonctionnalités",
    supportQueue: "File du support",
  },

  enums: {
    assignee: {
      me: "Assignés à moi",
      unassigned: "Non assignés",
    },
    category: {
      bug: "Bug",
      featureRequest: "Suggestion de fonctionnalité",
      question: "Question",
      billing: "Facturation",
      other: "Autre",
    },
    author: {
      user: "Client",
      support: "Support",
      note: "Note interne",
    },
    replyKind: {
      reply: "Réponse au client",
      note: "Note interne",
      userEmail: "E-mail du client",
    },
  },

  /** Contact status values, labelled in this scope too. */
  status: {
    new: "Ouvert",
    inProgress: "En cours",
    waitingForUser: "En attente du client",
    resolved: "Résolu",
    closed: "Clôturé",
  },
  /** Contact priority values, labelled in this scope too. */
  priority: {
    low: "Basse",
    medium: "Moyenne",
    high: "Haute",
    urgent: "Urgente",
  },
  /** Contact form subjects, labelled in this scope too. */
  subject: {
    helpSupport: "Aide et support",
    generalInquiry: "Question générale",
    technicalSupport: "Support technique",
    accountQuestion: "Question sur le compte",
    billingQuestion: "Question de facturation",
    salesInquiry: "Demande commerciale",
    featureRequest: "Suggestion de fonctionnalité",
    bugReport: "Signaler un bug",
    feedback: "Avis",
    complaint: "Réclamation",
    partnership: "Partenariat",
    other: "Autre",
  },

  fields: {
    assignee: "Assigné à",
    supportAgents: "Équipe support",
    accessToken: {
      label: "Jeton d'accès",
      description:
        "Issu du lien vers le ticket dans un e-mail du support. Ouvre ce seul ticket sans connexion.",
    },
    id: "ID",
    ticketId: {
      label: "Ticket",
      description: "Numéro de ticket comme T-42, ou l'ID du ticket.",
      placeholder: "T-42",
    },
    ticketRef: "Ticket",
    ticketUrl: "Lien du ticket",
    title: "Titre",
    category: "Catégorie",
    status: "Statut",
    priority: "Priorité",
    subject: "Objet du formulaire de contact",
    messageCount: "Messages",
    lastMessagePreview: "Dernier message",
    lastMessageAuthor: "Dernier message de",
    lastActivityAt: "Dernière activité",
    createdAt: "Ouvert le",
    authorType: "De",
    authorName: "Nom",
    body: "Message",
    emailDelivered: "E-mail remis",
    sourceMailbox: "Boîte mail",
    requesterName: "Client",
    requesterEmail: "E-mail",
    isGuest: "Invité",
    waitingOnSupport: "Réponse attendue",
    userId: "ID utilisateur",
    leadId: "ID du lead",
    locale: "Langue",
    page: "Envoyé depuis la page",
  },

  list: {
    title: "Mes tickets de support",
    titleShort: "Tickets de support",
    description:
      "Vos signalements de bugs, suggestions et questions au support, avec leur statut et la dernière réponse. Les réponses sont ici, inutile de fouiller votre boîte mail.",
    openCount: "Tickets ouverts",
    status: {
      label: "Statut",
      description: "Afficher uniquement les tickets avec ces statuts.",
      placeholder: "Tous les statuts",
    },
    success: {
      title: "Tickets chargés",
      description: "Vos tickets de support sont à jour.",
    },
  },

  detail: {
    title: "Ticket de support",
    titleShort: "Ticket",
    description:
      "Un de vos tickets avec tout l'échange : vos messages et chaque réponse du support.",
    success: {
      title: "Ticket chargé",
      description: "Tout l'échange est affiché.",
    },
  },

  reply: {
    title: "Répondre à un ticket de support",
    titleShort: "Répondre",
    description:
      "Ajoutez un message à l'un de vos tickets. Un ticket résolu ou clôturé est rouvert et le support reçoit votre message.",
    message: {
      label: "Message",
      description: "Ce que vous voulez dire au support.",
      placeholder: "Écrivez votre réponse…",
    },
    response: {
      success:
        "Votre message est ajouté au ticket {{ticketRef}}. Le support l'a bien reçu.",
    },
    success: {
      title: "Message envoyé",
      description: "Le support a bien reçu votre message.",
    },
  },

  resolve: {
    title: "Marquer un ticket de support comme résolu",
    titleShort: "Marquer comme résolu",
    description:
      "Confirmez qu'un de vos tickets de support est réglé. Il passe en résolu ; un nouveau message le rouvre.",
    response: {
      success:
        "Le ticket {{ticketRef}} est résolu. Écrivez-y à tout moment pour le rouvrir.",
    },
    success: {
      title: "Ticket résolu",
      description:
        "Ravis que ça fonctionne. Le ticket est clôturé comme résolu.",
    },
  },

  autoResolve: {
    title: "Résoudre d'office les tickets sans réponse",
    titleShort: "Résolution auto des tickets",
    description:
      "Passe en résolu les tickets qui attendent le client sans réponse depuis 7 jours. Un message ultérieur du client les rouvre. Tourne chaque jour.",
    dryRun: {
      label: "Simulation",
      description:
        "Compter seulement les tickets concernés, sans rien modifier.",
    },
    resolved: "Résolus",
    due: "Concernés",
    success: {
      title: "Passage terminé",
      description: "Les tickets sans réponse sont résolus.",
    },
    taskName: "Tickets de support : résolution automatique",
    taskDescription:
      "Chaque jour : résoudre les tickets en attente du client sans réponse depuis 7 jours.",
  },

  notes: {
    feedbackNoAccount:
      "Aucun compte sur ce ticket : les 800 crédits de retour n'ont pas été accordés. Demandez l'e-mail du compte et accordez-les à la main.",
  },
  mailSync: {
    reviewedMatches:
      "Correspondances vérifiées (un ticket et un Message-ID par ligne)",
    title: "Classer dans les tickets les réponses des boîtes mail",
    titleShort: "Synchro e-mails des tickets",
    description:
      "Lit le dossier Envoyés et la boîte de réception des boîtes du support, puis range dans le ticket chaque e-mail échangé entre le support et son client : réponses écrites depuis un logiciel de messagerie et les retours du client. Rattachement d'abord par la référence [#T-42] ou le fil de discussion, sinon par l'adresse du client tant que le ticket est ouvert. Un nouveau ticket passe ensuite en attente du client. Lecture seule, toutes les 5 minutes. Augmentez les jours pour rattraper les anciens tickets.",
    dryRun: {
      label: "Simulation",
      description: "Indique seulement ce qui serait classé. Ne change rien.",
    },
    days: {
      label: "Jours à relire",
      description:
        "Nombre de jours relus dans les deux dossiers. 2 pour le passage normal, davantage pour rattraper les anciens tickets.",
    },
    mailboxes: "Boîtes mail",
    listed: "E-mails trouvés",
    repliesFiled: "Réponses classées",
    answersFiled: "Retours clients classés",
    alreadyOnTicket: "Déjà dans le ticket",
    feedbackCreditsGranted: "Crédits de retour accordés",
    ticketRefs: "Tickets",
    failedMailboxes: "Boîtes injoignables",
    success: {
      title: "Boîtes synchronisées",
      description: "Chaque réponse au client figure dans son ticket.",
    },
    taskName: "Tickets support : synchroniser les réponses des boîtes mail",
    taskDescription:
      "Toutes les 5 minutes : range dans leurs tickets les réponses envoyées depuis les boîtes du support et les retours des clients.",
    errors: {
      notConfigured:
        "Aucune boîte de support n'est configurée sur cette instance.",
      mailbox:
        "Impossible de lire les boîtes du support. Consultez le journal des erreurs.",
    },
  },
  mailIntake: {
    title: "Classer dans les tickets les réponses par e-mail",
    titleShort: "E-mails des tickets",
    description:
      "Lit les e-mails non lus de la boîte du support qui portent une référence de ticket comme [#T-42]. Si l'expéditeur est le client du ticket, le nouveau texte rejoint le ticket comme son message, le ticket est rouvert et l'e-mail passe en lu. Les autres e-mails restent non lus. Tourne toutes les 5 minutes.",
    dryRun: {
      label: "Simulation",
      description: "Indique seulement ce qui serait classé. Ne change rien.",
    },
    limit: {
      label: "E-mails par passage",
      description:
        "Nombre d'e-mails de tickets non lus, les plus récents d'abord, lus à chaque passage.",
    },
    scanned: "E-mails lus",
    filed: "Classés dans les tickets",
    skipped: "Laissés non lus",
    ticketRefs: "Tickets",
    success: {
      title: "Boîte vérifiée",
      description: "Les réponses des clients sont dans leurs tickets.",
    },
    taskName: "Tickets support : classer les réponses par e-mail",
    taskDescription:
      "Toutes les 5 minutes : range dans leurs tickets les réponses des clients reçues dans la boîte du support.",
    errors: {
      notConfigured:
        "Aucune boîte de support n'est configurée sur cette instance.",
      mailbox:
        "Impossible de lire la boîte du support. Consultez le journal des erreurs.",
    },
  },
  admin: {
    list: {
      title: "File du support",
      titleShort: "File du support",
      description:
        "Tous les tickets issus du formulaire de contact et de l'outil de contact de l'IA. Filtrez par statut, catégorie et priorité ; ouvrez un ticket pour répondre.",
      countsByStatus: "Tickets par statut",
      summary:
        "{{open}} ouverts · {{waiting}} en attente du client · {{done}} traités",
      empty: "Aucun ticket ne correspond à ces filtres.",
      search: {
        label: "Recherche",
        description: "Nom, e-mail, texte du message ou numéro de ticket.",
        placeholder: "T-42, nom ou texte…",
      },
      category: {
        label: "Catégorie",
        description: "Afficher uniquement ces catégories.",
        placeholder: "Toutes les catégories",
      },
      priority: {
        label: "Priorité",
        description: "Afficher uniquement ces priorités.",
        placeholder: "Toutes les priorités",
      },
      assignee: {
        label: "Responsable",
        description:
          "Affiche les tickets qui vous sont assignés ou à personne.",
        placeholder: "Tout le monde",
      },
      presets: {
        mine: "Mes tickets",
        unassigned: "Sans responsable",
        needsReply: "Réponse attendue",
        waiting: "En attente du client",
        bugs: "Bugs",
        features: "Suggestions",
      },
      success: {
        title: "File chargée",
        description: "La file du support est à jour.",
      },
    },
    detail: {
      title: "Ticket de support (vue support)",
      titleShort: "Ticket",
      description:
        "Un ticket tel que le support le voit : coordonnées du client, tout l'échange et les notes internes.",
      success: {
        title: "Ticket chargé",
        description: "L'échange et les notes sont affichés.",
      },
    },
    update: {
      assignee: {
        description:
          "Admin du support responsable du ticket. Vide retire l'assignation. La première réponse à un ticket sans responsable l'assigne à la personne qui répond.",
      },
      title: "Modifier un ticket de support",
      titleShort: "Modifier le ticket",
      description:
        "Changer le statut, la priorité ou la catégorie d'un ticket.",
      status: {
        description: "Nouveau statut. Le client le voit sur son ticket.",
      },
      priority: {
        description: "Le degré d'urgence pour le support.",
      },
      category: {
        description: "Bug, suggestion, question, facturation ou autre.",
      },
      success: {
        title: "Ticket mis à jour",
        description: "La modification est enregistrée.",
      },
    },
    reply: {
      title: "Répondre à un ticket de support (support)",
      titleShort: "Réponse du support",
      description:
        "Répondre au ticket d'un client : la réponse est enregistrée sur le ticket et envoyée par e-mail avec un lien vers celui-ci. Type 'note interne' pour une note réservée au support, 'e-mail du client' pour classer un e-mail envoyé par le client. Le courriel part de la boîte du support, la réponse du client revient donc au support. Le support répond aux tickets avec cet outil.",
      body: {
        label: "Message",
        description: "Réponse, note ou texte de l'e-mail du client.",
        placeholder: "Écrivez la réponse…",
      },
      kind: {
        label: "Type",
        description:
          "Une réponse part par e-mail au client. Une note interne reste au support. 'E-mail du client' classe un e-mail qu'il a envoyé.",
      },
      status: {
        label: "Statut ensuite",
        description:
          "Laissez vide : une réponse passe le ticket 'en attente du client', un e-mail client classé le rouvre, une note ne change pas le statut.",
      },
      skipFeedbackCredits: {
        label: "Pas de crédits feedback (spam ou doublon)",
        description:
          "Les rapports de bug et demandes de fonctionnalité des utilisateurs connectés rapportent 800 crédits dès la première réponse. Cochez pour un spam ou un doublon.",
      },
      feedbackCredits: "Crédits feedback accordés",
      response: {
        mailed:
          "Réponse enregistrée sur {{ticketRef}} et envoyée au client par e-mail.",
        noAddress:
          "Réponse enregistrée sur {{ticketRef}}. Le client n'a pas laissé d'adresse e-mail : il ne la verra que sur le ticket.",
        mailFailed:
          "Réponse enregistrée sur {{ticketRef}}, mais l'e-mail au client a échoué. Consultez le journal des erreurs et renvoyez-le.",
        note: "Note interne enregistrée sur {{ticketRef}}.",
        userEmail: "E-mail du client classé sur {{ticketRef}}.",
      },
      success: {
        title: "Enregistré sur le ticket",
        description: "Le message figure sur le ticket.",
      },
    },
  },

  widget: {
    customerSupportActivity: "Demandes d’assistance",
    unassigned: "Personne",
    assigneeMe: "{{name}} (moi)",
    loading: "Chargement du ticket…",
    you: "Vous",
    supportBy: "Support · {{name}}",
    noteBy: "Note interne · {{name}}",
    waitingForYou: "En attente de votre réponse",
    waitingHint:
      "Le support a répondu. Si le problème n'est pas encore réglé, répondez ci-dessous et le ticket sera rouvert.",
    markSolved: "C'est réglé",
    autoResolveHint:
      "Sans réponse sous {{days}} jours, il sera clôturé comme résolu.",
    backToList: "Tous les tickets",
    openedOn: "Ouvert le {{date}}",
    send: "Envoyer",
    sending: "Envoi…",
    save: "Enregistrer",
    saving: "Enregistrement…",
    replyHint: "Le support voit votre réponse immédiatement.",
    reopenHint: "Ce ticket est clôturé. Répondre le rouvre.",
    filters: {
      all: "Tous",
      open: "Ouverts",
      waiting: "Votre réponse attendue",
      done: "Traités",
    },
    newTicket: "Nouveau ticket",
    emptyTitle: "Aucun ticket pour l'instant",
    emptyHint:
      "Vos signalements de bugs, suggestions et questions au support apparaissent ici, avec chaque réponse.",
    openTicket: "Ouvrir le ticket {{ticketRef}}",
    guest: "Invité",
    noEmail: "Aucun e-mail fourni",
    noPriority: "Sans priorité",
    account: "Compte",
    requester: "Client",
    triage: "Tri",
    mailDelivered: "Envoyé au client par e-mail",
    mailFailed: "Échec de l'e-mail au client",
    sentByMail: "Envoyé par e-mail depuis {{mailbox}}",
    receivedByMail: "Reçu par e-mail sur {{mailbox}}",
    composer: {
      reply: {
        placeholder: "Répondre au client…",
        send: "Envoyer la réponse",
        hint: "Part à {{email}} et sur le ticket.",
        noEmail:
          "Aucun e-mail enregistré : le client ne la verra que sur le ticket.",
      },
      note: {
        placeholder: "Note pour l'équipe support…",
        send: "Enregistrer la note",
      },
      userEmail: {
        placeholder: "Collez l'e-mail du client…",
        send: "Classer l'e-mail du client",
      },
    },
  },

  email: {
    reply: {
      subject: "{{tag}} Re: {{title}}",
      title: "Le support a répondu à votre ticket {{ticketRef}}",
      previewText: "Nouvelle réponse : {{title}}",
      greeting: "Bonjour {{name}},",
      intro: "le support a répondu à votre ticket {{ticketRef}} ({{title}}) :",
      cta: "Voir mon ticket",
      answerHint:
        "Répondez sur la page du ticket, ou répondez simplement à cet e-mail en gardant le numéro de ticket dans l'objet.",
    },
    userMessage: {
      subject: "{{tag}} Nouveau message de {{name}} : {{title}}",
      title: "Nouveau message sur le ticket {{ticketRef}}",
      previewText: "{{name}} a écrit sur son ticket",
      intro:
        "{{name}} a ajouté un message au ticket {{ticketRef}} ({{title}}) :",
      cta: "Ouvrir le ticket",
    },
  },

  emailTemplates: {
    category: "Tickets de support",
    reply: {
      name: "Réponse à un ticket de support",
      description:
        "La réponse du support à un client, avec le lien du ticket et son numéro dans l'objet.",
    },
    userMessage: {
      name: "Ticket de support : nouveau message client",
      description:
        "Prévient le support qu'un client a ajouté un message à son ticket.",
    },
  },

  errors: {
    assigneeNotSupport:
      "Seul un admin du support peut être responsable d'un ticket.",
    ticketNotFound: "Aucun ticket {{ticketId}} pour ce compte.",
    database: "Impossible de lire ou d'enregistrer le ticket : {{error}}",
    messageNotSaved: "Le message n'a pas été enregistré. Réessayez.",
    nothingToUpdate:
      "Indiquez un statut, une priorité ou une catégorie à modifier.",
    validation: {
      title: "Vérifiez votre saisie",
      description: "Certains champs sont manquants ou invalides.",
    },
    network: {
      title: "Problème de connexion",
      description: "La requête n'a pas atteint le serveur. Réessayez.",
    },
    unauthorized: {
      title: "Connexion requise",
      description: "Connectez-vous pour voir vos tickets de support.",
    },
    forbidden: {
      title: "Accès refusé",
      description: "Votre compte ne peut pas ouvrir ceci.",
    },
    notFound: {
      title: "Ticket introuvable",
      description: "Ce ticket n'existe pas ou appartient à quelqu'un d'autre.",
    },
    serverError: {
      title: "Erreur serveur",
      description:
        "Un problème est survenu chez nous. Réessayez dans une minute.",
    },
    unknown: {
      title: "Erreur inattendue",
      description: "Quelque chose s'est mal passé. Réessayez.",
    },
    unsavedChanges: {
      title: "Modifications non enregistrées",
      description: "Envoyez ou supprimez d'abord votre message.",
    },
    conflict: {
      title: "Ticket modifié",
      description:
        "Quelqu'un a mis à jour ce ticket. Rechargez la page et réessayez.",
    },
  },
};
