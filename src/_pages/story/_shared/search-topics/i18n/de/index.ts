import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  related: "Passende Ratgeber und Vergleiche",
  topics: {
    home: {
      title: "Unzensierter KI-Chat mit freier Modellwahl | {{appName}}",
      description:
        "Starte einen unzensierten KI-Chat direkt im Browser mit Gratis-Guthaben. Wähle dein Modell selbst. Der Inkognito-Verlauf bleibt auf diesem Gerät.",
      heading: "Wie starte ich einen unzensierten Chat?",
      answer:
        "Öffne einen Inkognito-Chat und wähle ein unzensiertes Modell aus. Bestätige einmalig, dass du mindestens 18 bist. Dein kostenloses Gastguthaben kannst du sofort nutzen.",
      link: "Zum unzensierten KI-Chat",
    },
    guest: {
      title: "Unzensierter KI-Chat ohne Konto: Gratis-Credits",
      description:
        "Starte sofort im Browser mit unzensierten KI-Modellen, ganz ohne E-Mail oder Karte. Mit monatlichem Gastguthaben und lokalem Inkognito-Verlauf im Browser.",
      heading: "Was passiert, wenn mein Gastguthaben aufgebraucht ist?",
      answer:
        "Dein Gastguthaben füllt sich jeden Monat neu auf. Du kannst darauf warten oder ein kostenloses Konto anlegen und bekommst zusätzliche Credits. Der Inkognito-Verlauf bleibt in diesem Browser.",
      link: "Ohne Anmeldung chatten",
    },
    api: {
      title: "API für unzensierte LLMs mit OpenAI- und Anthropic-SDKs",
      description:
        "Binde unzensierte LLMs mit deinem OpenAI- oder Anthropic-SDK ein. Mit Modell-IDs, Tokenpreisen, Beispielaufruf und Infos zur API-Freischaltung.",
      heading: "Wie sende ich die erste API-Anfrage?",
      answer:
        "Ein Kauf schaltet den API-Zugang frei. Erstelle dann einen Schlüssel, trage die unten genannte Adresse in dein SDK ein und verwende eine ID aus der Tabelle. Für unzensierte Modelle bestätigst du einmalig, dass du mindestens 18 bist.",
      link: "Unzensierte Modelle per API aufrufen",
    },
    platforms: {
      title: "Unzensierte KI-Plattformen 2026: Preise & API",
      description:
        "14 unzensierte KI-Plattformen im direkten Vergleich: Venice, NanoGPT, OpenRouter, Janitor AI, lokale Tools und {{appName}}. Echte Preise, Filter und API.",
      heading: "Welche Plattform passt zu meinem Vorhaben?",
      answer:
        "Zum schnellen Testen im Browser wählst du einen Anbieter mit kostenlosem Gastguthaben. Für eigene Apps zählen Modell-IDs, Abrechnung und API-Unterstützung. Wer komplett lokal bleiben will, lädt offene Gewichte in Ollama oder LM Studio.",
      link: "Unzensierte KI-Plattformen vergleichen",
    },
    gpt5: {
      title: "{{lab}} {{model}}: Daten und Gratis-Chat mit {{successor}}",
      description:
        "Technische Daten von {{lab}} {{model}} und gratis chatten mit {{successor}}, das bei {{appName}} alle {{model}}-Anfragen übernimmt. Unzensierte Modelle gleich daneben.",
      heading: "Kann ich das ursprüngliche GPT-5 noch auswählen?",
      answer:
        "Nein. GPT-5 ist bei {{appName}} ausgemustert: Chats und API-Aufrufe mit GPT-5 laufen über den oben genannten Nachfolger. Die Originaldaten bleiben hier zum Nachschlagen. Unzensierte Modelle findest du in der Modellauswahl.",
      link: "GPT-5 und seinen Nachfolger ansehen",
    },
    lustify: {
      title: "Lustify v8 online: Unzensierte Bilder direkt im Browser",
      description:
        "Lustify v8 online ohne eigene GPU: unzensierte Bilder aus Text im Browser, Preis pro Bild sichtbar, Gratis-Credits zum Start. Ohne Installation und Konto.",
      heading: "Welche Eingabe braucht Lustify v8?",
      answer:
        "Beschreibe Motiv, Licht und Bildausschnitt in einem Textprompt. Lustify v8 erzeugt pro Anfrage ein Bild. Wenn du ein vorhandenes Foto bearbeiten willst, wähle ein Bildbearbeitungsmodell.",
      link: "Lustify v8 und den Bildpreis ansehen",
    },
    venice: {
      title: "Venice Uncensored 1.2: Chat, API-ID und Preis",
      description:
        "Teste Venice Uncensored 1.2 im Chat. Hier stehen der aktuelle Preis, das Kontextfenster, die API-ID und die Unterschiede zur separaten Rollenspielversion.",
      heading: "Welche Venice-Version passt zu mir?",
      answer:
        "Venice Uncensored 1.2 eignet sich für normale Gespräche und Entwürfe. Für längere Dialoge in einer festen Rolle greifst du zur separaten Role-Play-Version. Die passende API-ID steht in den Modelldaten.",
      link: "Modelldaten zu Venice Uncensored 1.2",
    },
    deepseek: {
      title: "DeepSeek R1 oder V4 Pro? Preis und Kontext im Vergleich",
      description:
        "Vergleiche DeepSeek R1 und V4 Pro bei Preis, Kontext und Schlussfolgern. Sieh, was R1 bei {{appName}} ersetzt und wo es unzensiertes DeepSeek gibt.",
      heading: "Kann ich DeepSeek R1 noch nutzen?",
      answer:
        "R1 ist bei {{appName}} ausgemustert: Chats und API-Aufrufe mit R1 laufen jetzt über DeepSeek V4.1 Flash. Für lange Denkaufgaben nimmst du V4 Pro mit 1 Mio. Tokens Kontext statt 164.000 bei R1. Unzensierte Antworten liefert DeepSeek V4.1 Flash Uncensored.",
      link: "DeepSeek R1 mit V4 Pro vergleichen",
    },
    wan30: {
      title: "Ist Wan 3.0 unzensiert? Grenzen und Preis pro Clip",
      description:
        "Wan 3.0 von Alibaba macht aus Text oder einem Bild ein Video mit Ton, bis zu 30 Sekunden. Welche Filter bei {{appName}} greifen und was ein Clip kostet.",
      heading: "Ist Wan 3.0 unzensiert?",
      answer:
        "Bei {{appName}} nicht. Wan 3.0 läuft in der Stufe Offen: Wir legen keinen eigenen Filter drauf, der Hoster moderiert aber weiter, und abgelehnte Aufträge kosten nichts. Für unzensierte Videos wechselst du bei {{appName}} zu Seedance 2.5 Uncensored oder Seedance 2.5 Flash Uncensored, für Bilder zu Lustify v8 oder Chroma.",
      link: "Wan 3.0: Filter und Preis pro Clip",
    },
    seedance25: {
      title: "Seedance 2.5 Flash unzensiert? Filter und Grenzen im Test",
      description:
        "Seedance 2.5 Flash erstellt Videos mit Ton bis 30 Sekunden. Vergleiche die Stufe Offen mit Seedance 2.5 Uncensored und Flash Uncensored bei {{appName}}.",
      heading: "Ist Seedance 2.5 Flash unzensiert?",
      answer:
        "Das normale Seedance 2.5 Flash läuft in der Stufe Offen: Die Moderation des Anbieters greift weiter, abgelehnte Aufträge kosten nichts. Für unzensierte Videos wählst du bei {{appName}} nach einmaliger 18+-Bestätigung Seedance 2.5 Uncensored oder Seedance 2.5 Flash Uncensored.",
      link: "Seedance 2.5 Flash: Filter und Preis",
    },
    seedream45: {
      title: "Seedream 4.5: NSFW-Grenzen, Bildpreis, Bearbeitung",
      description:
        "Seedream 4.5 von ByteDance erzeugt und bearbeitet Bilder aus Text und Referenzfotos. Sieh dir die NSFW-Grenzen, den Bildpreis und unzensierte Optionen an.",
      heading: "Kann Seedream 4.5 NSFW-Bilder erzeugen?",
      answer:
        "Nicht verlässlich. Seedream 4.5 steht in unserer Stufe Offen: leichte Filter, und ByteDance wie auch der Hoster behalten ihre eigenen Inhaltsregeln, explizite Prompts können also schon dort abgelehnt werden. Wir legen keinen Filter obendrauf. Für explizite Bilder wechselst du zu Lustify v8 oder Chroma in der Stufe Unzensiert. Seedream 5.5 ist die neuere Version dieses Modells.",
      link: "Seedream 4.5: NSFW-Grenzen und Preis",
    },
    liberty: {
      title: "FreedomGPT Liberty online nutzen, ganz ohne App",
      description:
        "Chatte mit FreedomGPT Liberty im Browser, ohne FreedomGPT-App und ohne Konto. Vergleiche es im selben Chat mit anderen unzensierten Modellen, samt Preis.",
      heading: "Ist das die FreedomGPT-App?",
      answer:
        "Nein. {{appName}} betreibt Liberty, das Hausmodell von FreedomGPT, über die API von FreedomGPT. Du chattest also im Browser, ohne FreedomGPT-App und ohne FreedomGPT-Konto. Auf welchem Modell Liberty aufbaut, verrät FreedomGPT nicht. Es steht in unserer Stufe Unzensiert: Einmal bestätigen, dass du mindestens 18 bist, dann prüfst du seine Antworten im selben Thread gegen andere unzensierte Modelle.",
      link: "FreedomGPT Liberty im Browser",
    },
    arya: {
      title: "Gab AI Arya: Online-Chat, API-ID und Preis",
      description:
        "Chatte mit Gab AI Arya im Browser oder rufe es per API als gab-ai-arya auf. Prüfe seine Antworten im selben Thread gegen UncensoredLM und Mainstream-Modelle.",
      heading: "Kann ich Arya per API nutzen?",
      answer:
        "Ja. Gabs eigene API setzt ein aktives Plus-Abo voraus. Bei {{appName}} öffnet jeder Kauf die OpenAI-kompatible API, und Arya antwortet dort unter der Modell-ID gab-ai-arya, bereitgestellt über Gabs eigene API. Im Browser bestätigst du einmal, dass du mindestens 18 bist, und fragst Arya im selben Chat neben anderen Modellen.",
      link: "Gab AI Arya: Chat und API",
    },
    fable52: {
      title: "Claude Fable 5.2: Daten, Preis und API-ID",
      description:
        "Claude Fable 5.2 ist Anthropics Spitzenmodell fürs Schlussfolgern mit 1M Tokens Kontext. Preis pro Nachricht, Eingaben und API-ID, dann direkt online chatten.",
      heading: "Was ist Claude Fable 5.2?",
      answer:
        "Anthropics Spitzenmodell fürs Schlussfolgern, gebaut für tiefe Synthese und Planung über viele Schritte. Bei {{appName}} ersetzt es Fable 5.1: Chats und API-Aufrufe, die Fable 5.1 oder Fable 5 nennen, laufen auf 5.2. Es liest Text und Bilder, ruft Tools auf und hält 1M Tokens Kontext. Die API-ID lautet claude-fable-5.2. Anthropics Filter bleiben aktiv; für Antworten ohne sie wählst du ein unzensiertes Modell.",
      link: "Claude Fable 5.2: Daten und Preis",
    },
    deepseekR1: {
      title: "DeepSeek R1: Daten, Nachfolger und Online-Chat",
      description:
        "DeepSeek R1 ist das offene Reasoning-Modell vom Januar 2025. Daten, welches Modell R1-Anfragen bei {{appName}} heute beantwortet und wann V4 Pro passt.",
      heading: "Was ist DeepSeek R1, und was hat es abgelöst?",
      answer:
        "DeepSeeks offenes Reasoning-Modell vom Januar 2025: 671B Parameter, 164K Tokens Kontext, nur Text. Bei {{appName}} ist es ein Altmodell: Chats und API-Aufrufe, die R1 nennen, laufen auf DeepSeek V4.1 Flash, der günstigen Wahl für den Alltag. Für langes Schlussfolgern nimmst du DeepSeek V4 Pro mit 1M Tokens Kontext. Für Antworten ohne Verweigerung wählst du DeepSeek V4.1 Flash Uncensored.",
      link: "DeepSeek R1: Daten und Nachfolger",
    },
    deepseekV4Pro: {
      title: "DeepSeek V4 Pro online: 1M Kontext, API-ID deepseek-v4-pro",
      description:
        "Chatte online mit DeepSeek V4 Pro oder rufe es als deepseek-v4-pro auf: 1,6T-Parameter-MoE, 1M Tokens Kontext, Tools. DeepSeeks aktuelles Pro-Modell.",
      heading: "Gibt es ein DeepSeek V4.1 Pro oder ein unzensiertes V4 Pro?",
      answer:
        "Beides nein. V4 Pro ist DeepSeeks aktuelles Pro-Modell: ein Mixture-of-Experts mit 1,6T Parametern, MIT-lizenziert, 1M Tokens Kontext, Tool-Aufrufe, nur Text. Es steht in unserer Stufe Offen: Wir filtern nichts zusätzlich, DeepSeeks Training prägt manche Antworten aber weiterhin. Eine unzensierte Fassung von V4 Pro gibt es nicht; für Antworten ohne Verweigerung nimmst du DeepSeek V4.1 Flash Uncensored.",
      link: "DeepSeek V4 Pro: 1M Kontext und API",
    },
    deepseekFlashUncensored: {
      title: "DeepSeek V4.1 Flash Uncensored: abliteriert, online",
      description:
        "Chatte online mit DeepSeek V4.1 Flash Uncensored: abliteriertes DeepSeek mit 1M Kontext, Bildeingabe und der API-ID venice-deepseek-v4.1-flash-uncensored.",
      heading: "Was ist DeepSeek V4.1 Flash Uncensored?",
      answer:
        "Die abliterierte Fassung von DeepSeek V4.1 Flash von Venice.ai: das Mainstream-Modell, leicht verändert, damit es nicht mehr ausweicht. Training und Weltbild bleiben gleich, DeepSeeks Sichtweise prägt politische Antworten weiterhin. Es liest Bilder, ruft Tools auf und hält 1M Tokens Kontext. API-ID: venice-deepseek-v4.1-flash-uncensored. Du bestätigst einmal, dass du mindestens 18 bist. Günstiger unzensiert geht es mit GLM 5.3 Flash Uncensored.",
      link: "DeepSeek V4.1 Flash Uncensored im Browser",
    },
    glmFlashUncensored: {
      title: "GLM 5.3 Flash Uncensored: abliteriertes GLM, Chat und API",
      description:
        "GLM 5.3 Flash Uncensored ist Z.AIs GLM ohne Verweigerungen: 320B-MoE, 1M Kontext, liest Bilder, ruft Tools auf. Online chatten oder per API nutzen.",
      heading: "Was ist GLM 5.3 Flash Uncensored?",
      answer:
        "Z.AIs GLM 5.3 Flash, abliteriert: Die Verweigerungen sind entfernt, Training und Weltbild bleiben, auch bei Politik. Ein Mixture-of-Experts mit 320B Parametern, der Bilder liest, Tools aufruft und 1M Tokens Kontext hält, bereitgestellt über Venice.ai, NanoGPT und weitere Hoster. API-ID: glm-5.3-flash-uncensored. Du bestätigst einmal, dass du mindestens 18 bist. Für das härteste Schlussfolgern steigst du auf GLM 5.3 Uncensored um.",
      link: "GLM 5.3 Flash Uncensored: Chat und API",
    },
  },
};
