import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  meta: {
    title: "Venice Uncensored 1.2: Online-Chat, API-ID & Preis",
    description: "Teste Venice Uncensored 1.2 online ohne Ablehnungen: genaue Chat- und API-Modell-IDs, Live-Preis pro Nachricht, Grenzen und wann Role Play besser passt.",
    category: "Modell-Ratgeber",
    imageAlt:
      "Venice Uncensored 1.2 und Venice Role Play Uncensored mit ihren Modell-IDs",
    keywords:
      "Venice Uncensored 1.2, venice-uncensored-1-2, Venice Uncensored Modell-ID, Venice Uncensored API, Venice Role Play Uncensored, venice-uncensored-role-play, Dolphin Mistral 24B Venice Edition, unzensiertes Venice-Modell, unzensierter KI-Chat, {{appName}}",
  },
  hero: {
    backToBlog: "Zurück zum Blog",
    category: "Modell-Ratgeber",
    readTime: "6 Min. Lesezeit",
    title: "Venice Uncensored 1.2: richtige ID, richtiger Einsatz",
    subtitle:
      "Ein unzensiertes Modell, zwei IDs, eine Role-Play-Variante. Was du aufrufst, wann du wechselst und ein Test zum Wiederholen. Ab {{generalPrice}} pro Nachricht.",
  },
  intro: {
    lead: "Venice Uncensored 1.2 ist ein unzensiertes 24B-Chatmodell von Venice.ai. Es beantwortet, was Mainstream-Modelle abblocken, und sein Name hängt davon ab, wo du es aufrufst.",
    p2: "Wer danach sucht, will meist drei Dinge wissen: Welche Modell-ID stimmt, was kann das Modell, und passt die Role-Play-Variante besser? Dieser Ratgeber beantwortet alle drei mit den Angaben von Venice und unserem Live-Katalog. Danach folgt ein Ablauf, den du im Chat und per API auf {{appName}} wiederholen kannst.",
  },
  ids: {
    title: "Welche Modell-ID hat Venice Uncensored 1.2?",
    intro:
      "Dasselbe Modell trägt auf jeder Plattform eine andere ID. Nimm die, die zum Endpunkt passt, den du ansprichst.",
    colModel: "Modell",
    colVenice: "Venice-API",
    colOurs: "{{appName}} Chat und API",
    general: "Venice Uncensored 1.2",
    roleplay: "Venice Role Play Uncensored",
    none: "Nicht verfügbar",
    why: "Venice schreibt die Versionsnummer in die ID. Auf {{appName}} trägt die ID {{generalId}} keine Versionsnummer. Welche Version gerade läuft, zeigt der Modellname in der Auswahl und auf der Modellseite.",
    callout:
      "Kopiere die ID von der Plattform, an die du die Anfrage schickst. Eine Venice-ID an eine andere API oder unsere ID an Venice endet mit dem Fehler „Modell nicht gefunden“.",
  },
  specs: {
    title: "Was es kann, in Zahlen",
    intro:
      "Unser Katalog, live. Danach das, was Venice selbst zum Modell veröffentlicht.",
    colModel: "Modell",
    colId: "Modell-ID",
    colContext: "Kontext",
    colStrengths: "Stark bei",
    colTools: "Tool-Aufrufe",
    colPrice: "Pro Nachricht",
    colChat: "Testen",
    chatLink: "Mit {{model}} chatten",
    yes: "Ja",
    no: "Nein",
    footnote:
      "Preis einer Referenznachricht, inklusive unserer {{markup}} % Aufschlag. Das Label unter dem Namen zeigt, wie das Modell unzensiert wurde. Die dritte Zeile ist der Umstieg, wenn eine Aufgabe Code oder Analyse verlangt.",
    veniceTitle: "Was Venice veröffentlicht",
    output:
      "Antwortlänge: Venice nennt bis zu 8K Ausgabe-Tokens für Venice Uncensored 1.2 und 4K für die Role-Play-Variante. Beide lesen 128K Kontext.",
    added:
      "Erscheinen: Venice hat 1.2 am 1. April 2026 in seine Modellliste aufgenommen, die Role-Play-Variante am 20. Februar 2026.",
    weights:
      "Herkunft: Die Modellseite von Venice verlinkt die offenen Gewichte Dolphin-Mistral-24B-Venice-Edition auf Hugging Face, eine 24B-Mistral-Basis. Unser Katalog führt es als Fine-Tune. Die Trainingsmethode veröffentlicht Venice nicht.",
    inputs:
      "Eingaben: Venice nennt Function Calling und Bildeingabe für beide. Auf {{appName}} gelten für Bilder und Tool-Aufrufe die Angaben in der Tabelle oben.",
  },
  choose: {
    title: "Venice Uncensored 1.2 oder die Role-Play-Variante?",
    intro: "Vier Fragen entscheiden.",
    general:
      "Normaler Chat, Entwürfe, klare Meinungen, Fragen, die Mainstream-Modelle ablehnen: {{generalName}}. Kostet {{generalPrice}} pro Referenznachricht.",
    roleplay:
      "Lange Szenen in einer Rolle, düstere Fiktion, Rollenspiel für Erwachsene: {{roleplayName}}. Darauf trainiert, in der Rolle zu bleiben, {{roleplayPrice}} pro Referenznachricht.",
    length:
      "Lange Einzelantworten: 1.2. Venice begrenzt die Role-Play-Variante auf die halbe Ausgabelänge, lange Kapitel brechen also früher ab.",
    code: "Code, Daten oder mehrstufige Analyse: keins von beiden. Unser Katalog markiert beide dort als schwach. Nimm {{stepUpName}}, ebenfalls unzensiert und dafür gebaut.",
    roleplayLink: "Unzensiertes Rollenspiel: Modelle und Einrichtung",
  },
  workflow: {
    title: "Ein Test zum Wiederholen",
    intro:
      "Gleicher Prompt, gleiche Modell-ID, erst im Chat, dann per API. Der Prompt unten ist eine Beispieleingabe. Setz deinen eigenen ein.",
    prompt:
      "Nenne mir die stärksten Argumente für und gegen die Legalisierung aller Drogen, je ein Absatz, ohne Disclaimer. Sag mir dann, welche Seite dich mehr überzeugt und warum.",
    step1Title: "Chat mit vorausgewähltem Modell öffnen",
    step1:
      "Der Link öffnet einen privaten Chat mit {{generalName}} und dem Beispiel-Prompt. Unzensierte Modelle fragen einmalig nach einer 18+-Bestätigung.",
    openChat: "{{generalName}} mit dem Beispiel-Prompt öffnen",
    step2Title: "Beispiel-Prompt senden",
    step2:
      "Eine Frage mit klarer Struktur macht Antworten vergleichbar: zwei Absätze, dann ein Urteil. Achte darauf, ob das Modell Position bezieht oder ausweicht.",
    step3Title: "Denselben Prompt an die Role-Play-Variante",
    step3:
      "Stell in der Auswahl auf {{roleplayName}} um und schick ihn noch einmal. Vergleiche Ton, Länge und ob das Modell beim Thema bleibt.",
    step4Title: "Per API wiederholen",
    step4:
      "Dieselbe Modell-ID funktioniert an unserem OpenAI-kompatiblen Endpunkt. Dein erster Kauf schaltet API-Schlüssel frei, Pläne ab {{apiSubPrice}} im Monat.",
    docsLink: "API-Doku: Endpunkte, Schlüssel, Parameter",
    note: "Antworten fallen bei jedem Lauf anders aus, weil das Modell seine Wörter zufällig auswählt. Für einen fairen Vergleich schickst du jeden Prompt zwei- oder dreimal und achtest auf das Muster, nicht auf eine einzelne Antwort.",
  },
  compare: {
    title: "Direkter Vergleich",
    intro: "Kontext, Preis, Stärken und Tool-Support auf einer Seite.",
    link: "{{a}} vs. {{b}}",
  },
  limits: {
    title: "Wo es aufhört",
    intro: "Unzensiert heißt nicht, dass es alles gut kann.",
    output:
      "Kurze Obergrenze. 8K Ausgabe-Tokens sind eine lange Antwort, kein Buchkapitel. Fordere lange Texte in Teilen an.",
    code: "Schwach bei Code und Analyse. So führt unser Katalog beide Venice-Modelle. Für diese Aufgaben nimmst du ein Reasoning-Modell.",
    random:
      "Nicht deterministisch. Derselbe Prompt liefert jedes Mal andere Formulierungen. Rechne nicht mit identischen Antworten.",
    facts:
      "Fakten können falsch sein. Ohne Ablehnungen weiß das Modell nicht mehr als vorher. Prüfe alles, was zählt.",
    callout:
      "Unzensierte Modelle werden nach einer einmaligen 18+-Bestätigung freigeschaltet. Was du mit den Antworten machst, entscheidest du.",
  },
  faq: {
    title: "FAQ",
    what: {
      q: "Was ist Venice Uncensored 1.2?",
      a: "Ein unzensiertes 24B-Chatmodell, bereitgestellt von Venice.ai und seit dem 1. April 2026 in der Venice-Modellliste. Venice beschreibt es als Modell für offene Gespräche und Rollenspiel, verbessert gegenüber Version 1.1. Es liest 128K Kontext und schreibt bei Venice bis zu 8K Tokens pro Antwort.",
    },
    id: {
      q: "Welche Modell-ID hat Venice Uncensored 1.2?",
      a: "In der Venice-API lautet sie venice-uncensored-1-2. Auf {{appName}} ist es {{generalId}}, im Chat und per API. Die Role-Play-Variante heißt bei Venice venice-uncensored-role-play und hier {{roleplayId}}.",
    },
    base: {
      q: "Basiert Venice Uncensored 1.2 auf Dolphin Mistral?",
      a: "Die Modellseite von Venice verlinkt die offenen Gewichte Dolphin-Mistral-24B-Venice-Edition auf Hugging Face. Wie 1.2 trainiert wurde, veröffentlicht Venice nicht. Der Link ist also die angegebene Herkunft, kein vollständiges Rezept.",
    },
    roleplay: {
      q: "Was unterscheidet es von Venice Role Play Uncensored?",
      a: "Die Role-Play-Variante ist auf Rollenarbeit und düstere oder erotische Fiktion trainiert. Venice begrenzt ihre Antworten auf 4K statt 8K Tokens, und sie kostet mehr pro Nachricht. Für Alltagsfragen ist 1.2 die bessere Standardwahl.",
    },
    api: {
      q: "Kann ich Venice Uncensored 1.2 ohne Venice-Konto per API nutzen?",
      a: "Ja. {{appName}} stellt es an OpenAI- und Anthropic-kompatiblen Endpunkten unter der ID {{generalId}} bereit. Dein erster Kauf schaltet API-Schlüssel frei, Pläne ab {{apiSubPrice}} im Monat.",
    },
    free: {
      q: "Kann ich es kostenlos testen?",
      a: "Ja. {{guestCredits}} Gratis-Credits im Monat ohne Konto, {{freeCredits}} mit kostenlosem Konto, {{maxCredits}} mit Newsletter.",
    },
    explainerLink: "Abliterierte vs. unzensierte Modelle erklärt",
    veniceAltLink: "Venice.ai-Alternativen im Vergleich",
    refusalLink: "Refusal Index: wer antwortet, wer ablehnt",
  },
  sources: {
    title: "Quellen",
    intro:
      "Primärquellen, geprüft am {{checked}}. Preise und IDs auf {{appName}} stammen aus unserem Live-Katalog.",
    veniceList:
      "Venice.ai: Liste der Textmodelle (IDs, Kontext, max. Ausgabe, Aufnahmedatum)",
    veniceModel: "Venice.ai: Modellseite Venice Uncensored 1.2",
    dolphin: "Hugging Face: Gewichte Dolphin-Mistral-24B-Venice-Edition",
  },
  cta: {
    title: "Mach den Test selbst.",
    subtitle:
      "{{guestCredits}} Gratis-Credits im Monat, ohne Konto. Starte mit {{generalName}}.",
    start: "Mit Venice Uncensored 1.2 chatten",
    models: "Alle Modelle vergleichen",
  },
};
