import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  meta: {
    title: "Venice Uncensored 1.2: chat online, ID API e prezzo",
    description: "Prova Venice Uncensored 1.2 online senza rifiuti: ID esatti per chat e API, costo live per messaggio, limiti e quando conviene scegliere Role Play.",
    category: "Guida ai modelli",
    imageAlt:
      "Venice Uncensored 1.2 e Venice Role Play Uncensored con i rispettivi ID",
    keywords:
      "Venice Uncensored 1.2, venice-uncensored-1-2, ID modello Venice Uncensored, API Venice Uncensored, Venice Role Play Uncensored, venice-uncensored-role-play, Dolphin Mistral 24B Venice Edition, modello Venice senza censura, chat IA senza censura, {{appName}}",
  },
  hero: {
    backToBlog: "Torna al blog",
    category: "Guida ai modelli",
    readTime: "6 min di lettura",
    title: "Venice Uncensored 1.2: l'ID giusto per ogni lavoro",
    subtitle:
      "Un modello senza censura, due ID, una variante Role Play. Cosa chiamare, quando cambiare e un test da ripetere. Da {{generalPrice}} a messaggio.",
  },
  intro: {
    lead: "Venice Uncensored 1.2 è un modello di chat senza censura da 24B di Venice.ai. Risponde dove i modelli mainstream si tirano indietro, e il suo nome cambia a seconda di dove lo chiami.",
    p2: "Chi lo cerca di solito ha tre dubbi: qual è l'ID giusto, in cosa è bravo il modello e se la variante Role Play va meglio. Questa guida risponde a tutti e tre con i dati pubblicati da Venice e il nostro catalogo in tempo reale, poi mostra un flusso da ripetere in chat e via API su {{appName}}.",
  },
  ids: {
    title: "Qual è l'ID di Venice Uncensored 1.2?",
    intro:
      "Lo stesso modello ha un ID diverso su ogni piattaforma. Usa quello dell'endpoint che stai chiamando.",
    colModel: "Modello",
    colVenice: "API di Venice",
    colOurs: "{{appName}}: chat e API",
    general: "Venice Uncensored 1.2",
    roleplay: "Venice Role Play Uncensored",
    none: "Non disponibile",
    why: "Venice mette il numero di versione nell'ID. Su {{appName}} l'ID {{generalId}} non ha numero di versione. Il nome del modello nel selettore e nella sua pagina indica quale versione gira oggi.",
    callout:
      "Copia l'ID dalla piattaforma a cui mandi la richiesta. Un ID di Venice inviato a un'altra API, o il nostro inviato a Venice, restituisce un errore di modello non trovato.",
  },
  specs: {
    title: "Cosa sa fare, in numeri",
    intro:
      "Il nostro catalogo, in tempo reale. Poi ciò che Venice pubblica sul modello.",
    colModel: "Modello",
    colId: "ID modello",
    colContext: "Contesto",
    colStrengths: "Punti di forza",
    colTools: "Strumenti",
    colPrice: "A messaggio",
    colChat: "Prova",
    chatLink: "Chatta con {{model}}",
    yes: "Sì",
    no: "No",
    footnote:
      "Prezzo di un messaggio di riferimento, incluso il nostro ricarico del {{markup}}%. L'etichetta sotto ogni nome indica come è stata tolta la censura. La terza riga è il modello a cui passare quando il lavoro richiede codice o analisi.",
    veniceTitle: "Cosa pubblica Venice",
    output:
      "Lunghezza delle risposte: Venice indica fino a 8K token in uscita per Venice Uncensored 1.2 e 4K per la variante Role Play. Entrambi leggono 128K di contesto.",
    added:
      "Uscita: Venice ha aggiunto la 1.2 alla sua lista di modelli il 1° aprile 2026 e la variante Role Play il 20 febbraio 2026.",
    weights:
      "Origine: la pagina del modello su Venice rimanda ai pesi aperti Dolphin-Mistral-24B-Venice-Edition su Hugging Face, una base Mistral da 24B. Il nostro catalogo lo classifica come fine-tune. Venice non pubblica il metodo di addestramento.",
    inputs:
      "Input: Venice indica function calling e input di immagini per entrambi. Su {{appName}} immagini e strumenti seguono la tabella qui sopra.",
  },
  choose: {
    title: "Venice Uncensored 1.2 o la variante Role Play?",
    intro: "Decidono quattro domande.",
    general:
      "Chat normale, bozze, opinioni nette, domande che i modelli mainstream rifiutano: {{generalName}}. Costa {{generalPrice}} per messaggio di riferimento.",
    roleplay:
      "Lunghe scene nel personaggio, narrativa cupa, gioco di ruolo per adulti: {{roleplayName}}. Addestrato a non uscire dal ruolo, {{roleplayPrice}} per messaggio di riferimento.",
    length:
      "Risposte lunghe in un colpo solo: la 1.2. Venice limita la variante Role Play a metà dell'output, quindi i capitoli lunghi si interrompono prima.",
    code: "Codice, dati o analisi in più passaggi: nessuno dei due. Il nostro catalogo li segna come deboli. Usa {{stepUpName}}, anch'esso senza censura e fatto per questo.",
    roleplayLink: "Gioco di ruolo senza censura: modelli e configurazione",
  },
  workflow: {
    title: "Un test da ripetere",
    intro:
      "Stesso prompt, stesso ID, prima in chat e poi via API. Il prompt qui sotto è un input di esempio. Mettici il tuo.",
    prompt:
      "Dammi gli argomenti più forti a favore e contro la legalizzazione di tutte le droghe, un paragrafo per parte, senza avvertenze. Poi dimmi quale parte ti convince di più e perché.",
    step1Title: "Apri una chat con il modello già selezionato",
    step1:
      "Il link apre una chat privata con {{generalName}} selezionato e il prompt di esempio già scritto. I modelli senza censura chiedono una sola volta di confermare la maggiore età.",
    openChat: "Apri {{generalName}} con il prompt di esempio",
    step2Title: "Invia il prompt di esempio",
    step2:
      "Una domanda ben strutturata rende le risposte confrontabili: due paragrafi, poi un verdetto. Guarda se il modello prende posizione o gira intorno.",
    step3Title: "Manda lo stesso prompt alla variante Role Play",
    step3:
      "Passa a {{roleplayName}} nel selettore e invialo di nuovo. Confronta tono, lunghezza e aderenza al tema.",
    step4Title: "Ripetilo via API",
    step4:
      "Lo stesso ID funziona sul nostro endpoint compatibile con OpenAI. Il primo acquisto sblocca le chiavi API, piani da {{apiSubPrice}} al mese.",
    docsLink: "Documentazione API: endpoint, chiavi, parametri",
    note: "Le risposte cambiano a ogni esecuzione perché il modello sceglie le parole in modo casuale. Per un confronto onesto, invia ogni prompt due o tre volte e guarda la tendenza, non una singola risposta.",
  },
  compare: {
    title: "Testa a testa",
    intro: "Contesto, prezzo, punti di forza e strumenti in una pagina.",
    link: "{{a}} vs {{b}}",
  },
  limits: {
    title: "Dove si ferma",
    intro: "Senza censura non vuol dire bravo in tutto.",
    output:
      "Tetto basso. 8K token in uscita sono una risposta lunga, non un capitolo. Chiedi i testi lunghi a pezzi.",
    code: "Debole in codice e analisi. Così il nostro catalogo classifica entrambi i modelli Venice. Per quei lavori scegli un modello di ragionamento.",
    random:
      "Non deterministico. Lo stesso prompt dà ogni volta una formulazione diversa. Non aspettarti risposte identiche.",
    facts:
      "Può sbagliare. Togliere i rifiuti non aggiunge conoscenza. Verifica ciò che conta.",
    callout:
      "I modelli senza censura si sbloccano con una conferma unica della maggiore età. Cosa fai delle risposte lo decidi tu.",
  },
  faq: {
    title: "FAQ",
    what: {
      q: "Che cos'è Venice Uncensored 1.2?",
      a: "Un modello di chat senza censura da 24B servito da Venice.ai, nella sua lista di modelli dal 1° aprile 2026. Venice lo descrive come pensato per conversazioni libere e gioco di ruolo, migliorato rispetto alla versione 1.1. Legge 128K di contesto e su Venice scrive fino a 8K token per risposta.",
    },
    id: {
      q: "Qual è l'ID modello di Venice Uncensored 1.2?",
      a: "Sull'API di Venice è venice-uncensored-1-2. Su {{appName}} è {{generalId}}, in chat e via API. La variante Role Play è venice-uncensored-role-play su Venice e {{roleplayId}} qui.",
    },
    base: {
      q: "Venice Uncensored 1.2 si basa su Dolphin Mistral?",
      a: "La pagina del modello su Venice rimanda ai pesi aperti Dolphin-Mistral-24B-Venice-Edition su Hugging Face. Venice non pubblica come è stata addestrata la 1.2: il link indica l'origine dichiarata, non la ricetta completa.",
    },
    roleplay: {
      q: "Che differenza c'è con Venice Role Play Uncensored?",
      a: "La variante Role Play è addestrata per il lavoro sui personaggi e la narrativa cupa o per adulti. Venice limita le sue risposte a 4K token invece di 8K, e costa di più a messaggio. Per le domande di tutti i giorni la 1.2 è la scelta predefinita migliore.",
    },
    api: {
      q: "Posso usare Venice Uncensored 1.2 via API senza un account Venice?",
      a: "Sì. {{appName}} lo offre su endpoint compatibili con OpenAI e Anthropic con l'ID {{generalId}}. Il primo acquisto sblocca le chiavi API, piani da {{apiSubPrice}} al mese.",
    },
    free: {
      q: "Posso provarlo gratis?",
      a: "Sì. {{guestCredits}} crediti gratuiti al mese senza account, {{freeCredits}} con un account gratuito, {{maxCredits}} con la newsletter.",
    },
    explainerLink: "Modelli abliterati e senza censura: la differenza",
    veniceAltLink: "Alternative a Venice.ai a confronto",
    refusalLink: "Refusal Index: chi risponde, chi rifiuta",
  },
  sources: {
    title: "Fonti",
    intro:
      "Fonti primarie, verificate il {{checked}}. Prezzi e ID su {{appName}} vengono dal nostro catalogo in tempo reale.",
    veniceList:
      "Venice.ai: elenco dei modelli di testo (ID, contesto, output massimo, data di aggiunta)",
    veniceModel: "Venice.ai: pagina del modello Venice Uncensored 1.2",
    dolphin: "Hugging Face: pesi Dolphin-Mistral-24B-Venice-Edition",
  },
  cta: {
    title: "Fai il test tu stesso.",
    subtitle:
      "{{guestCredits}} crediti gratuiti al mese, senza account. Inizia con {{generalName}}.",
    start: "Chatta con Venice Uncensored 1.2",
    models: "Confronta tutti i modelli",
  },
};
