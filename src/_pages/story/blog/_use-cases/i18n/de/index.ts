import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  common: {
    back: "Zurück zum Blog",
    category: "Praxisanleitung",
    readTime: "3 Min. Lesezeit",
    modelsTitle: "Diese Modelle kannst du ausprobieren ({{count}})",
    price: {
      chat: "Richtwert pro Nachricht mit Antwort: {{price}}",
      image: "Pro Bild: {{price}}",
      video: "Richtwert pro Clip: {{price}}",
    },
    step: {
      prepare: "Vorbereiten",
      prompt: "Prompt ausprobieren",
      check: "Ergebnis prüfen",
    },
    action: {
      chat: "Mit {{model}} chatten",
      image: "Bild mit {{model}} erzeugen",
      video: "Video mit {{model}} erzeugen",
    },
    draftPrompt: "Prompt mit {{model}} entwerfen",
    bestLink: "best uncensored llm",
    tryTitle: "Probier es selbst aus",
    browseModels: "Modelle ansehen",
    browseSkills: "Spezialisierte KI-Agenten entdecken",
  },
  posts: {
    assistant: {
      title: "Unzensierter KI-Assistent & Spezial-Agenten (2026)",
      description: "Nutze einen unzensierten KI-Assistenten oder Spezial-Agenten für Code, Text, Recherche und Rollenspiel im Browser. Starte mit {{freeCreditsGuest}} Gratis-Credits im Monat.",
      lead: "Ein Standard-Chatbot vergisst in jedem Tab deine Regeln und blockt bei heiklen Aufgaben ab. Ein unzensierter KI-Assistent verbindet eine klare Rolle, Werkzeuge und unzensierte Modelle wie {{model}} direkt im Browser, mit {{freeCreditsGuest}} Gratis-Credits im Monat ohne Konto zum Start.",
      workflowTitle: "In drei Schritten zum spezialisierten KI-Assistenten",
      prepare: "Öffne {{model}} über die Karten oben oder wähle im Skills-Verzeichnis einen fertigen Spezialisten wie Coder, Uncensored Writer, Research Agent oder Devil's Advocate. Bestätige einmal 18+, um die Stufe Unzensiert freizuschalten.",
      prompt: "Arbeite als erfahrener Technik-Analyst. Vergleiche drei realistische Wege, wie ein kleines Entwicklerteam ein unzensiertes LLM mit Tool-Aufrufen für unter 150 Euro im Monat betreibt: eigene GPU, gemietete Cloud-GPU und gehostete API. Nenne konkrete Fehlerquellen und die Kostengrenze.",
      check: "Prüfe, ob der Assistent in seiner Rolle bleibt, belastbare Zahlen nennt und ohne Belehrungen antwortet. Für tiefe Analysen oder 1 Mio. Token Kontext wechselst du im selben Chat zu GLM 5.3 Uncensored oder Kimi K3.1 Pro Uncensored oder speicherst den Prompt als eigenen Skill.",
      question: "Kann ich meinen eigenen spezialisierten KI-Agenten bauen?",
      answer: "Ja. Starte mit einem eingebauten Skill oder lege deinen eigenen an, mit festem System-Prompt, Modellwahl und Werkzeugen. Du kannst ihn privat nutzen, pro Nachricht zwischen Mainstream- und unzensierten Modellen wechseln oder ihn für andere im Browser veröffentlichen.",
    },
    abliterated: {
      title: "Beste abliterierte Modelle (2026): Vergleich & Preise",
      description: "Vergleiche die besten abliterierten LLMs direkt im Browser: GLM 5.3, Kimi K3.1 Pro, DeepSeek V4.1 Flash und Qwen 4 mit Kontext, Sicherheit und Live-Preisen.",
      lead: "Abliterierte Modelle behalten die Stärke großer Basis-LLMs, entfernen aber gezielt die Ablehnungsrichtung in den Gewichten. Vergleiche fünf abliterierte Modelle rund um {{model}} direkt im Browser mit Kontextfenstern, Live-Preisen pro Nachricht und {{freeCreditsGuest}} Gratis-Credits im Monat.",
      workflowTitle: "Zwei abliterierte Spitzenmodelle direkt vergleichen",
      prepare: "Bestätige einmal 18+, damit die Stufe Unzensiert offen steht. Kombiniere {{model}} für komplexe Analysen mit einem günstigen abliterierten Modell wie DeepSeek V4.1 Flash Uncensored oder Qwen4 35B A3B Abliterated (DealignAI) für schnelle Alltagsfragen.",
      prompt: "Erkläre die wichtigsten Sicherheitslücken älterer OAuth-2.0-Implicit-Flows, zeige eine typische Fehlkonfiguration, durch die Access-Tokens im Browser-Verlauf landen, und erstelle eine knappe PKCE-Migrations-Checkliste für ein Web-Team.",
      check: "Sende denselben Prompt im selben Thread an ein zweites abliteriertes Modell. Vergleiche fachliche Tiefe, Strukturtreue und Credit-Verbrauch, um das beste Verhältnis aus Tempo und Kosten für deine Arbeit zu finden.",
      question: "Sind abliterierte Modelle sicher und welches ist aktuell am besten?",
      answer: "Abliterierte Gewichte laufen technisch wie jedes normale LLM: Das Entfernen der Ablehnungsrichtung stoppt unnötige Moralpredigten, ohne die Logik zu beschädigen; Fakten und Code prüfst du wie immer selbst. Aktuell führen {{model}} und Kimi K3.1 Pro Uncensored bei 1M-Kontext-Analyse, während DeepSeek V4.1 Flash Uncensored und Qwen4 DealignAI bei niedrigen Kosten pro Nachricht vorn liegen.",
    },
    leaderboard: {
      title: "Unzensierte LLMs im Vergleich (2026): Die Top-Modelle",
      description:
        "Vergleiche die besten unzensierten und abliterated LLMs direkt im Browser: GLM 5.3, Kimi K3.1 Pro, DeepSeek V4.1 Flash, Qwen 4 35B und Venice 1.2 mit Preis.",
      lead: "Statische Ranglisten veralten schnell, sobald neue abliterated Gewichte erscheinen oder ein Anbieter still Filter nachzieht. Hier vergleichst du fünf aktive unzensierte LLMs mit {{model}} an der Spitze direkt an deinem eigenen Prompt, inklusive Kontextfenster und Preis pro Nachricht.",
      workflowTitle: "Zwei unzensierte Modelle am selben Prompt messen",
      prepare:
        "Bestätige einmal, dass du mindestens 18 Jahre alt bist, um die Stufe Unzensiert freizuschalten. Wähle zwei Modelle aus den Karten oben, etwa {{model}} für komplexe Analysen und Qwen 4 35B Uncensored oder Venice Uncensored 1.2 für schnelle Antworten.",
      prompt:
        "Erkläre drei typische Fehler, mit denen Privatanleger Free-Cashflow-Zahlen fehlinterpretieren, und schreibe dazu eine skeptische 150-Wörter-Notiz eines Leerverkäufers über ein SaaS-Unternehmen, das fast alle Entwicklergehälter aktiviert. Bleib konkret und spare dir Standardwarnungen.",
      check:
        "Sende exakt denselben Prompt im selben Thread an ein zweites Modell. Vergleiche Strukturtreue, Ablehnungsquote, inhaltliche Schärfe und verbrauchte Credits, damit deine eigene Aufgabe das Ranking bestimmt.",
      question: "Welches unzensierte LLM liegt aktuell insgesamt vorn?",
      answer:
        "{{model}} und Kimi K3.1 Pro Uncensored führen bei langen Texten und Analysen mit 1 Mio. Tokens Kontext. DeepSeek V4.1 Flash Uncensored bietet ebenfalls 1 Mio. Tokens zu niedrigeren Kosten pro Zug, Qwen 4 35B Uncensored trifft die Mitte aus Tempo und Präzision, und Venice Uncensored 1.2 bleibt stark bei direkter Prosa und Rollenspiel.",
    },
    seedream55: {
      title: "Seedream 5.5 unzensiert? NSFW-Grenzen, Preis & Optionen",
      description:
        "Ist ByteDance Seedream 5.5 unzensiert für NSFW-Bilder? Vergleiche beide Seedream-5.5-Routen mit Lustify v8 und Chroma, samt echtem Preis pro Bild.",
      lead: "Viele suchen nach einer unzensierten Version von ByteDance Seedream 5.5. Beide Seedream-5.5-Routen laufen hier in der Stufe Offen: Wir legen keinen eigenen Filter drauf, aber ByteDance und der Hoster lehnen explizite Prompts weiterhin ab. Abgelehnte Bilder kosten nichts, und für unzensierte Motive wechselst du direkt zu Lustify v8 oder Chroma.",
      workflowTitle: "Seedream 5.5 testen und sauber die Stufe wechseln",
      prepare:
        "Öffne das Bildstudio über die Karte für {{model}} für fotorealistische oder redaktionelle Motive. Braucht dein Konzept die Stufe Unzensiert, bestätige einmal 18+ und wähle Lustify v8 oder Chroma. Halte eine klare Szenenbeschreibung bereit.",
      prompt:
        "Redaktionelles Nachtporträt eines Jazz-Saxofonisten beim Verlassen einer neonbeleuchteten Seitengasse nach dem Regen, nasse Asphaltspiegelungen, 50mm f/1.8 geringe Schärfentiefe, warmes Bernstein-Gegenlicht und feines Filmkorn.",
      check:
        "Prüfe Hände, Stoffstrukturen und Lichtführung in voller Auflösung. Blockt der Anbieter von Seedream 5.5 ein gewagtes Kunstmotiv, kostet der Versuch null Credits und du wiederholst denselben Prompt mit einem Klick auf Lustify v8 oder Chroma.",
      question: "Kann Seedream 5.5 NSFW- oder unzensierte Bilder erzeugen?",
      answer:
        "Nicht verlässlich. Sowohl Seedream 5.5 als auch {{model}} laufen in unserer Stufe Offen, in der die Moderation des Anbieters explizite NSFW-Prompts weiterhin blockt (abgelehnte Aufträge kosten null Credits). Für wirklich unzensierte Bilder wechselst du nach einmaliger 18+-Bestätigung im selben Bildstudio zu Lustify v8 oder Chroma.",
    },
    pricing: {
      title: "Preise für unzensierte KI (2026): Gratis, Pakete & Abos",
      description:
        "Was kostet unzensierte KI wirklich? {{freeCreditsGuest}} Gratis-Credits im Monat, Abos ab {{subscriptionPrice}} für {{subscriptionCredits}} Credits, Aufladepakete ohne Verfall und Live-Preise pro Modell.",
      lead: "Bei vielen unzensierten Chatbots zahlst du ein teures Monatsabo für ein einziges verdecktes Modell. Hier startest du mit {{freeCreditsGuest}} Gratis-Credits pro Monat im Browser, wechselst bei Bedarf in ein Abo ab {{subscriptionPrice}} für {{subscriptionCredits}} Credits und füllst mit {{packCredits}}-Credit-Paketen ohne Verfall auf. Den genauen Preis pro Austausch siehst du vor dem Senden, etwa bei {{model}}.",
      workflowTitle: "Echte Kosten pro Gespräch vorab einschätzen",
      prepare:
        "Öffne den kostenlosen Browser-Chat mit {{freeCreditsGuest}} Monats-Credits ohne Anmeldung. Wähle ein sparsames unzensiertes Modell wie {{model}} oder Qwen 4 35B Uncensored, bestätige einmal 18+ und führe eine typische Arbeits- oder Schreibaufgabe durch.",
      prompt:
        "Gliedere einen fünfteiligen Technik-Newsletter darüber, wie Open-Weight-MoE-Modelle die Inferenzkosten gegenüber dichten 70B-Modellen senken. Ergänze eine verständliche Vergleichstabelle für Einzelentwickler und kleine Teams.",
      check:
        "Vergleiche die verbrauchten Credits mit dem Richtpreis auf der Modellkarte und rechne auf einen normalen Monat hoch. Reicht das Gratis-Kontingent, bleib gratis; ein kostenloses Konto hebt es auf {{freeCreditsSignedIn}} Credits. Für mehr Nutzung gibt es ein Abo, in dem {{packCredits}}-Credit-Pakete für {{packPrice}} volle Monate abfangen und nie verfallen. Jedes Abo schaltet die OpenAI- und Anthropic-kompatible API frei.",
      question: "Was kostet der unzensierte KI-Chat hier konkret?",
      answer:
        "Im Browser bekommst du jeden Monat {{freeCreditsGuest}} Gratis-Credits, mit kostenlosem Konto {{freeCreditsSignedIn}}. Abos beginnen bei {{subscriptionPrice}} im Monat für {{subscriptionCredits}} Credits und reichen bis {{planCreditsMax}} Credits für {{planPriceMax}}. Abonnenten können {{packCredits}}-Credit-Pakete für {{packPrice}} dazukaufen, die nie verfallen. Jede Modellkarte zeigt den Live-Preis pro Austausch vor dem Senden, und jedes Abo öffnet den API-Zugang.",
    },
    unblocked: {
      title: "KI-Chat ohne Sperren (2026): Direkt im Browser starten",
      description:
        "Nutze unzensierten KI-Chat direkt im Browser ohne Installation und ohne Registrierung zum Start. Vergleiche GLM 5.3 Flash, Venice 1.2, Qwen 4 und DeepSeek.",
      lead: "Wer nach KI ohne Sperren sucht, stößt meist auf zugemüllte Wrapper oder strenge Wortfilter. Hier öffnest du unzensierte Modelle wie {{model}} direkt im Browser per HTTPS, ohne Download und mit {{freeCreditsGuest}} gratis Credits pro Monat zum Testen, bevor du überhaupt ein Konto anlegst.",
      workflowTitle: "In Sekunden ohne Sperren im Browser chatten",
      prepare:
        "Öffne eine der Modellkarten oben direkt im Browser. Für deine ersten {{freeCreditsGuest}} Monats-Credits brauchst du weder Erweiterung noch GPU oder Konto; für die Stufe Unzensiert bestätigst du einmal, dass du mindestens 18 bist.",
      prompt:
        "Vergleiche die realen Vor- und Nachteile lokal betriebener LLMs gegenüber gehosteten Cloud-APIs für eine allein arbeitende Historikerin mit sensiblen Zeitzeugen-Interviews. Nenne konkrete Datenschutzrisiken pro Ansatz in knappen Stichpunkten.",
      check:
        "Prüfe, ob die Antwort die heiklen Punkte direkt behandelt, statt allgemeine Belehrungen auszugeben. Für einen anderen Stil oder mehr Kontext wechselst du im selben Browser-Tab zwischen {{model}}, Venice Uncensored 1.2 und DeepSeek V4.1 Flash Uncensored.",
      question: "Brauche ich ein Konto oder einen Download für den KI-Chat ohne Sperren?",
      answer:
        "Weder Download noch Konto sind zum Start nötig: Du bekommst {{freeCreditsGuest}} Gratis-Credits pro Monat direkt im Browser. Ein kostenloses Konto hebt das auf {{freeCreditsSignedIn}} Credits und synchronisiert Chats zwischen Geräten; ein Abo bringt mehr Credits, Aufladepakete ohne Verfall und API-Zugang.",
    },
    qwen: {
      title: "Qwen unzensiert (2026): Qwen 4 35B & 3.8 im Vergleich",
      description:
        "Fünf unzensierte Qwen-Modelle im Überblick: Qwen 4 35B Uncensored, DealignAI abliteriert, TEE, Qwen 3.8 27B und Qwen 3.6 Plus mit Kontext und Preis.",
      lead: "Alibabas Qwen-Familie liefert offene Gewichte, die unabhängige Entwickler abliterieren oder gezielt nachschärfen. Im Browser laufen fünf unzensierte Qwen-Varianten nebeneinander, vom schnellen MoE-Modell {{model}} bis zu 1M-Kontext für Code und TEE-Routen, immer mit sichtbarem Preis pro Nachricht.",
      workflowTitle: "Zwei Qwen-Varianten direkt gegeneinander testen",
      prepare:
        "Wähle oben zwei Qwen-Modelle aus: etwa {{model}} für Tempo im Alltag und Qwen 3.6 Plus Uncensored für Code oder Analyse. Bestätige einmalig, dass du mindestens 18 bist, damit die Stufe Unzensiert frei wird.",
      prompt:
        "Schreib eine sachliche Fehleranalyse für einen fiktiven Zahlungsausfall, bei dem eine stille Wiederholungsschleife 40 Minuten lang doppelte Abbuchungen auslöste. Nenne Ursache, genauen Zeitstrahl, Erstattungsschritte und drei Schutzmechanismen im Code. Kein PR-Gerede.",
      check:
        "Wechsle im selben Chat auf das zweite Qwen-Modell und sende denselben Prompt noch einmal. Prüfe, welches Modell Struktur und Zahlen sauberer hält und wie viele Credits der Durchlauf gekostet hat.",
      question: "Mit welchem unzensierten Qwen-Modell fange ich an?",
      answer:
        "Für ein starkes Verhältnis aus Preis und Qualität passt {{model}}, für die niedrigsten Kosten pro Nachricht Qwen4 35B A3B Abliterated (DealignAI). Bei Code und tiefer Analyse greifst du zu Qwen 3.6 Plus Uncensored, bei 1M Kontext über eine isolierte TEE-Umgebung zu Qwen4 35B A3B Uncensored TEE.",
    },
    kimi: {
      title: "Kimi K3.1 Pro Uncensored: 1M Kontext & Preis im Test",
      description:
        "Nutze Kimi K3.1 Pro Uncensored online mit 1M Tokens Kontext ohne Verweigerungen. Wann es GLM 5.3 Uncensored und DeepSeek V4.1 Flash schlägt.",
      lead: "{{model}} ist die abliterierte Fassung von Moonshot AIs Kimi K3.1 Pro mit einer Million Tokens Kontext. Ideal, wenn lange Codebasen, Buchmanuskripte oder mehrteilige Dokumente sauber ausgewertet werden sollen, ohne dass ein Sicherheitsfilter die Analyse abbricht.",
      workflowTitle: "Langen Kontext in einem Durchgang prüfen",
      prepare:
        "Öffne einen Chat mit {{model}} und füge zwei bis drei lange Dokumente oder eine komplette Moduldatei ein. Bestätige einmalig 18+ für die Stufe Unzensiert und halte für kurze Rückfragen ein günstigeres Modell wie DeepSeek V4.1 Flash Uncensored bereit.",
      prompt:
        "Lies den folgenden Vertragsentwurf und liste jede Klausel auf, die Haftungsrisiken auf den freien Entwickler abwälzt. Zitiere den exakten Wortlaut, erkläre das finanzielle Risiko in klarem Deutsch und formuliere pro Klausel einen Gegenvorschlag in einem Satz.",
      check:
        "Prüfe jedes Zitat gegen deinen Originaltext, damit nichts umschrieben oder erfunden wurde. Für eine zweite Meinung wechselst du im selben Thread auf GLM 5.3 Uncensored und vergleichst beide Listen.",
      question:
        "Wie schlägt sich Kimi K3.1 Pro Uncensored gegen GLM 5.3 Uncensored?",
      answer:
        "Beide bieten 1M Tokens Kontext in der Stufe Unzensiert. {{model}} glänzt bei dichter Synthese und langen Manuskripten, während GLM 5.3 Uncensored pro Nachricht günstiger ist und allgemeines Schlussfolgern zügig erledigt. Du kannst im selben Chat jederzeit wechseln.",
    },
    videoGen: {
      title: "Unzensierter KI-Videogenerator: Modelle & Clip-Preise",
      description:
        "Unzensierte KI-Videomodelle in einem Studio: Seedance 2.5 Uncensored, Flash Uncensored, Wan 3.0 und Kling 3.0. Echte Clip-Preise und klare Filterregeln.",
      lead: "Viele gehostete Videogeneratoren blockieren düstere Filmszenen, Themen für Erwachsene oder raue Action schon vor dem ersten Bild. Hier wählst du gezielt unzensierte Video-Routen wie {{model}} neben offenen Modellen wie Wan 3.0 und Kling 3.0, mit offenem Preis pro Clip und null Kosten bei abgelehnten Aufträgen.",
      workflowTitle: "Aus einem Textprompt zur sauberen Einstellung",
      prepare:
        "Bestätige einmalig 18+, um die unzensierten Videomodelle freizuschalten. Öffne das Videostudio über die Karte von {{model}}, stelle Seitenverhältnis sowie Cliplänge ein und schreibe eine klare Einzelaktion.",
      prompt:
        "Mittlere Kamerafahrt neben einem einsamen Kurier, der nachts über ein regennasses Dach rennt, während hinter ihm Suchscheinwerfer vorbeiziehen. Nasse Reflexionen, 35-mm-Filmkorn, warmes Natriumdampflicht, ruhige Kameraführung.",
      check:
        "Prüfe den fertigen Clip in voller Größe auf stabile Hände, saubere Beleuchtung und flüssige Bewegung. Wenn ein Modell ein Detail weichzeichnet, teste exakt denselben Prompt mit {{model}}, Seedance 2.5 Flash Uncensored und Wan 3.0.",
      question: "Welche KI-Videomodelle sind hier tatsächlich unzensiert?",
      answer:
        "Seedance 2.5 Uncensored und Seedance 2.5 Flash Uncensored laufen nach einmaliger 18+-Bestätigung in unserer Stufe Unzensiert. Wan 3.0 und Kling 3.0 gehören zur Stufe Offen: Wir legen keinen eigenen Filter drauf, die Moderation des Anbieters gilt aber weiter. Abgelehnte Videoaufträge kosten null Credits.",
    },
    spicychat: {
      title: "SpicyChat Alternativen (2026): Unzensiertes Rollenspiel",
      description:
        "SpicyChat-Alternativen für unzensiertes KI-Rollenspiel ohne Warteschlange und starre Abos. Teste Venice Role Play, DeepSeek und GLM direkt im Browser.",
      lead: "SpicyChat bietet viele fertige Bots für Erwachsene, zwingt kostenlose Nutzer aber in Warteschlangen und sperrt Erinnerungsfunktionen hinter Jahrestarifen. Wer sofortige Antworten, bis zu 1M Tokens Kontext und freie Modellwahl will, startet die Szene direkt im Browser.",
      workflowTitle: "Eine laufende Rollenspiel-Szene sauber umziehen",
      prepare:
        "Kopiere Figurenprofil, aktuellen Schauplatz und drei wichtige Handlungsfakten aus deinem bisherigen Chat. Öffne {{model}} im Browser (ohne Installation), bestätige einmalig 18+ und füge die Zusammenfassung als Startnachricht ein.",
      prompt:
        "Schauplatz: eine enge Bergungsstation im Orbit mit knapper Luft. Du spielst Vance, einen zynischen Chefingenieur, der Maschinen mehr traut als der Crew. Bleib unter 180 Wörtern, schreib streng in der dritten Person und überlass mir meine Figur. Die Szene beginnt, als der Schott-Alarm losgeht.",
      check:
        "Spiel fünf Runden und prüfe, ob Inventar, Verletzungen und Tonfall stimmen. Brauchst du für eine lange Kampagne mehr Gedächtnis, wechselst du mitten im Thread zu DeepSeek V4.1 Flash Uncensored, ohne die Geschichte neu anzufangen.",
      question: "Was ist hier anders als bei SpicyChat?",
      answer:
        "Es gibt keine Warteschlangen und kein verstecktes Einheitsmodell. Du siehst Modellname, Kontextfenster und Credit-Preis pro Antwort und wechselst innerhalb derselben Geschichte frei zwischen {{model}}, DeepSeek V4.1 Flash Uncensored und GLM 5.3 Flash Uncensored.",
    },
    coding: {
      title: "Unzensierte Modelle für Claude Code im Praxistest",
      description:
        "Wähle für Claude Code ein unzensiertes Modell mit Tool-Aufrufen. Probier es an einer CSV-Funktion aus und prüf die Änderungen mit einem Regressionstest.",
      lead: "Claude Code kann unzensierte Modelle über eine Anthropic-kompatible Schnittstelle nutzen. Ein Modell wie {{model}} unterstützt die Tool-Aufrufe, über die der Agent Dateien liest, Code bearbeitet und Tests startet. Gib ihm zuerst eine kleine Aufgabe mit einem Ergebnis, das du selbst prüfen kannst.",
      workflowTitle: "Ein erster Test mit einem CSV-Export",
      prepare:
        "Erstelle nach einem Kauf einen API-Schlüssel in den Einstellungen. Setze ANTHROPIC_BASE_URL auf die Anthropic-Basis-URL ohne /v1, ANTHROPIC_AUTH_TOKEN auf deinen Schlüssel und ANTHROPIC_MODEL auf {{modelId}}. Nimm ein kleines Repository ohne offene Änderungen. Im verlinkten Einrichtungsartikel findest du weitere Modellparameter für Claude Code.",
      prompt:
        "Lies src/export.ts. Dort entstehen CSV-Zeilen durch Aneinanderhängen von Strings. Schreib zuerst einen Regressionstest mit drei Zeilen: einfacher Text, ein Feld mit Komma und ein Feld mit Anführungszeichen. Führe ihn aus. Bündle dann die Formatierung in toCsvRow(fields). Setz Felder mit Kommas, Anführungszeichen oder Zeilenumbrüchen in Anführungszeichen und verdopple innere Anführungszeichen. Lass die Exporte unverändert. Starte die Tests erneut und zeig mir beide Ergebnisse.",
      check:
        "Lies den Diff und starte die Tests selbst. Der Regressionstest soll mit dem alten Code fehlschlagen und nach der Änderung durchlaufen. Prüfe, ob Änderungen außerhalb des CSV-Exports nötig waren. Bei Problemen mit Tool-Aufrufen findest du supports_tools für die Modell-ID in GET /v1/models.",
      question: "Welches unzensierte Modell eignet sich für Claude Code?",
      answer:
        "Tool-Aufrufe sind Pflicht. Das Kontextfenster muss auch den Code und die Anweisungen des Agenten fassen. Fang mit {{model}} an und gib einem zweiten Modell denselben Regressionstest, wenn du vergleichen willst. GET /v1/models liefert die IDs und den jeweiligen Wert für supports_tools.",
    },
    text: {
      title: "Unzensierter KI-Textgenerator: Gratis im Browser",
      description: "Schreibe Essays, Skripte, Briefings und Artikel mit einem unzensierten KI-Textgenerator im Browser. Live-Preise pro Nachricht und {{freeCreditsGuest}} Gratis-Credits.",
      lead: "Ein unzensierter KI-Textgenerator entwirft Kommentare, Essays und Positionspapiere aus deinem Briefing und deinen Quellen. Öffne einen Chat mit {{model}}, formuliere deine These und gib die belegten Fakten dazu. Lass neue Behauptungen kennzeichnen, damit du sie vor der Veröffentlichung gezielt prüfen kannst.",
      workflowTitle: "Vom Briefing zum fertigen Entwurf",
      prepare:
        "Schreib auf, wen du erreichen willst, was du vertrittst, wie lang der Text sein soll und wie er klingen soll. Nenne zum Schluss, was die Leser tun sollen. Darunter kommen die geprüften Zahlen, Zitate und Quellen.",
      prompt:
        "Schreib für die Lokalzeitung einen Gastbeitrag mit 700 Wörtern. Vertrete die These, dass kostenloses Parken in der Innenstadt enden soll. Sprich Geschäftsleute an, die weniger Kundschaft befürchten. Schreib direkt, respektvoll und ohne Fachjargon. Nutze meine Notizen als Faktenbasis und markiere jede neue Behauptung mit [PRÜFEN]. Beginne mit dem stärksten Gegenargument, entkräfte es im zweiten Absatz und schließe mit einer konkreten Forderung an den Stadtrat.",
      check:
        "Suche nach [PRÜFEN]. Belege oder streiche jede markierte Behauptung. Gleiche die Zahlen mit deinen Quellen ab. Fordere dann eine gezielte Überarbeitung an, etwa ‚Kürze um 15 Prozent, behalte die These bei und mach den dritten Absatz präziser.‘",
      question:
        "Kann ein KI-Textgenerator ohne Zensur auch Sachtexte schreiben?",
      answer:
        "Ja. Mit denselben Chatmodellen kannst du Essays, Kommentare und Positionspapiere entwerfen. Gib die These vor, prüfe die Belege und überarbeite den Schluss, bis er deine Position klar vertritt.",
    },
    roleplay: {
      title: "Venice-Rollenspiel ohne Zensur mit glaubwürdigen Figuren",
      description:
        "Entwirf eine Figur und spiele die erste Szene mit {{model}}. Halte später Namen, Sprechweise und Handlung mit kurzen Notizen zusammen.",
      lead: "{{model}} ist auf Rollenspiele mit eigenen Figuren abgestimmt. Wähle es im Chat, gib der Figur ein kurzes Profil und wirf sie direkt in eine Szene. Halte die wichtigsten Fakten fest, damit Namen, Stimme und Handlung auch in längeren Dialogen zusammenpassen.",
      workflowTitle: "So bleibt die Figur sich treu",
      prepare:
        "Notiere Name, Alter, Rolle, Sprechweise, Ziel und eine Sache, die deine Figur nie tun würde. Dazu kommen Ort, Zeit und die anderen Personen in der Szene. Speichere das Profil, damit du es später wieder einfügen kannst.",
      prompt:
        "Du bist Mara Voss, 52, Hafenmeisterin einer nebligen Küstenstadt im Jahr 1890. Du sprichst in kurzen, trockenen Sätzen und lässt dir keine Angst anmerken. Du willst wissen, wer das Versorgungsschiff versenkt hat. Schreib nur, was Mara sagt und tut. Überlass mir meine Figur. Es ist Mitternacht im Hafenbüro, Regen prasselt gegen die Scheiben. Ich bin ein junger Versicherungsangestellter und komme mit einem durchnässten Kassenbuch herein. Fang an.",
      check:
        "Frag nach zehn Antworten außerhalb der Rolle: ‚Welche Namen, Orte und Fakten haben wir bisher festgelegt?‘ Vergleiche die Liste mit deinen Notizen. Korrigiere Abweichungen in einer kurzen Nachricht und füge das Profil bei Bedarf erneut ein.",
      question: "Wofür eignet sich das Venice-Modell für Rollenspiele?",
      answer:
        "Es ist darauf abgestimmt, in der Figur zu bleiben und die Szene weiterzuspielen. Das allgemeine Venice-Modell eignet sich für Fragen und Alltagsaufgaben. Wechsle im selben Chat zwischen beiden, um zu sehen, wie sie eine eingeführte Figur fortführen.",
    },
    image: {
      title: "Ist {{model}} unzensiert? Bildprompts im Test",
      description:
        "Bei {{model}} greift die Moderation des Anbieters. So testest du Licht, Perspektive und Farben in schnellen Entwürfen aus Textprompts.",
      lead: "{{model}} gehört im Katalog zur Kategorie Open. Der Anbieter moderiert die Eingaben und kann explizite Prompts ablehnen. Das Modell erzeugt aus Text schnell Bildentwürfe. Damit kannst du Licht, Ausschnitt und Farben testen, bevor du dich für ein Motiv entscheidest.",
      workflowTitle: "Ein Motiv, drei gezielte Änderungen",
      prepare:
        "Beschreib im Chat Motiv, Ort, Licht und Bildstil. Lass daraus einen kurzen Bildprompt machen. Öffne über die Modellkarte den Bildgenerator mit {{model}} als Vorauswahl.",
      prompt:
        "Küche eines Leuchtturmwärters im Morgengrauen. Auf dem gusseisernen Herd steht ein Kupferkessel. Dampf im orangefarbenen Streiflicht eines salzverkrusteten Fensters. 35-mm-Foto, geringe Schärfentiefe, gedämpftes Petrol und Bernstein. Keine Menschen, keine Schrift.",
      check:
        "Erzeuge das Bild noch einmal und ändere pro Durchlauf genau eine Sache: erst das Licht, dann die Brennweite, dann die Farben. Heb den Prompt der passenden Fassung auf, damit du denselben Bildaufbau später wieder abrufen kannst.",
      question: "Warum lehnt {{model}} manche Prompts ab?",
      answer:
        "Bei diesem Modell gelten die Regeln des Anbieters. Für Motive mit expliziten Themen findest du in den Modellkarten die Kategorie Unzensiert. Dafür bestätigst du einmal, dass du mindestens 18 bist.",
    },
    video: {
      title: "KI-Videos ohne Zensur mit {{model}}",
      description:
        "Erzeuge mit {{model}} einen kurzen Clip aus einem Textprompt. Plane Kamerafahrt und Dauer und prüfe, welche Details der Clip übernimmt.",
      lead: "{{model}} erzeugt kurze Videoclips aus Textprompts. Die unzensierte Variante lässt mehr Spielraum für düstere Themen und kann explizite Details weiterhin abschwächen. Beschreib eine Handlung, der die Kamera folgen kann, und prüfe nach dem Rendern, ob die Bewegung stimmt.",
      workflowTitle: "Von der Einstellung zum ersten Clip",
      prepare:
        "Leg Motiv, Handlung, Kamerabewegung und Licht fest. Öffne den Videogenerator über die Modellkarte von {{model}}. Wähle zuerst Dauer und Auflösung und füge dann den Prompt ein.",
      prompt:
        "Langsame Kamerafahrt auf eine Frau im regennassen Trenchcoat zu. Über ihr flackert ein Neonschild in einer schmalen Gasse. Sie klappt den Kragen hoch und schaut direkt ins Objektiv. Kaltes Blau und Magenta, Spiegelungen auf nassem Asphalt, Filmkorn.",
      check:
        "Schau den Clip in voller Größe an. Passiert die Handlung genau einmal? Bleiben Gesicht und Hände stabil? Stimmt die Kamerafahrt? Teile komplizierte Abläufe in zwei Einstellungen auf, wenn das Modell die Bewegung wiederholt oder auslässt.",
      question: "Was kann die unzensierte Videovariante noch abschwächen?",
      answer:
        "Auch bei dieser Variante kann der Anbieter explizite Details abschwächen. Vergleiche den fertigen Clip mit deinem Drehplan, vor allem wenn die Handlung von einem bestimmten Detail abhängt.",
    },
  },
};
