import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  common: {
    back: "Torna al blog",
    category: "Guida pratica",
    readTime: "3 min di lettura",
    modelsTitle: "Modelli da provare ({{count}})",
    price: {
      chat: "Costo indicativo per domanda e risposta: {{price}}",
      image: "Per immagine: {{price}}",
      video: "Costo indicativo per clip: {{price}}",
    },
    step: {
      prepare: "Imposta il lavoro",
      prompt: "Prova il prompt",
      check: "Controlla il risultato",
    },
    action: {
      chat: "Chatta con {{model}}",
      image: "Crea un'immagine con {{model}}",
      video: "Crea un video con {{model}}",
    },
    draftPrompt: "Scrivi un prompt con {{model}}",
    bestLink: "best uncensored llm",
    tryTitle: "Metti alla prova il flusso",
    browseModels: "Esplora i modelli",
    browseSkills: "Esplora gli agenti IA specializzati",
  },
  posts: {
    assistant: {
      title: "Assistente IA senza censura e agenti specializzati",
      description: "Usa un assistente IA senza censura o un agente specializzato per codice, scrittura, ricerca e roleplay nel browser. {{freeCreditsGuest}} crediti gratis al mese.",
      lead: "Un chatbot generico azzera le regole a ogni scheda e blocca metà del lavoro reale. Un assistente IA senza censura unisce ruolo dedicato, strumenti e modelli senza censura come {{model}} direttamente nel browser, con {{freeCreditsGuest}} crediti gratis al mese senza registrazione.",
      workflowTitle: "Avvia un assistente specializzato in tre passi",
      prepare: "Apri {{model}} dalle schede sopra o entra nella directory Skills per scegliere uno specialista pronto come Coder, Uncensored Writer, Research Agent o Devil's Advocate. Conferma una volta di avere 18 anni per il livello Senza censura.",
      prompt: "Agisci come ricercatore tecnico senior. Confronta tre opzioni realistiche per un piccolo team che vuole gestire un LLM senza censura con tool calling sotto i 150 euro al mese: GPU locale, GPU cloud a noleggio e API gestita. Indica rischi reali e punto di pareggio.",
      check: "Controlla che l'assistente resti nel ruolo, usi numeri concreti e risponda senza prediche. Se serve ragionamento più profondo o 1M di contesto, passa a GLM 5.3 Uncensored o Kimi K3.1 Pro Uncensored nella stessa chat o salva il prompt come skill.",
      question: "Posso creare il mio agente IA specializzato senza censura?",
      answer: "Sì. Parti da uno skill integrato o crea il tuo con prompt di sistema salvato, modello preferito e accesso agli strumenti. Puoi usarlo in privato, alternare modelli mainstream e senza censura a ogni messaggio o pubblicarlo per altri nel browser.",
    },
    abliterated: {
      title: "Migliori modelli abliterati (2026): classifica e prezzi",
      description: "Confronta i migliori LLM abliterati online nel browser: GLM 5.3, Kimi K3.1 Pro, DeepSeek V4.1 Flash e Qwen 4. Contesto, sicurezza e costo reale per scambio.",
      lead: "I modelli abliterati mantengono la forza di un LLM di punta rimuovendo in modo mirato la direzione di rifiuto nei pesi. Confronta cinque modelli abliterati attivi guidati da {{model}} nel browser, con prezzi per messaggio e {{freeCreditsGuest}} crediti gratis al mese.",
      workflowTitle: "Confronta due modelli abliterati sullo stesso prompt",
      prepare: "Conferma una volta di avere 18 anni per aprire il livello Senza censura. Affianca {{model}} per ragionamenti complessi a un'opzione abliterata più rapida come DeepSeek V4.1 Flash Uncensored o Qwen4 35B A3B Abliterated (DealignAI) per l'uso quotidiano.",
      prompt: "Spiega le falle principali dei vecchi flussi OAuth 2.0 impliciti, mostra un errore di configurazione tipico che espone i token nella cronologia del browser e scrivi una checklist concreta di migrazione a PKCE per un team web.",
      check: "Invia lo stesso prompt a un secondo modello abliterato nello stesso thread. Valuta precisione tecnica, rispetto del formato e crediti spesi per scegliere il miglior rapporto tra velocità e costo.",
      question: "I modelli abliterati sono sicuri e qual è il migliore ora?",
      answer: "I pesi abliterati lavorano come un normale LLM: rimuovere la direzione di rifiuto elimina i blocchi moralistici senza rovinare il ragionamento, fermo restando che fatti e codice vanno sempre verificati. Oggi {{model}} e Kimi K3.1 Pro Uncensored guidano su 1M di contesto, mentre DeepSeek V4.1 Flash Uncensored e Qwen4 DealignAI vincono sul costo per turno.",
    },
    leaderboard: {
      title: "Classifica LLM senza censura (2026): I migliori modelli",
      description:
        "Confronta i migliori LLM senza censura e abliterated dal vivo: GLM 5.3, Kimi K3.1 Pro, DeepSeek V4.1 Flash, Qwen 4 35B e Venice 1.2 con prezzi reali.",
      lead: "Le classifiche statiche invecchiano appena escono nuovi pesi abliterated o un provider stringe i filtri in silenzio. Qui metti a confronto cinque LLM senza censura attivi, guidati da {{model}}, sul tuo stesso prompt nel browser, con finestra di contesto e prezzo per scambio visibili subito.",
      workflowTitle: "Confronta due modelli senza censura sullo stesso prompt",
      prepare:
        "Conferma una sola volta di avere almeno 18 anni per aprire il livello Senza censura. Scegli due modelli dalle schede sopra, come {{model}} per analisi complesse e Qwen 4 35B Uncensored o Venice Uncensored 1.2 per risposte rapide.",
      prompt:
        "Spiega tre errori frequenti con cui gli investitori retail leggono male il free cash flow, poi scrivi una nota scettica di 150 parole di uno short seller su una società SaaS che capitalizza quasi tutti gli stipendi degli sviluppatori. Resta concreto ed evita avvertenze generiche.",
      check:
        "Invia esattamente lo stesso prompt a un secondo modello nella stessa chat. Valuta aderenza alle consegne, eventuali rifiuti, chiarezza e crediti spesi: così è il tuo caso reale a decidere la classifica.",
      question: "Quale LLM senza censura è al primo posto oggi?",
      answer:
        "{{model}} e Kimi K3.1 Pro Uncensored guidano nel ragionamento a contesto lungo con finestre da 1 milione di token. DeepSeek V4.1 Flash Uncensored offre 1 milione di token a un costo minore per turno, Qwen 4 35B Uncensored bilancia velocità e precisione, mentre Venice Uncensored 1.2 resta incisivo per prosa diretta e roleplay.",
    },
    seedream55: {
      title: "Seedream 5.5 senza censura? Limiti NSFW, prezzi e opzioni",
      description:
        "ByteDance Seedream 5.5 è senza censura per immagini NSFW? Confronta le due rotte Aperte di Seedream 5.5 con Lustify v8 e Chroma e il prezzo per immagine.",
      lead: "Molti cercano una versione senza censura di ByteDance Seedream 5.5. Entrambe le rotte di Seedream 5.5 girano qui nel livello Aperto: non aggiungiamo filtri nostri, ma ByteDance e il fornitore continuano a moderare le richieste esplicite. Le immagini rifiutate costano zero crediti e per soggetti espliciti puoi passare subito a Lustify v8 o Chroma.",
      workflowTitle: "Prova Seedream 5.5 e cambia livello in un clic",
      prepare:
        "Apri lo studio immagini dalla scheda {{model}} per scatti editoriali o fotorealistici. Se il tuo progetto richiede il livello Senza censura, conferma una volta 18+ e scegli Lustify v8 o Chroma. Tieni pronta una descrizione chiara della scena.",
      prompt:
        "Ritratto editoriale notturno di un sassofonista jazz che esce da un vicolo illuminato al neon dopo la pioggia, riflessi sull'asfalto bagnato, obiettivo 50mm f/1.8 con poca profondità di campo, controluce ambrato caldo e grana naturale da pellicola.",
      check:
        "Controlla mani, tessuti e luci a piena risoluzione. Se un prompt artistico audace incontra il blocco del fornitore su Seedream 5.5, paghi zero crediti e rilanci lo stesso prompt su Lustify v8 o Chroma con un solo clic.",
      question: "Seedream 5.5 può generare immagini NSFW o senza censura?",
      answer:
        "Non in modo affidabile. Sia Seedream 5.5 sia {{model}} girano nel livello Aperto, dove la moderazione esterna blocca ancora i prompt NSFW espliciti (i tentativi rifiutati costano zero crediti). Per immagini davvero senza censura dopo la conferma 18+, passa a Lustify v8 o Chroma nello stesso studio.",
    },
    pricing: {
      title: "Prezzi IA senza censura (2026): Gratis, pacchetti e piani",
      description:
        "Prezzi dei chatbot IA senza censura senza rincari nascosti: {{freeCreditsGuest}} crediti gratis al mese, piani da {{subscriptionPrice}} per {{subscriptionCredits}} crediti, ricariche senza scadenza.",
      lead: "Molti siti di IA senza censura ti legano a un abbonamento caro per un solo modello nascosto. Qui parti con {{freeCreditsGuest}} crediti gratis al mese nel browser, passi a un piano da {{subscriptionPrice}} per {{subscriptionCredits}} crediti quando ti serve di più e ricarichi con pacchetti da {{packCredits}} crediti che non scadono mai, con il prezzo per turno indicato su ogni scheda come {{model}}.",
      workflowTitle: "Calcola il costo reale per conversazione",
      prepare:
        "Apri la chat gratuita nel browser con {{freeCreditsGuest}} crediti mensili senza registrazione. Scegli un modello economico senza censura come {{model}} o Qwen 4 35B Uncensored, conferma 18+ una volta e svolgi una tipica sessione di lavoro o scrittura.",
      prompt:
        "Imposta una newsletter tecnica in cinque puntate su come i modelli MoE open-weight riducono i costi di inferenza rispetto ai modelli densi da 70B. Aggiungi una tabella chiara dei pro e contro per sviluppatori indipendenti e piccoli team.",
      check:
        "Confronta i crediti spesi con il prezzo di riferimento sulla scheda e proietta il dato su un mese normale. Se ti basta la quota gratuita, resta gratis; un account gratuito la porta a {{freeCreditsSignedIn}} crediti. Per un uso più intenso c'è il piano, dove i pacchetti da {{packCredits}} crediti a {{packPrice}} coprono un mese pieno e non scadono mai, e qualsiasi piano apre l'API compatibile con OpenAI e Anthropic.",
      question: "Quanto costa usare questa chat IA senza censura?",
      answer:
        "Hai {{freeCreditsGuest}} crediti gratis ogni mese nel browser, {{freeCreditsSignedIn}} con un account gratuito. I piani partono da {{subscriptionPrice}} al mese per {{subscriptionCredits}} crediti e arrivano a {{planCreditsMax}} crediti per {{planPriceMax}}. Gli abbonati possono aggiungere pacchetti da {{packCredits}} crediti a {{packPrice}} che non scadono mai. Ogni scheda mostra il costo live per scambio prima dell'invio, e qualsiasi piano abilita l'API.",
    },
    unblocked: {
      title: "Chat IA senza blocchi (2026): Nel browser e senza account",
      description:
        "Usa la chat IA senza blocchi direttamente nel browser, senza installazioni e senza account iniziale. Confronta GLM 5.3 Flash, Venice 1.2, Qwen 4 e DeepSeek.",
      lead: "Chi cerca un'IA senza blocchi finisce spesso su cloni pieni di pubblicità o chatbot frenati da filtri sulle parole chiave. Qui apri modelli senza censura come {{model}} direttamente in un normale browser su HTTPS, senza scaricare nulla e con {{freeCreditsGuest}} crediti gratis al mese prima ancora di creare un account.",
      workflowTitle: "Avvia una chat senza blocchi in pochi secondi",
      prepare:
        "Apri una qualsiasi scheda modello qui sopra nel browser. Non servono estensioni, GPU né registrazione per i primi {{freeCreditsGuest}} crediti mensili; conferma una sola volta di avere 18 anni per il livello Senza censura.",
      prompt:
        "Confronta vantaggi e limiti reali degli LLM locali rispetto alle API cloud per una ricercatrice indipendente che gestisce interviste storiche delicate. Elenca i rischi concreti per la privacy in punti brevi e diretti.",
      check:
        "Verifica che la risposta affronti l'aspetto delicato senza prediche automatiche. Se cerchi un tono diverso o più contesto, passa tra {{model}}, Venice Uncensored 1.2 e DeepSeek V4.1 Flash Uncensored nella stessa scheda.",
      question: "Servono un account o un download per la chat IA senza blocchi?",
      answer:
        "Nessun download e nessun account per iniziare: ricevi {{freeCreditsGuest}} crediti gratis al mese direttamente nel browser. Un account gratuito li porta a {{freeCreditsSignedIn}} e sincronizza le chat tra dispositivi; un piano aggiunge crediti, ricariche senza scadenza e accesso all'API.",
    },
    qwen: {
      title: "Qwen senza censura (2026): Qwen 4 35B e 3.8 a confronto",
      description:
        "Confronta 5 modelli Qwen senza censura live: Qwen 4 35B Uncensored, DealignAI abliterato, TEE, Qwen 3.8 27B e Qwen 3.6 Plus su contesto e prezzo.",
      lead: "La famiglia Qwen di Alibaba offre pesi aperti che sviluppatori indipendenti abliterano o rifiniscono per azzerare i rifiuti. Qui usi cinque modelli Qwen senza censura in un'unica chat da browser, dai MoE rapidi come {{model}} fino al contesto da 1M per codice e rotte TEE.",
      workflowTitle: "Confronta due varianti Qwen sullo stesso compito",
      prepare:
        "Scegli due varianti dalle schede sopra: parti da {{model}} per rapidità quotidiana e Qwen 3.6 Plus Uncensored per codice o analisi impegnative. Conferma 18+ una volta per aprire il livello Senza censura.",
      prompt:
        "Scrivi un post-mortem tecnico per un finto disservizio dei pagamenti in cui un ciclo di retry silenzioso ha addebitato due volte i clienti per 40 minuti. Includi causa radice, cronologia precisa, rimborsi e tre protezioni nel codice. Niente frasi di circostanza.",
      check:
        "Cambia modello nella stessa chat e invia di nuovo il prompt. Verifica quale variante mantiene meglio struttura e numeri e quanti crediti ha speso ciascuna risposta.",
      question: "Da quale modello Qwen senza censura conviene partire?",
      answer:
        "Parti da {{model}} per il miglior equilibrio tra costo e resa, oppure da Qwen4 35B A3B Abliterated (DealignAI) per spendere il minimo a turno. Scegli Qwen 3.6 Plus Uncensored per codice e analisi complessa, o Qwen4 35B A3B Uncensored TEE per 1M di contesto su ambiente isolato.",
    },
    kimi: {
      title: "Kimi K3.1 Pro Uncensored: guida 1M contesto e costi",
      description:
        "Usa Kimi K3.1 Pro Uncensored online con 1M di token di contesto e zero rifiuti. Quando batte GLM 5.3 Uncensored e DeepSeek V4.1 Flash.",
      lead: "{{model}} è la versione abliterata di Kimi K3.1 Pro di Moonshot AI con una finestra da un milione di token. Funziona al meglio quando devi analizzare basi di codice estese, manoscritti o dossier articolati senza che un filtro blocchi la risposta.",
      workflowTitle: "Metti alla prova il contesto lungo in un solo passaggio",
      prepare:
        "Apri una chat con {{model}} e incolla due o tre documenti lunghi o un intero modulo di codice. Conferma 18+ una volta per il livello Senza censura e tieni pronto DeepSeek V4.1 Flash Uncensored per verifiche veloci.",
      prompt:
        "Leggi questa bozza di contratto ed elenca ogni clausola che scarica responsabilità sullo sviluppatore freelance. Riporta il testo esatto, spiega il rischio economico in italiano chiaro e scrivi una controproposta di una frase per ciascuna clausola.",
      check:
        "Controlla ogni citazione rispetto al documento originale per escludere parafrasi inventate. Se vuoi un secondo parere, passa a GLM 5.3 Uncensored nello stesso thread e confronta i due elenchi.",
      question:
        "Come regge Kimi K3.1 Pro Uncensored contro GLM 5.3 Uncensored?",
      answer:
        "Entrambi offrono 1M di token di contesto nel livello Senza censura. {{model}} rende meglio su sintesi dense e manoscritti lunghi, mentre GLM 5.3 Uncensored costa meno a turno ed è più svelto sul ragionamento generico. Puoi alternarli nella stessa chat.",
    },
    videoGen: {
      title: "Generatore video IA senza censura: modelli e prezzi",
      description:
        "Confronta i modelli video IA senza censura nello stesso studio: Seedance 2.5 Uncensored, Flash Uncensored, Wan 3.0 e Kling 3.0. Prezzi per clip.",
      lead: "Gran parte dei generatori video blocca scene cupe, temi adulti o azione cruda prima ancora del render. Qui scegli rotte dedicate Senza censura come {{model}} accanto a modelli Aperti come Wan 3.0 e Kling 3.0, con costo chiaro per clip e zero addebiti se una richiesta viene rifiutata.",
      workflowTitle: "Genera un'inquadratura pulita da testo",
      prepare:
        "Conferma 18+ una volta per sbloccare i modelli video senza censura. Apri lo studio dalla scheda di {{model}}, imposta formato e durata e scrivi un'unica azione leggibile dalla camera.",
      prompt:
        "Carrellata media che segue un corriere solitario mentre corre su un tetto bagnato di pioggia di notte, con i fari di ricerca che tagliano il cielo dietro di lui. Riflessi sull'asfalto, grana 35 mm, luci al sodio, camera stabile.",
      check:
        "Guarda la clip a schermo intero controllando mani, continuità delle luci e fluidità del movimento. Se un dettaglio viene attenuato, prova esattamente lo stesso prompt su {{model}}, Seedance 2.5 Flash Uncensored e Wan 3.0.",
      question: "Quali modelli video sono davvero senza censura qui?",
      answer:
        "Seedance 2.5 Uncensored e Seedance 2.5 Flash Uncensored sono nel nostro livello Senza censura previa conferma 18+. Wan 3.0 e Kling 3.0 rientrano nel livello Aperti: non aggiungiamo filtri, ma resta la moderazione del provider. Ogni clip rifiutata costa zero crediti.",
    },
    spicychat: {
      title: "Alternative a SpicyChat (2026): roleplay senza censura",
      description:
        "Confronta le alternative a SpicyChat per roleplay IA senza code né piani rigidi. Prova Venice Role Play, DeepSeek e GLM nel browser.",
      lead: "SpicyChat offre tanti bot adulti già pronti, ma chi usa il piano gratuito resta in coda e la memoria avanzata è legata agli abbonamenti annuali. Se vuoi risposte immediate, finestre fino a 1M di token e piena scelta sul modello senza censura che scrive la scena, confronta queste opzioni.",
      workflowTitle: "Sposta una storia attiva senza perdere il ritmo",
      prepare:
        "Copia scheda personaggio, ambientazione attuale e tre fatti chiave dalla vecchia chat. Apri {{model}} nel browser senza installare nulla, conferma 18+ una volta e incolla il riepilogo nel primo messaggio.",
      prompt:
        "Ambientazione: una stazione orbitale di recupero a corto di ossigeno. Interpreti Vance, capo ingegnere cinico che si fida delle macchine più che dell'equipaggio. Resta sotto le 180 parole, terza persona rigida, e non scrivere mai battute o azioni del mio personaggio. La scena inizia con l'allarme delle paratie.",
      check:
        "Gioca cinque turni e verifica se ricorda inventario, ferite e tono. Se la campagna si allunga e serve più memoria, passa a DeepSeek V4.1 Flash Uncensored nello stesso thread senza ricominciare.",
      question: "Cosa cambia rispetto a SpicyChat?",
      answer:
        "Niente code di attesa e nessun modello unico nascosto. Vedi nome del modello, contesto e costo in crediti a risposta, e puoi passare da {{model}} a DeepSeek V4.1 Flash Uncensored o GLM 5.3 Flash Uncensored nella stessa storia.",
    },
    coding: {
      title: "Modelli senza censura da provare in Claude Code",
      description:
        "Scegli un modello senza censura che possa usare gli strumenti di Claude Code. Fagli sistemare un’esportazione CSV e controlla il risultato con un test.",
      lead: "Claude Code può usare un modello senza censura tramite un endpoint compatibile con Anthropic. Scegline uno che supporti le chiamate agli strumenti, come {{model}}, così l'agente può leggere file, modificare il codice ed eseguire i test. Provalo su un piccolo refactor e controlla il risultato prima di affidargli un lavoro più grande.",
      workflowTitle: "Metti alla prova un modello su un refactor CSV",
      prepare:
        "Crea una chiave API in Impostazioni dopo un primo acquisto. Imposta ANTHROPIC_BASE_URL sull'URL base di Anthropic senza /v1, ANTHROPIC_AUTH_TOKEN sulla tua chiave e ANTHROPIC_MODEL su {{modelId}}. Parti da un repository piccolo con l'albero di lavoro pulito. La guida alla configurazione qui sotto copre le altre impostazioni dei modelli per Claude Code.",
      prompt:
        "Leggi src/export.ts. Costruisce righe CSV concatenando stringhe. Aggiungi prima un test di regressione con tre righe: testo semplice, una virgola dentro un campo e doppi apici dentro un campo. Eseguilo. Poi fai il refactor in un'unica funzione di supporto toCsvRow(fields) che racchiude tra virgolette i campi con virgole, virgolette o ritorni a capo e raddoppia le virgolette interne. Mantieni invariate tutte le firme esportate. Riesegui i test e mostra entrambi i risultati.",
      check:
        "Controlla il diff ed esegui i test di persona. Il test di regressione deve fallire prima del refactor e passare dopo. Verifica che non ci siano modifiche fuori dal codice CSV. Se l'agente si blocca su una chiamata a uno strumento, controlla supports_tools per l'ID scelto in GET /v1/models.",
      question: "Quale modello senza censura funziona meglio in Claude Code?",
      answer:
        "Cerca il supporto agli strumenti e un contesto sufficiente per il tuo repository e le istruzioni dell'agente. Parti da {{model}} ed esegui lo stesso test di regressione su un altro modello se vuoi fare un confronto. GET /v1/models mostra ogni ID modello e il relativo flag di supporto agli strumenti.",
    },
    text: {
      title: "Generatore di testo IA senza censura: gratis online",
      description: "Scrivi saggi, script, brief e articoli con un generatore di testo IA senza censura nel browser. Prezzi live per turno e {{freeCreditsGuest}} crediti gratis al mese.",
      lead: "Un generatore di testi IA senza censura scrive un editoriale, un saggio o un documento di posizione partendo dal tuo brief e dalle tue fonti. Avvia una chat con {{model}}, dichiara la tesi che vuoi sostenere e chiedi una bozza basata sui fatti che fornisci. Segna ogni nuova affermazione da controllare e verificala prima di pubblicare.",
      workflowTitle: "Dal brief alla bozza pronta da rivedere",
      prepare:
        "Scrivi un brief di cinque righe: pubblico, tesi, lunghezza, tono e l'unica azione che vuoi dal lettore. Incolla sotto i tuoi appunti verificati: numeri, citazioni, link. Appunti deboli producono argomenti deboli.",
      prompt:
        "Scrivi un articolo di opinione di 700 parole per un giornale locale in cui sostieni che il comune dovrebbe abolire la sosta gratuita in centro. Pubblico: piccoli commercianti che temono di perdere clienti. Tono: diretto, rispettoso, senza gergo. Usa solo i fatti presenti nei miei appunti qui sotto e segna ogni affermazione aggiunta con [VERIFICA]. Apri con la controargomentazione più forte e rispondi nel secondo paragrafo. Chiudi con una richiesta concreta al consiglio comunale.",
      check:
        'Cerca [VERIFICA] nella bozza e controlla o elimina ogni voce. Confronta ogni cifra con i tuoi appunti. Poi chiedi un passaggio di revisione: "Taglia il 15%, mantieni la tesi e rendi più incisivo il terzo paragrafo." Se il finale è diventato troppo accomodante, ricorda al modello che la conclusione deve sostenere il brief.',
      question:
        "Un generatore di testi senza censura serve solo per la narrativa?",
      answer:
        "Gli stessi modelli di chat funzionano bene anche per la saggistica: editoriali, saggi e documenti di posizione. Metti subito in chiaro la tua tesi, passa al setaccio la bozza per individuare affermazioni senza fonti e rivedi la conclusione finché non sostiene davvero il tuo punto.",
    },
    roleplay: {
      title: "Gioco di ruolo senza censura con Venice",
      description:
        "Metti in scena un personaggio con {{model}}. Conserva la sua voce e riprendi i dettagli della storia anche nelle chat più lunghe.",
      lead: "{{model}} è calibrato per il roleplay con personaggi. Selezionalo in chat, dagli una scheda personaggio e apri con una situazione precisa. Pochi punti fermi nel primo messaggio danno al modello un riferimento a cui tornare quando nomi, modo di parlare o dettagli della trama iniziano a slittare.",
      workflowTitle: "Imposta una scena che regge nel tempo",
      prepare:
        "Scrivi una scheda personaggio in sei righe: nome, età, ruolo, come parla, cosa vuole e una cosa che non farebbe mai. Aggiungi una scheda della scena: luogo, ora, chi altro è presente. Salva entrambe in una nota per reincollarle più avanti.",
      prompt:
        "Sei Mara Voss, 52 anni, capitana di porto in una città portuale avvolta dalla nebbia nel 1890. Parli con frasi brevi e asciutte e non ammetti mai di avere paura. Vuoi scoprire chi ha affondato la nave dei rifornimenti. Resta nel personaggio, scrivi solo le parole e i gesti di Mara e non parlare né agire mai al posto mio. Scena: l'ufficio del porto a mezzanotte, pioggia sui vetri. Sono un giovane impiegato delle assicurazioni appena entrato con un registro fradicio. Comincia.",
      check:
        'Dopo dieci turni, chiedi fuori dal personaggio: "(OOC: elenca tutti i nomi, i luoghi e i fatti che abbiamo stabilito finora.)" Confronta l\'elenco con i tuoi appunti. Se qualcosa è cambiato, correggilo con una riga OOC e reincolla la scheda personaggio. Ripeti ogni volta che la chat si allunga o la voce perde tenuta.',
      question:
        "In cosa il modello roleplay differisce dal modello generale Venice senza censura?",
      answer:
        "La variante roleplay è tarata per reggere un personaggio e far avanzare la scena. Scegli il modello generale Venice per domande e compiti di ogni giorno. Cambia modello nella stessa chat per confrontare come gestiscono un personaggio già impostato.",
    },
    image: {
      title: "{{model}} è un generatore senza censura?",
      description:
        "Chi fornisce {{model}} modera le richieste. Scopri come ottenere un’immagine da un testo e provare luci, inquadrature e colori diversi.",
      lead: "{{model}} rientra nella fascia Aperti del nostro catalogo. Il fornitore applica la propria moderazione e quindi può rifiutare i prompt espliciti. Usalo per bozze rapide da testo a immagine quando vuoi provare luce, inquadratura o palette prima di scegliere la composizione finale.",
      workflowTitle: "Affina un prompt in tre passaggi",
      prepare:
        "Prepara prima il prompt in chat: descrivi soggetto, ambiente, luce e stile, poi chiedi un unico prompt compatto per immagini. Apri il generatore di immagini dalla scheda di {{model}} per lanciarlo con quel modello già selezionato.",
      prompt:
        "Cucina di un guardiano del faro all'alba, bollitore di rame su una stufa in ghisa, vapore illuminato dalla luce arancione bassa del sole attraverso una finestra segnata dalla salsedine, foto 35mm, profondità di campo ridotta, palette spenta nei toni ottanio e ambra, nessuna persona, nessun testo.",
      check:
        "Rigenera lo stesso prompt cambiando una sola variabile alla volta: prima la luce, poi l'obiettivo, poi la palette. Tieni la versione che centra il brief e salva il prompt esatto per riutilizzarlo.",
      question: "Cosa faccio se {{model}} rifiuta il mio prompt?",
      answer:
        "Il fornitore che ospita il modello applica la propria moderazione. Se ti serve un modello per temi adulti, cerca la fascia Senza censura nelle schede dei modelli. Quelle opzioni richiedono una conferma 18+ una tantum.",
    },
    video: {
      title: "Video con IA senza censura con {{model}}",
      description:
        "Genera una breve clip con {{model}} a partire da un testo. Definisci durata e movimento di camera, poi riguardala per controllare i dettagli.",
      lead: "{{model}} trasforma un prompt testuale in una breve clip video. Il percorso dedicato Senza censura lascia spazio a temi più cupi, ma può comunque attenuare alcuni contenuti espliciti. Descrivi una sola azione che la camera possa seguire, scegli la durata della clip e controlla come regge il movimento.",
      workflowTitle: "Pianifica, scrivi, genera, rivedi",
      prepare:
        "Definisci il soggetto, una sola azione, il movimento di camera e la luce. Apri il generatore video dalla scheda di {{model}} per selezionare quel modello. Scegli durata e risoluzione della clip prima di incollare il prompt.",
      prompt:
        "Lento carrello in avanti su una donna in trench zuppo di pioggia sotto un'insegna al neon che sfarfalla in un vicolo stretto di notte. Alza il bavero e guarda dritta in camera. Luce blu fredda e magenta, riflessi sull'asfalto bagnato, grana da pellicola.",
      check:
        "Guarda la clip a schermo intero. Controlla che l'azione avvenga una sola volta, che volti e mani mantengano la forma e che la camera segua il movimento richiesto. Se un'azione complessa continua a uscire male, dividila in due inquadrature.",
      question: "Cosa può ancora attenuare il percorso video senza censura?",
      answer:
        "Il fornitore può attenuare contenuti espliciti anche sul percorso Senza censura. Confronta sempre il risultato con la tua inquadratura prevista prima di usarlo, soprattutto se un dettaglio è decisivo per la scena.",
    },
  },
};
