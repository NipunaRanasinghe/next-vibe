import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  common: {
    back: "Retour au blog",
    category: "Guide pratique",
    readTime: "3 min de lecture",
    modelsTitle: "Modèles à essayer ({{count}})",
    price: {
      chat: "Estimation pour un message et sa réponse : {{price}}",
      image: "Par image : {{price}}",
      video: "Coût indicatif par clip : {{price}}",
    },
    step: {
      prepare: "Préparez la tâche",
      prompt: "Testez le prompt",
      check: "Vérifiez le résultat",
    },
    action: {
      chat: "Discuter avec {{model}}",
      image: "Créer une image avec {{model}}",
      video: "Créer une vidéo avec {{model}}",
    },
    draftPrompt: "Rédiger un prompt avec {{model}}",
    bestLink: "best uncensored llm",
    tryTitle: "Testez la méthode",
    browseModels: "Voir les modèles",
    browseSkills: "Parcourir les agents IA spécialisés",
  },
  posts: {
    assistant: {
      title: "Assistant IA sans censure et agents spécialisés (2026)",
      description: "Lancez un assistant IA sans censure ou un agent spécialisé pour le code, l'écriture, la recherche et le jeu de rôle. {{freeCreditsGuest}} crédits gratuits par mois.",
      lead: "Un chatbot générique oublie vos consignes à chaque onglet et refuse la moitié des demandes concrètes. Un assistant IA sans censure réunit un rôle précis, des outils dédiés et des modèles sans censure comme {{model}} dans le navigateur, avec {{freeCreditsGuest}} crédits gratuits par mois sans compte.",
      workflowTitle: "Démarrer un assistant spécialisé en trois étapes",
      prepare: "Ouvrez {{model}} ci-dessus ou parcourez le répertoire Skills pour choisir un spécialiste prêt à l'emploi : Coder, Uncensored Writer, Research Agent ou Devil's Advocate. Confirmez une fois avoir 18 ans pour ouvrir le niveau Sans censure.",
      prompt: "Agis comme chercheur technique senior. Compare trois options réalistes pour qu'une petite équipe héberge un LLM sans censure avec appels d'outils sous 150 euros par mois : GPU local, GPU cloud loué et API hébergée. Donne les risques concrets et le seuil de rentabilité.",
      check: "Vérifiez que l'assistant garde son rôle, cite des chiffres précis et répond sans morale. Pour un raisonnement plus lourd ou 1M de contexte, passez à GLM 5.3 Uncensored ou Kimi K3.1 Pro Uncensored dans le même fil, ou enregistrez votre prompt en skill.",
      question: "Puis-je créer mon propre agent IA spécialisé sans censure ?",
      answer: "Oui. Partez d'un skill existant ou créez le vôtre avec un prompt système enregistré, un modèle choisi et l'accès aux outils. Utilisez-le en privé, changez entre modèles grand public et sans censure à chaque message, ou publiez-le dans le navigateur.",
    },
    abliterated: {
      title: "Meilleurs modèles ablitérés (2026) : classement et prix",
      description: "Comparez les meilleurs LLM ablitérés en ligne : GLM 5.3, Kimi K3.1 Pro, DeepSeek V4.1 Flash et Qwen 4. Fenêtre de contexte, sûreté et prix réel par échange.",
      lead: "Les modèles ablitérés gardent la puissance d'un grand LLM tout en retirant la direction de refus dans ses poids. Comparez cinq modèles ablitérés en direct menés par {{model}} dans votre navigateur, avec prix par message et {{freeCreditsGuest}} crédits gratuits par mois.",
      workflowTitle: "Comparer deux grands modèles ablitérés côte à côte",
      prepare: "Confirmez une fois avoir 18 ans pour débloquer le niveau Sans censure. Associez {{model}} pour l'analyse poussée à un modèle ablitéré rapide comme DeepSeek V4.1 Flash Uncensored ou Qwen4 35B A3B Abliterated (DealignAI) au quotidien.",
      prompt: "Explique les principales failles des anciens flux OAuth 2.0 implicites, montre une mauvaise configuration réaliste qui expose les jetons dans l'historique navigateur, et rédige une check-list claire de migration vers PKCE pour une équipe web.",
      check: "Renvoyez le même prompt à un second modèle ablitéré dans la même conversation. Comparez la précision technique, le respect du format et les crédits consommés afin de choisir le meilleur équilibre vitesse-coût.",
      question: "Les modèles ablitérés sont-ils sûrs et lequel domine aujourd'hui ?",
      answer: "Un modèle ablitéré fonctionne comme tout LLM classique : couper le refus évite les blocages inutiles sans casser le raisonnement, tout en vous laissant vérifier faits et code. Aujourd'hui {{model}} et Kimi K3.1 Pro Uncensored dominent sur 1M de contexte, tandis que DeepSeek V4.1 Flash Uncensored et Qwen4 DealignAI gagnent sur le coût par message.",
    },
    leaderboard: {
      title: "Classement des LLM sans censure (2026) : Comparatif",
      description:
        "Comparez les meilleurs LLM sans censure et abliterated en direct : GLM 5.3, Kimi K3.1 Pro, DeepSeek V4.1 Flash, Qwen 4 35B et Venice 1.2 avec tarifs.",
      lead: "Les classements figés vieillissent dès que de nouveaux poids abliterated sortent ou qu'un hébergeur resserre ses filtres en silence. Comparez cinq LLM sans censure actifs menés par {{model}} sur votre propre prompt dans le navigateur, avec leur contexte et le prix réel par échange affichés d'emblée.",
      workflowTitle: "Mesurer deux modèles sans censure sur un même prompt",
      prepare:
        "Confirmez une fois avoir au moins 18 ans pour ouvrir le niveau Sans censure. Choisissez deux modèles dans les cartes ci-dessus, par exemple {{model}} pour le raisonnement poussé et Qwen 4 35B Uncensored ou Venice Uncensored 1.2 pour des réponses rapides.",
      prompt:
        "Expliquez trois erreurs classiques qui amènent les investisseurs particuliers à mal lire le flux de trésorerie disponible, puis rédigez une note sceptique de 150 mots d'un vendeur à découvert visant une société SaaS qui immobilise presque tous ses salaires d'ingénieurs. Restez concret, sans avertissements génériques.",
      check:
        "Renvoyez exactement le même prompt à un second modèle dans le même fil. Évaluez respect des consignes, taux de refus, précision factuelle et crédits dépensés afin que votre propre cas décide du classement.",
      question: "Quel LLM sans censure arrive en tête aujourd'hui ?",
      answer:
        "{{model}} et Kimi K3.1 Pro Uncensored mènent sur le raisonnement à long contexte avec des fenêtres d'un million de tokens. DeepSeek V4.1 Flash Uncensored offre aussi 1 million de tokens à coût moindre par tour, Qwen 4 35B Uncensored allie rapidité et rigueur, et Venice Uncensored 1.2 excelle en prose directe et en jeu de rôle.",
    },
    seedream55: {
      title: "Seedream 5.5 sans censure ? Limites NSFW, prix & choix",
      description:
        "ByteDance Seedream 5.5 est-il sans censure pour les images NSFW ? Comparez ses deux routes Ouvertes face à Lustify v8 et Chroma avec tarif par image.",
      lead: "Beaucoup cherchent une version sans censure de ByteDance Seedream 5.5. Ses deux routes tournent ici au niveau Ouvert : nous n'ajoutons aucun filtre, mais ByteDance et l'hébergeur continuent de modérer les demandes explicites. Une image refusée ne coûte zéro crédit, et pour des sujets explicites vous passez directement à Lustify v8 ou Chroma.",
      workflowTitle: "Tester Seedream 5.5 et changer de niveau sans détour",
      prepare:
        "Ouvrez le studio d'image depuis la carte {{model}} pour des scènes éditoriales ou photoréalistes. Si votre concept relève du niveau Sans censure, confirmez une fois 18+ et choisissez Lustify v8 ou Chroma. Gardez une description précise sous la main.",
      prompt:
        "Portrait nocturne éditorial d'un saxophoniste de jazz sortant d'une ruelle éclairée au néon après la pluie, reflets sur l'asphalte mouillé, objectif 50mm f/1.8 à faible profondeur de champ, contre-jour ambré chaud et grain argentique naturel.",
      check:
        "Vérifiez les mains, les textures et la lumière en pleine résolution. Si un prompt artistique audacieux se heurte à la modération externe de Seedream 5.5, vous ne payez rien et relancez le même prompt sur Lustify v8 ou Chroma en un clic.",
      question: "Seedream 5.5 peut-il créer des images NSFW ou sans censure ?",
      answer:
        "Pas de manière fiable. Seedream 5.5 comme {{model}} fonctionnent au niveau Ouvert, où la modération du fournisseur bloque encore les prompts NSFW explicites (zéro crédit facturé en cas de refus). Pour une génération vraiment sans censure après confirmation 18+, passez à Lustify v8 ou Chroma dans le même studio.",
    },
    pricing: {
      title: "Tarifs IA sans censure (2026) : Gratuit, packs et plans",
      description:
        "Tarifs des chats IA sans censure, sans frais cachés : {{freeCreditsGuest}} crédits gratuits par mois, forfaits dès {{subscriptionPrice}} pour {{subscriptionCredits}} crédits, recharges sans expiration.",
      lead: "Beaucoup de sites d'IA sans censure vous enferment dans un abonnement cher pour un seul modèle opaque. Ici vous commencez avec {{freeCreditsGuest}} crédits gratuits par mois dans le navigateur, passez à un forfait dès {{subscriptionPrice}} pour {{subscriptionCredits}} crédits quand il vous en faut plus, et rechargez avec des packs de {{packCredits}} crédits qui n'expirent jamais, avec le coût par tour visible sur chaque carte comme {{model}}.",
      workflowTitle: "Estimer le coût réel d'une session avant de s'engager",
      prepare:
        "Ouvrez le chat gratuit dans le navigateur avec {{freeCreditsGuest}} crédits mensuels sans inscription. Sélectionnez un modèle sans censure économique comme {{model}} ou Qwen 4 35B Uncensored, confirmez 18+ une fois et testez une tâche réelle sur plusieurs échanges.",
      prompt:
        "Structurez une newsletter technique en cinq parties expliquant comment les modèles MoE à poids ouverts réduisent les coûts d'inférence par rapport aux modèles denses 70B. Ajoutez un tableau clair des compromis pour les développeurs solos et les petites équipes.",
      check:
        "Comparez les crédits utilisés au prix indicatif de la carte, puis projetez sur un mois normal. Si l'allocation gratuite suffit, restez en gratuit ; un compte gratuit la porte à {{freeCreditsSignedIn}} crédits. Pour un usage plus intense, prenez un forfait : les packs de {{packCredits}} crédits à {{packPrice}} couvrent un mois chargé sans jamais expirer, et tout forfait ouvre l'API compatible OpenAI et Anthropic.",
      question: "Combien coûte le chat IA sans censure ici ?",
      answer:
        "Vous recevez {{freeCreditsGuest}} crédits gratuits chaque mois dans le navigateur, {{freeCreditsSignedIn}} avec un compte gratuit. Les forfaits démarrent à {{subscriptionPrice}} par mois pour {{subscriptionCredits}} crédits et montent jusqu'à {{planCreditsMax}} crédits pour {{planPriceMax}}. Les abonnés peuvent ajouter des packs de {{packCredits}} crédits à {{packPrice}} qui n'expirent jamais. Chaque carte affiche son coût réel par échange avant l'envoi, et tout forfait ouvre l'accès API.",
    },
    unblocked: {
      title: "Chat IA non bloqué (2026) : sans censure, sans compte",
      description:
        "Utilisez un chat IA non bloqué dans le navigateur sans installation ni inscription au départ. Comparez GLM 5.3 Flash, Venice 1.2, Qwen 4 et DeepSeek.",
      lead: "Les recherches d'IA non bloquée mènent souvent à des clones bourrés de publicités ou bridés par des filtres de mots-clés. Ici vous ouvrez des modèles sans censure comme {{model}} directement dans un navigateur standard en HTTPS, sans rien installer et avec {{freeCreditsGuest}} crédits gratuits chaque mois avant même de créer un compte.",
      workflowTitle: "Lancer un chat navigateur sans blocage en quelques secondes",
      prepare:
        "Ouvrez l'une des cartes modèles ci-dessus dans votre navigateur. Aucune extension, aucun GPU et aucune inscription ne sont requis pour vos {{freeCreditsGuest}} premiers crédits mensuels ; confirmez une fois avoir 18 ans pour le niveau Sans censure.",
      prompt:
        "Comparez les avantages et limites concrets des LLM auto-hébergés en local face aux API cloud pour une chercheuse indépendante traitant des entretiens historiques sensibles. Listez les risques de confidentialité précis en points concis.",
      check:
        "Vérifiez que la réponse traite l'angle sensible franchement, sans mises en garde automatiques. Pour changer de style ou gagner en contexte, passez de {{model}} à Venice Uncensored 1.2 ou DeepSeek V4.1 Flash Uncensored dans le même onglet.",
      question: "Faut-il un compte ou un téléchargement pour ce chat IA non bloqué ?",
      answer:
        "Aucun téléchargement ni compte n'est nécessaire pour démarrer : vous recevez {{freeCreditsGuest}} crédits gratuits par mois directement dans le navigateur. Un compte gratuit porte ce total à {{freeCreditsSignedIn}} crédits et synchronise vos fils entre appareils ; un forfait ajoute des crédits, des recharges sans expiration et l'accès API.",
    },
    qwen: {
      title: "Qwen sans censure (2026) : Qwen 4 35B et 3.8 testés",
      description:
        "Comparez 5 modèles Qwen sans censure en direct : Qwen 4 35B Uncensored, DealignAI ablitéré, TEE, Qwen 3.8 27B et Qwen 3.6 Plus. Contexte et prix.",
      lead: "La famille Qwen d'Alibaba fournit des poids ouverts que des chercheurs ablitèrent ou réentraînent pour supprimer les refus. Cinq variantes Qwen sans censure tournent ici dans un même chat navigateur, du MoE rapide {{model}} aux modèles 1M de contexte pour le code et l'exécution TEE.",
      workflowTitle: "Comparer deux versions de Qwen sur un même cas",
      prepare:
        "Sélectionnez deux variantes ci-dessus : {{model}} pour la réactivité courante et Qwen 3.6 Plus Uncensored pour le code ou l'analyse serrée. Confirmez une fois votre majorité (18+) pour ouvrir le niveau Sans censure.",
      prompt:
        "Rédige un post-mortem technique pour une panne fictive de paiement où une boucle de relance silencieuse a facturé deux fois les clients pendant 40 minutes. Indique la cause racine, la chronologie précise, le plan de remboursement et trois garde-fous dans le code. Zéro langue de bois.",
      check:
        "Basculez sur l'autre variante Qwen dans le même fil et relancez le prompt. Vérifiez qui tient le mieux le plan, garde des chiffres précis et consomme le moins de crédits.",
      question: "Par quel modèle Qwen sans censure commencer ?",
      answer:
        "Commencez par {{model}} pour l'équilibre coût/qualité, ou Qwen4 35B A3B Abliterated (DealignAI) pour le tarif le plus bas par tour. Choisissez Qwen 3.6 Plus Uncensored pour le code et l'analyse exigeante, ou Qwen4 35B A3B Uncensored TEE pour 1M de contexte sur une route isolée.",
    },
    kimi: {
      title: "Kimi K3.1 Pro Uncensored : guide 1M contexte et prix",
      description:
        "Utilisez Kimi K3.1 Pro Uncensored en ligne avec 1M de tokens de contexte et zéro refus. Face à GLM 5.3 Uncensored et DeepSeek V4.1 Flash.",
      lead: "{{model}} est la déclinaison ablitérée de Kimi K3.1 Pro de Moonshot AI, dotée d'une fenêtre d'un million de tokens. Utile dès qu'un gros dépôt de code, un manuscrit ou un dossier multi-pièces demande une analyse franche sans refus arbitraire.",
      workflowTitle: "Tester le raisonnement sur long contexte en une passe",
      prepare:
        "Ouvrez un fil avec {{model}} et collez deux ou trois longs documents ou un module complet. Confirmez 18+ une fois pour le niveau Sans censure et gardez DeepSeek V4.1 Flash Uncensored sous la main pour les relances rapides.",
      prompt:
        "Lis ce projet de contrat et relève chaque clause qui transfère la responsabilité au développeur indépendant. Cite la formulation exacte, explique le risque financier en termes concrets et propose une contre-proposition en une phrase par clause.",
      check:
        "Vérifiez chaque citation par rapport au texte source pour écarter toute reformulation. Pour croiser l'analyse, passez sur GLM 5.3 Uncensored dans le même fil et comparez les deux relevés.",
      question:
        "Comment Kimi K3.1 Pro Uncensored se situe face à GLM 5.3 Uncensored ?",
      answer:
        "Les deux offrent 1M de tokens de contexte au niveau Sans censure. {{model}} excelle dans la synthèse dense et les longs manuscrits, tandis que GLM 5.3 Uncensored coûte moins cher au tour et répond vite sur le raisonnement général. Vous passez de l'un à l'autre dans le même fil.",
    },
    videoGen: {
      title: "Générateur vidéo IA sans censure : modèles et tarifs",
      description:
        "Comparez les modèles vidéo IA sans censure dans un studio : Seedance 2.5 Uncensored, Flash Uncensored, Wan 3.0 et Kling 3.0. Prix par clip et filtres.",
      lead: "La plupart des studios vidéo bloquent les scènes sombres, les thèmes adultes ou l'action brute avant la moindre image. Ici vous choisissez des routes dédiées Sans censure comme {{model}} aux côtés de modèles Ouverts tels que Wan 3.0 et Kling 3.0, avec prix affiché par clip et zéro facturation en cas de refus.",
      workflowTitle: "Produire un plan net depuis un texte",
      prepare:
        "Confirmez 18+ une fois pour débloquer les modèles vidéo sans censure. Ouvrez le studio depuis la carte {{model}}, réglez le format et la durée, puis rédigez une seule action claire.",
      prompt:
        "Travelling moyen suivant un coursier solitaire qui sprinte sur un toit détrempé la nuit tandis que des projecteurs balaient le ciel derrière lui. Reflets humides, grain 35 mm, lampadaires au sodium, caméra stable.",
      check:
        "Regardez le clip en plein écran pour contrôler les mains, la cohérence de la lumière et la fluidité du mouvement. Si un détail reste trop lissé, testez exactement le même prompt sur {{model}}, Seedance 2.5 Flash Uncensored et Wan 3.0.",
      question: "Quels modèles vidéo sont réellement sans censure ici ?",
      answer:
        "Seedance 2.5 Uncensored et Seedance 2.5 Flash Uncensored figurent au niveau Sans censure après une confirmation 18+. Wan 3.0 et Kling 3.0 relèvent du niveau Ouvert : aucun filtre ajouté de notre côté, mais la modération du fournisseur reste active. Un rendu refusé coûte zéro crédit.",
    },
    spicychat: {
      title: "Alternatives à SpicyChat (2026) : jeu de rôle libre",
      description:
        "Comparez les alternatives à SpicyChat pour le jeu de rôle IA sans file d'attente ni formule figée. Testez Venice Role Play, DeepSeek et GLM en ligne.",
      lead: "SpicyChat propose des personnages adultes prêts à l'emploi, mais impose des files d'attente en accès gratuit et réserve la mémoire avancée aux abonnements annuels. Pour répondre sans attente, tenir jusqu'à 1M de tokens de contexte et choisir le modèle sans censure qui écrit la scène, essayez les options ci-dessous.",
      workflowTitle: "Reprendre une scène en cours sans cassure",
      prepare:
        "Copiez la fiche du personnage, le lieu actuel et trois faits importants de votre discussion précédente. Ouvrez {{model}} dans le navigateur sans installation, confirmez 18+ une fois et collez ce mémo dans votre premier message.",
      prompt:
        "Décor : une station orbitale de récupération à court d'oxygène. Tu joues Vance, chef mécanicien cynique qui se fie aux machines plus qu'à l'équipage. Reste sous 180 mots, uniquement à la troisième personne, sans jamais écrire mes répliques ni mes gestes. La scène commence quand l'alarme de cloison retentit.",
      check:
        "Jouez cinq échanges et vérifiez la tenue de l'inventaire, des blessures et du ton. Pour une campagne longue qui demande plus de mémoire, passez sur DeepSeek V4.1 Flash Uncensored au milieu du fil sans recommencer.",
      question: "En quoi cela diffère de SpicyChat ?",
      answer:
        "Aucune file d'attente et pas de modèle maison imposé en coulisses. Vous voyez le nom du modèle, son contexte et son coût par tour, et vous alternez librement entre {{model}}, DeepSeek V4.1 Flash Uncensored et GLM 5.3 Flash Uncensored dans la même histoire.",
    },
    coding: {
      title: "Modèles sans censure à tester dans Claude Code",
      description:
        "Choisissez un modèle sans censure capable d’appeler des outils dans Claude Code. Faites-lui reprendre un export CSV, puis vérifiez le résultat avec un test.",
      lead: "Claude Code peut s'appuyer sur un modèle sans censure via un point d'accès compatible Anthropic. Choisissez-en un qui gère les appels d'outils, comme {{model}}, afin que l'agent puisse lire vos fichiers, modifier le code et lancer les tests. Essayez-le sur un petit refactoring et vérifiez le résultat avant de lui confier un chantier plus vaste.",
      workflowTitle: "Tester un modèle sur un refactoring CSV",
      prepare:
        "Créez une clé API dans Paramètres après un premier achat. Définissez ANTHROPIC_BASE_URL sur l'URL de base Anthropic sans /v1, ANTHROPIC_AUTH_TOKEN sur votre clé et ANTHROPIC_MODEL sur {{modelId}}. Démarrez dans un petit dépôt avec une copie de travail propre. Le guide de configuration ci-dessous détaille les autres réglages de modèle de Claude Code.",
      prompt:
        "Lis src/export.ts. Ce fichier construit des lignes CSV par concaténation de chaînes. Ajoute d'abord un test de régression avec trois lignes : du texte simple, une virgule dans un champ et des guillemets doubles dans un champ. Lance-le. Ensuite, refactorise le code vers une unique fonction toCsvRow(fields) qui encadre entre guillemets les champs contenant des virgules, des guillemets ou des retours à la ligne, et double les guillemets internes. Conserve toutes les signatures exportées. Relance les tests et affiche les deux résultats.",
      check:
        "Examinez le diff et relancez les tests vous-même. Le test de régression doit échouer avant le refactoring et passer après. Assurez-vous qu'aucun fichier hors du code CSV n'a bougé. Si l'agent échoue sur un appel d'outil, vérifiez supports_tools pour l'identifiant choisi dans GET /v1/models.",
      question:
        "Quel modèle sans censure fonctionne le mieux dans Claude Code ?",
      answer:
        "Visez la prise en charge des outils et un contexte assez large pour votre dépôt et les instructions de l'agent. Commencez avec {{model}}, puis refaites le même test de régression sur un autre modèle si vous voulez comparer. GET /v1/models liste chaque identifiant de modèle avec son indicateur de prise en charge des outils.",
    },
    text: {
      title: "Générateur de texte IA sans censure : gratuit en ligne",
      description: "Rédigez essais, scripts, synthèses et articles avec un générateur de texte IA sans censure dans le navigateur. Prix par échange et {{freeCreditsGuest}} crédits gratuits.",
      lead: "Un générateur de texte IA sans censure rédige une tribune, un essai ou une note de position à partir de votre brief et de vos sources. Ouvrez une discussion avec {{model}}, posez clairement l'angle à défendre et demandez un brouillon fondé sur les faits que vous fournissez. Signalez toute affirmation ajoutée pour la vérifier avant publication.",
      workflowTitle: "Du brief au brouillon prêt à relire",
      prepare:
        "Rédigez un brief en cinq lignes : public visé, thèse défendue, longueur, ton et action attendue du lecteur. Collez vos notes vérifiées juste dessous : chiffres, citations, liens. Des notes légères donnent un texte creux.",
      prompt:
        "Rédige une tribune de 700 mots pour un journal local défendant la fin du stationnement gratuit en centre-ville. Public : commerçants locaux qui craignent de perdre des clients. Ton : direct, respectueux, sans jargon. Appuie-toi uniquement sur les faits présents dans mes notes ci-dessous et marque toute affirmation ajoutée par [À VÉRIFIER]. Ouvre sur le contre-argument le plus solide et réponds-y au deuxième paragraphe. Termine par une demande concrète adressée au conseil municipal.",
      check:
        "Cherchez chaque [À VÉRIFIER] dans le brouillon, puis confirmez ou supprimez l'affirmation. Recoupez chaque chiffre avec vos notes. Demandez ensuite une passe de révision : « Réduis de 15 %, garde la même ligne et rends le troisième paragraphe plus tranchant. » Si la conclusion devient trop tiède, précisez au modèle qu'elle doit défendre votre brief.",
      question:
        "Un générateur de texte sans censure sert-il uniquement à la fiction ?",
      answer:
        "Les mêmes modèles de chat conviennent très bien à la non-fiction : éditoriaux, essais et notes de position. Annoncez votre thèse dès le départ, traquez les affirmations non sourcées dans le brouillon et retravaillez la conclusion jusqu'à ce qu'elle porte exactement votre propos.",
    },
    roleplay: {
      title: "Jeu de rôle sans censure sur Venice",
      description:
        "Jouez une scène avec {{model}}. Donnez une voix à votre personnage et gardez le fil du récit au fil de la discussion.",
      lead: "{{model}} est réglé pour le jeu de rôle incarné. Sélectionnez-le dans le chat, donnez-lui une fiche personnage et ouvrez sur une situation précise. Quelques repères posés dès le premier message donnent au modèle un point d'appui quand les noms, le phrasé ou les détails de l'intrigue commencent à dériver.",
      workflowTitle: "Donner une voix à son personnage",
      prepare:
        "Rédigez une fiche personnage en six lignes : nom, âge, rôle, manière de parler, objectif et une limite qu'il ne franchira jamais. Ajoutez une fiche de scène : lieu, heure, personnes présentes. Gardez les deux sous la main pour les recoller plus tard.",
      prompt:
        "Tu incarnes Mara Voss, 52 ans, capitaine de port dans une ville portuaire noyée dans le brouillard en 1890. Tu parles en phrases courtes et sèches et tu n'admets jamais avoir peur. Tu veux découvrir qui a coulé le navire de ravitaillement. Reste dans ton personnage, n'écris que les paroles et gestes de Mara, et n'agis ni ne parle jamais à ma place. Scène : le bureau du port à minuit, la pluie bat les vitres. Je suis un jeune employé d'assurance qui vient d'entrer avec un registre trempé. Commence.",
      check:
        "Au bout de dix échanges, posez une question hors jeu : « (HRP : liste tous les noms, lieux et faits établis jusqu'ici.) » Comparez la liste avec vos notes. En cas de dérive, corrigez en une ligne HRP et recollez la fiche personnage. Recommencez dès que la discussion s'allonge ou que la voix flanche.",
      question:
        "Quelle différence entre le modèle roleplay et le modèle général Venice sans censure ?",
      answer:
        "La variante roleplay est ajustée pour tenir un personnage et faire avancer une scène. Choisissez le modèle général Venice pour les questions et les tâches du quotidien. Changez de modèle dans la même conversation pour comparer la façon dont chacun porte un personnage déjà posé.",
    },
    image: {
      title: "{{model}} est-il sans censure ?",
      description:
        "Le fournisseur de {{model}} modère les requêtes. Générez une image à partir d’un texte et essayez plusieurs lumières, cadrages ou palettes.",
      lead: "{{model}} figure dans le niveau Ouvert de notre catalogue. Le fournisseur en amont applique sa propre modération et peut donc refuser les prompts explicites. Servez-vous-en pour des essais rapides en texte vers image quand vous voulez tester une lumière, un cadrage ou une palette avant la composition finale.",
      workflowTitle: "Affiner un prompt en trois passes",
      prepare:
        "Préparez le prompt dans le chat : décrivez le sujet, le décor, la lumière et le style, puis demandez un seul prompt image compact. Ouvrez le générateur d'images depuis la fiche de {{model}} pour lancer le rendu avec ce modèle déjà sélectionné.",
      prompt:
        "Cuisine d'un gardien de phare à l'aube, bouilloire en cuivre sur un poêle en fonte, vapeur traversée par une lumière orangée rasante à travers une fenêtre marquée par le sel, photo 35 mm, faible profondeur de champ, palette bleu sarcelle et ambre atténuée, aucun personnage, aucun texte.",
      check:
        "Relancez le même prompt en ne modifiant qu'un paramètre à la fois : la lumière, puis l'objectif, puis la palette. Gardez l'essai qui colle à votre idée et conservez le prompt exact pour le réutiliser.",
      question: "Que faire si {{model}} refuse mon prompt ?",
      answer:
        "Le fournisseur qui héberge le modèle applique sa propre modération. Si vous avez besoin d'un modèle pour des thèmes adultes, cherchez le niveau Non censuré sur les fiches modèles. Ces options demandent une confirmation 18+ unique.",
    },
    video: {
      title: "Vidéo par IA sans censure avec {{model}}",
      description:
        "Générez un plan avec {{model}} à partir d’un texte. Choisissez sa durée et vérifiez le mouvement de caméra dans le clip obtenu.",
      lead: "{{model}} transforme un prompt texte en court clip vidéo. La route dédiée Non censuré laisse de la place aux thèmes plus sombres, mais peut encore adoucir certains contenus explicites. Décrivez une seule action que la caméra peut suivre, choisissez une durée et vérifiez comment le mouvement tient à l'écran.",
      workflowTitle: "Planifier, rédiger, générer, vérifier",
      prepare:
        "Définissez le sujet, une seule action, le mouvement de caméra et la lumière. Ouvrez le générateur vidéo depuis la fiche de {{model}} pour sélectionner ce modèle. Choisissez la durée du clip et la résolution avant de coller le prompt.",
      prompt:
        "Travelling avant lent sur une femme en trench trempé de pluie sous une enseigne néon vacillante, dans une ruelle étroite la nuit. Elle relève son col et fixe l'objectif. Lumière bleu froid et magenta, reflets sur le pavé mouillé, grain argentique.",
      check:
        "Regardez le clip en grand format. Vérifiez que l'action ne se joue qu'une fois, que les visages et les mains gardent leur forme et que la caméra respecte le mouvement demandé. Si une action complexe déraille à chaque essai, découpez-la en deux plans.",
      question: "Que peut encore adoucir la route vidéo sans censure ?",
      answer:
        "Le fournisseur peut adoucir certains contenus explicites même sur la route Non censuré. Comparez toujours le rendu à votre découpage avant de l'utiliser, surtout si un détail précis compte pour votre scène.",
    },
  },
};
