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
  },
  posts: {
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
      title: "Générateur de texte par IA sans censure",
      description:
        "Rédigez une tribune, un essai ou une note à partir de vos sources. Vérifiez les affirmations du brouillon avant publication.",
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
