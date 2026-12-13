import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  breadcrumb: "Sécurité",
  meta: {
    title: "Sécurité et architecture des données | {{appName}}",
    category: "Sécurité",
    description:
      "Où {{appName}} héberge vos données en Allemagne, chiffrement en transit, hachage, état actuel du chiffrement au repos et auto-hébergement.",
    imageAlt: "Sécurité et architecture de {{appName}}",
    keywords:
      "{{appName}} sécurité, chiffrement au repos, hébergement Allemagne, sécurité RGPD, architecture confidentialité IA",
  },
  printAriaLabel: "Imprimer l'aperçu sécurité",
  onThisPage: "Sur cette page",
  printButton: "Imprimer",
  title: "Sécurité et architecture des données",
  lastUpdated: "Vérifié sur l'architecture de production : 13 décembre 2026",
  introduction:
    "Cette page décrit comment {{appName}} stocke, isole et transmet les données sur le service hébergé, y compris ce qui est chiffré aujourd'hui et ce qui ne l'est pas.",
  summary: {
    title: "Résumé en langage clair",
    body: "{{appName}} fonctionne sur des serveurs virtuels en Allemagne avec TLS en transit, WireGuard entre nœuds, hachage de mots de passe Argon2id et clés API hachées en SHA-256. Nous ne détenons aucune certification ISO 27001 ou SOC 2 propre, et les discussions synchronisées ainsi que les fichiers en base et stockage objet ne sont pas actuellement chiffrés au niveau applicatif ou du système de fichiers invité.",
  },
  sections: {
    location: {
      title: "Où vivent vos données",
      intro: "Emplacements de stockage pour le service hébergé :",
      items: {
        servers:
          "Les données principales (comptes, discussions privées synchronisées, mémoires, fichiers importés et générés, facturation) résident sur des serveurs virtuels loués chez Hostinger dans des centres de données en Allemagne. Nous exploitons directement PostgreSQL, le stockage objet MinIO et Redis sans autre prestataire cloud.",
        backups:
          "Des sauvegardes quotidiennes de la base et du stockage objet sont récupérées par SSH sur du matériel contrôlé par l'opérateur en Allemagne (7 copies quotidiennes et 4 hebdomadaires). Les données supprimées disparaissent des sauvegardes sous 35 jours.",
        email:
          "Les e-mails transactionnels et de support passent par notre propre serveur mail en Suisse (décision d'adéquation de la Commission européenne).",
        incognito:
          "L'historique texte en mode incognito reste dans le stockage local de votre navigateur et n'est pas enregistré en base. Les médias générés sans compte sont conservés pour téléchargement puis supprimés automatiquement après 4 mois.",
        api: "L'API /v1 est sans état : seul l'enregistrement de facturation (modèle et crédits débités) est conservé, pas vos prompts ni les réponses.",
      },
    },
    transit: {
      title: "Chiffrement en transit",
      intro: "Protection du trafic entre clients et infrastructure :",
      items: {
        tls: "Toutes les connexions web, API et WebSocket utilisent HTTPS (TLS).",
        nodes:
          "La réplication PostgreSQL et la synchronisation MinIO entre nos nœuds haute disponibilité en Allemagne passent par des tunnels WireGuard chiffrés.",
        admin:
          "Les déploiements, l'administration et la récupération des sauvegardes utilisent SSH avec des clés Ed25519.",
      },
    },
    atRest: {
      title: "Stockage et chiffrement au repos",
      intro: "État exact des identifiants, tables et fichiers stockés :",
      items: {
        passwords:
          "Les mots de passe ne sont jamais stockés en clair. Ils sont hachés avec Argon2id.",
        apiKeys:
          "Les clés API sont affichées une seule fois à la création et stockées uniquement sous forme de hash SHA-256.",
        payments:
          "Les numéros complets de carte bancaire ne sont jamais stockés sur nos serveurs. Les paiements par carte passent par Whop (anciens abonnements par Stripe).",
        databaseAndFiles:
          "Les discussions synchronisées, mémoires, comptes dans PostgreSQL, fichiers dans MinIO et sauvegardes ne sont pas actuellement chiffrés au niveau applicatif, par colonne ou au niveau du disque de l'OS invité. La protection au repos repose sur l'isolation réseau, des buckets privés, un pare-feu hôte, un accès SSH par clé uniquement et la sécurité physique du centre de données.",
        selfHost:
          "Si votre usage exige des volumes chiffrés, un stockage objet KMS ou une résidence dédiée sur votre propre infrastructure, vous pouvez auto-héberger le code open source sur vos volumes chiffrés.",
      },
      selfHostLink: "Lire le guide d'auto-hébergement",
    },
    isolation: {
      title: "Isolation réseau et contrôle d'accès",
      intro: "Mesures techniques protégeant l'infrastructure hébergée :",
      items: {
        firewall:
          "Un pare-feu hôte n'expose publiquement que les ports web, DNS et SSH. PostgreSQL, MinIO et Redis restent internes et inaccessibles depuis l'internet public.",
        storage:
          "Le bucket média MinIO désactive tout accès anonyme. Chaque téléchargement passe par l'application après vérification des droits du compte ou de la session.",
        ssh: "L'administration serveur utilise des clés SSH avec blocage automatique après échecs répétés.",
        application:
          "Chaque enregistrement est lié à son compte, les dossiers privés ne sont visibles que par leur propriétaire et les routes d'administration appliquent un contrôle par rôle.",
      },
    },
    upstream: {
      title: "Fournisseurs de modèles et accès aux prompts",
      body: "{{appName}} n'entraîne aucun modèle d'IA sur vos contenus et ne vend pas vos conversations. Lorsque vous envoyez un message, générez un média ou appelez l'API, la requête est transmise au fournisseur du modèle choisi (jamais votre e-mail ni votre ID de compte).",
      routing:
        "Le stockage, la rétention, l'entraînement et les garanties de transfert international varient selon chaque fournisseur. Consultez les conditions publiées dans notre Politique de confidentialité avant d'envoyer des données sensibles.",
      providersLink:
        "Consulter chaque fournisseur IA et recherche dans la Politique de confidentialité",
    },
    certifications: {
      title: "Certifications et conformité entreprise",
      own: "{{appName}} ne détient pas actuellement de certification ISO 27001, SOC 2 ou certification indépendante équivalente en propre.",
      vendors:
        "Notre hébergeur indique que Hostinger Operations, UAB est certifié ISO/IEC 27001:2022, et notre sous-traitant vocal Eden AI SAS indique une certification ISO/IEC 27001.",
      dpa: "Les clients professionnels traitant des données personnelles peuvent signer notre accord de traitement des données (art. 28 RGPD), qui documente nos mesures techniques et droits d'audit.",
      dpaLink: "Lire l'accord de traitement des données (art. 28 RGPD)",
    },
    verification: {
      title: "Suppression, export et vérification",
      items: {
        exportDelete:
          "Exportez les données de votre compte en JSON (avec liens de téléchargement pour vos fichiers) ou supprimez votre compte directement dans les Paramètres.",
        retention:
          "La suppression du compte efface immédiatement profil, discussions et mémoires, purge les fichiers sous 1 heure et les sauvegardes sous 35 jours. Les justificatifs comptables requis par la loi fiscale sont conservés 8 ans sous forme pseudonymisée.",
        openSource:
          "La plateforme est open source (MIT, avec le cœur du framework next-vibe sous GPL-3.0). L'authentification, le stockage et le routage sont auditables sur GitHub.",
        status:
          "La disponibilité en direct et l'historique d'incidents sur 90 jours sont publiés sur la page de statut publique.",
      },
      githubLink: "Inspecter le code source sur GitHub",
      statusLink: "Voir la page de statut publique",
      supportLink: "Contacter le support",
      reportPrefix:
        "Pour signaler une faille de sécurité ou demander un DPA signé, écrivez à",
    },
  },
};
