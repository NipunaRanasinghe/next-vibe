import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    video: "Vidéo",
    concat: "Assemblage",
    ai: "IA",
  },
  post: {
    title: "Assembler des clips vidéo",
    titleShort: "Assembler des vidéos",
    dynamicTitle: "Assembler {{count}} clips",
    description:
      "Traite 1 à 20 clips vidéo en un seul fichier MP4, dans l'ordre donné. Idéal pour faire une seule vidéo à partir de plusieurs scènes générées. Passe videoUrls : les valeurs videoUrl exactes de clips créés ici ou importés par cet utilisateur (les fichiers d'autres personnes et les liens externes sont refusés). Les clips avec les mêmes codecs et la même taille sont assemblés sans perte de qualité ; les clips différents sont réencodés en H.264 + AAC à la taille du premier clip, avec des bandes noires au lieu d'une image étirée. 30 minutes maximum au total. Gratuit. Renvoie videoUrl, durationSeconds, clipCount et reencoded.",
    videoUrls: {
      label: "Clips dans l'ordre de lecture",
      description:
        "Un lien vidéo par ligne, le premier clip en haut. Uniquement tes clips : des fichiers créés ou importés dans tes chats ou le studio.",
      placeholder: "/api/en-GLOBAL/vibe/agent/chat/threads/files/...mp4",
    },
    reencode: {
      label: "Réencoder la vidéo",
      description:
        "Recrée les horodatages et produit un MP4 en H.264. Un clip seul est toujours réencodé.",
    },
    crf: {
      label: "Qualité vidéo (CRF)",
      description:
        "Facultatif. 0 correspond à un encodage sans perte, 51 à la qualité minimale. La valeur par défaut est 23. Tout réglage entraîne un réencodage.",
    },
    backButton: {
      label: "Retour",
    },
    submitButton: {
      label: "Assembler les clips",
      loadingText: "Assemblage...",
    },
    response: {
      videoUrl: "Fichier final",
      durationSeconds: "Durée en secondes",
      clipCount: "Clips assemblés",
      reencoded: "Réencodé",
    },
    errors: {
      validation_failed: {
        title: "Vérifie tes clips",
        description: "Donne entre 1 et 20 liens de clips.",
      },
      network_error: {
        title: "Erreur réseau",
        description: "Impossible de joindre le serveur.",
      },
      unauthorized: {
        title: "Connexion requise",
        description: "Connecte-toi pour assembler des clips vidéo.",
      },
      forbidden: {
        title: "Non autorisé",
        description: "Tu n'as pas l'autorisation d'utiliser cet outil.",
      },
      not_found: {
        title: "Clip introuvable",
        description: "Un des clips n'existe pas ou ne t'appartient pas.",
      },
      server_error: {
        title: "Erreur serveur",
        description: "Un problème est survenu pendant l'assemblage.",
      },
      unknown_error: {
        title: "Erreur inconnue",
        description: "Les clips n'ont pas pu être assemblés.",
      },
      unsaved_changes: {
        title: "Modifications non enregistrées",
        description: "Enregistre d'abord tes modifications.",
      },
      conflict: {
        title: "Conflit",
        description: "Une autre requête a modifié ceci au même moment.",
      },
      clipUnavailable:
        "Impossible d'ouvrir le clip {{position}}. Utilise la videoUrl exacte d'un clip créé ou importé ici.",
      notVideo:
        "Le clip {{position}} n'est pas un fichier vidéo lisible par cet outil. Utilise des clips MP4.",
      tooLong:
        "La vidéo finale durerait {{minutes}} minutes. La limite est de {{limit}} minutes.",
      tooLarge:
        "Les clips dépassent {{limit}} Mo au total. Assemble moins de clips à la fois.",
      ffmpegMissing:
        "L'assemblage vidéo n'est pas encore configuré sur ce serveur (ffmpeg manque).",
      joinFailed:
        "Les clips n'ont pas pu être assemblés. Réessaie ou assemble moins de clips.",
      storeFailed: "La vidéo finale n'a pas pu être enregistrée. Réessaie.",
    },
    success: {
      title: "Vidéo assemblée",
      description: "Tes clips ne forment plus qu'une vidéo.",
    },
  },
  widget: {
    clips: "{{count}} clips",
    duration: "{{minutes}}:{{seconds}}",
    free: "Gratuit",
    download: "Télécharger",
    joining: "Assemblage de tes clips...",
    copied: "Assemblé sans réencodage",
    reencoded: "Réencodé en H.264 + AAC",
  },
};
