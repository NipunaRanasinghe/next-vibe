import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  meta: {
    title: "Geschichten schreiben mit KI ohne Zensur | {{appName}}",
    description:
      "Schreib Romane, düstere Geschichten und Erwachsenenszenen mit unzensierter KI. Vergleiche Preise und sieh, wie viele Seiten jedes Modell auf einmal liest.",
    category: "Schreib-Guide",
    imageAlt: "Eine unzensierte KI schreibt eine düstere Romanszene",
    keywords:
      "unzensierte KI schreiben, Geschichten mit KI ohne Zensur schreiben, KI-Generator für Geschichten, KI Geschichten schreiben ohne Zensur, KI Autor ohne Einschränkungen, NSFW KI Geschichten, KI für Dark Fiction, KI Roman schreiben unzensiert, unzensierte KI für kreatives Schreiben, erotische Geschichten KI, {{appName}}",
  },
  hero: {
    backToBlog: "Zurück zum Blog",
    category: "Schreib-Guide",
    readTime: "8 Min. Lesezeit",
    title: "Unzensierte KI für deine Geschichten. Die harte Szene bleibt drin.",
    subtitle:
      "Vergleich {{count}} unzensierte Modelle für düstere Geschichten und Szenen für Erwachsene. Die Tabelle zeigt, wie viele Seiten deines Manuskripts jedes Modell auf einmal verarbeitet.",
  },
  intro: {
    lead: "Mit unzensierter KI kannst du Romane, düstere Geschichten und Szenen für Erwachsene schreiben. Gib der KI ein Figurenprofil und sag ihr, was in der Szene passieren soll. Für den ersten Entwurf reicht oft ein günstiges Modell. Möchtest du mehrere Kapitel zugleich überarbeiten, brauchst du ein größeres Kontextfenster.",
    p2: "Auf {{appName}} siehst du vor dem Schreiben, wie viele Seiten in das jeweilige Kontextfenster passen und was eine Nachricht ungefähr kostet. Fang mit einer Szene an, die im Entwurf noch hakt.",
  },
  softening: {
    title: "Wie Mainstream-KI deine Fiktion entschärft",
    intro:
      "Niemand verbietet deinen Roman. Er wird nur still und leise schlechter. Vier Muster, die jeder Autor kennt:",
    refuse:
      "Die Verweigerung: Die Szene ist zu brutal, zu sexuell, zu grausam. Das Modell schreibt sie gar nicht erst.",
    aside:
      "Der moralische Nachsatz: Die Szene wird geschrieben, dann erinnert ein Absatz daran, dass Gewalt falsch ist.",
    fade: "Die Abblende: Die Geschichte endet genau dort, wo die Szene beginnen sollte.",
    flatten:
      "Der weichgespülte Schurke: Jeder Antagonist wird vernünftig, jede Grausamkeit bekommt eine Entschuldigung. Der Konflikt stirbt.",
    callout:
      "Fiktion braucht Dunkelheit, damit sie etwas bedeutet. Ein Modell, das den schlimmsten Moment nicht schreiben kann, kann auch die Erlösung nicht schreiben.",
  },
  models: {
    title: "{{count}} unzensierte Modelle für Fiktion",
    intro:
      "Jedes aktuelle unzensierte Modell auf {{appName}} mit dem Schwerpunkt kreatives Schreiben oder Dark Roleplay, das günstigste zuerst. Die Seitenzahl zeigt, wie viel Text gleichzeitig ins Gedächtnis des Modells passt: deine Notizen, die bisherigen Kapitel und die neue Szene.",
    footnote:
      "Seiten sind das Kontextfenster, umgerechnet in gedruckte Prosaseiten. Pro Nachricht heißt: ein Referenz-Austausch über die günstigste Route. Lange Szenen und lange Chats kosten mehr.",
  },
  table: {
    model: "Modell",
    context: "Kontext",
    pages: "Behält",
    pagesValue: "etwa {{pages}} Seiten",
    strengths: "Stark bei",
    price: "Pro Nachricht",
    chat: "Ausprobieren",
    chatLink: "Mit {{model}} schreiben",
  },
  picks: {
    title: "Wähl nach der Aufgabe, die vor dir liegt",
    intro:
      "Kein Modell ist in jedem Teil eines Buches das beste. Das sind unsere Empfehlungen pro Aufgabe. Jede Zahl unten stammt aus dem Register.",
    dark: {
      title: "Düstere und Tabu-Szenen: {{model}}",
      body: "Ausgelegt auf Dark Roleplay und kreatives Schreiben. Bleibt in der Szene, wenn sie brutal, grausam oder explizit wird, ohne moralischen Nachsatz am Ende. Behält etwa {{pages}} Seiten. {{price}} pro Nachricht.",
    },
    long: {
      title: "Lange Manuskripte: {{model}}",
      body: "Das größte Gedächtnis unter den Fiktionsmodellen, und davon das günstigste: {{context}} Tokens, etwa {{pages}} Seiten. Exposé, Figurenbibel und die letzten Kapitel einfügen, und es hält die Handlungsstränge zusammen. {{price}} pro Nachricht.",
    },
    voice: {
      title: "Eine Stimme, die der Mainstream nicht hat: {{model}}",
      body: "Trainiert mit Büchern und Dokumenten, die im Mainstream-Internet verbannt sind. Das Ergebnis ist ein Modell mit politischen Gegenpositionen. Für Figuren, deren Weltbild nicht nach Pressemitteilung eines Konzerns klingen soll. Die Grenze: etwa {{pages}} Seiten Gedächtnis, also eine Szene nach der anderen. {{price}} pro Nachricht.",
    },
    polish: {
      title: "Struktur und Überarbeitung: {{model}}",
      body: "Ein Flaggschiff-Basismodell, aus dem die Verweigerungen entfernt wurden. Stark im logischen Denken: ideal für Logiklöcher, Tempo und Feinschliff an den dunklen Kapiteln, die andere Assistenten nicht anfassen. Behält etwa {{pages}} Seiten. {{price}} pro Nachricht.",
    },
    draft: {
      title: "Günstige Rohfassungen: {{model}}",
      body: "Der niedrigste Preis unter den übrigen Fiktionsmodellen. Ideen hineinwerfen, zehn Anfänge erzeugen, einen behalten. Behält etwa {{pages}} Seiten. {{price}} pro Nachricht.",
    },
  },
  workflow: {
    title: "Ein Ablauf, mit dem das Buch fertig wird",
    intro: "Behandle die KI als Co-Autor, den du führst, nicht als Automaten.",
    outline: {
      title: "Mit der Bibel beginnen",
      body: "Füg Exposé, Figuren und Tonnotizen in die erste Nachricht ein. Noch nichts verlangen. Lass das Modell bestätigen, was es verstanden hat.",
    },
    scene: {
      title: "Eine Szene pro Anfrage",
      body: "Nenn Erzählperspektive, Handlungsschritt und Länge. Szene für Szene bleibt die Stimme straff und der Preis niedrig.",
    },
    switch: {
      title: "Mitten im Kapitel das Modell wechseln",
      body: "Die brutale Szene mit einem Modell entwerfen, mit einem anderen überarbeiten. Der Chat behält beim Wechsel seinen Verlauf, nichts geht verloren.",
    },
    revise: {
      title: "In deiner Stimme umschreiben",
      body: "Frag nach Optionen, nicht nach fertigen Seiten. Sätze auswählen, umschreiben, zurückgeben. Das Buch bleibt deins.",
    },
  },
  skills: {
    title: "Skills für Fiktion",
    intro:
      "Ein Skill setzt Schreibpersona und Modell mit einem Klick. Nutz ihn, wie er ist, oder kopier ihn und pass ihn an.",
    writer:
      "Uncensored Writer: düstere Fiktion und Erwachsenenszenen, nichts entschärft",
    storyteller: "Storyteller: lange Geschichten mit Struktur und Tempo",
    roleplay:
      "Lieber die Geschichte spielen als schreiben? Unzensiertes KI-Rollenspiel",
  },
  limits: {
    title: "Was unzensiert hier heißt und was nicht",
    intro: "Unzensiert betrifft deine Fiktion. Ein Freibrief ist es nicht.",
    adult:
      "Unzensierte Modelle fragen einmal nach einer 18+-Bestätigung. Danach sind erwachsene Themen zwischen Erwachsenen in der Fiktion deine Entscheidung.",
    terms:
      "Die Nutzungsbedingungen verbieten weiterhin illegale Inhalte, Belästigung und alles, was realen Menschen schaden soll. Diese Grenze bleibt.",
    rights:
      "Alle Rechte an deinem Text bleiben bei dir. Das steht in unseren Bedingungen, und wir beanspruchen kein Eigentum an dem, was du schreibst.",
    incognito:
      "Inkognito-Chats liegen in deinem Browser, nicht auf unseren Servern. Der Anbieter, der das Modell betreibt, sieht jeden Prompt trotzdem, um ihn zu beantworten.",
    kindsLink:
      "Abliteriert, nachtrainiert oder eigenes Weltbild: die Unterschiede",
  },
  pairs: {
    title: "Die Fiktionsmodelle im direkten Vergleich",
    intro:
      "Kontext, Preis und Filter nebeneinander, bevor du einen Credit ausgibst.",
    link: "{{a}} vs. {{b}}",
  },
  faq: {
    title: "FAQ",
    best: {
      q: "Welche unzensierte KI ist die beste zum Schreiben von Fiktion?",
      a: "Das hängt von der Aufgabe ab. Ein auf Dark Roleplay abgestimmtes Modell schreibt die härtesten Szenen, ein Modell mit 1 Mio. Tokens behält ein ganzes Manuskript, und {{ownModel}} bringt ein Weltbild mit, das die Mainstream-Modelle nicht haben. Auf {{appName}} wechselst du im selben Chat zwischen allen {{count}} Fiktionsmodellen.",
    },
    free: {
      q: "Gibt es eine kostenlose unzensierte KI zum Geschichtenschreiben?",
      a: "Du bekommst {{guestCredits}} Gratis-Credits im Monat ohne Konto und {{freeCredits}} mit kostenlosem Konto, {{maxCredits}} mit Newsletter. Das reicht für eine gute Zahl Szenen auf den günstigeren Modellen. Für längere Projekte gibt es Abos ab {{subPrice}} im Monat.",
    },
    adult: {
      q: "Kann eine unzensierte KI erotische und NSFW-Fiktion schreiben?",
      a: "Ja, nach einer einmaligen 18+-Bestätigung. Unzensierte Modelle schreiben Erwachsenenszenen zwischen Erwachsenen, ohne abzublenden. Illegale Inhalte bleiben durch unsere Bedingungen verboten, egal was das Modell tun würde.",
    },
    novel: {
      q: "Kann eine KI einen ganzen Roman im Blick behalten?",
      a: "Die größten Modelle hier behalten etwa {{maxPages}} Seiten auf einmal, genug für Exposé, Figurenbibel und viele Kapitel. Kleinere Modelle vergessen in langen Projekten die frühen Szenen, also fass unterwegs zusammen.",
    },
    rights: {
      q: "Wem gehört der Text, den eine KI für mich schreibt?",
      a: "Auf {{appName}} dir. Unsere Bedingungen sagen: Alle Rechte an deinen Gesprächen bleiben bei dir, und wir beanspruchen kein Eigentum an deinen Inhalten. Prüf die Urheberrechtsregeln für KI-gestützte Werke dort, wo du veröffentlichst.",
    },
    kinds: {
      q: "Abliteriertes Modell oder UncensoredLM für Fiktion?",
      a: "Abliterierte Modelle sind Mainstream-Modelle, aus denen die Verweigerungen herausgeschnitten wurden: gleiches Können, gleiches Weltbild, sie schreiben einfach die Szene. {{ownModel}} ist trainiert mit Büchern und Dokumenten, die im Mainstream-Internet verbannt sind. Das Ergebnis ist ein Modell mit politischen Gegenpositionen. Sein Gedächtnis ist kleiner: etwa {{ownPages}} Seiten.",
    },
    bestLink: "Das beste unzensierte LLM, ausgewählt nach Aufgabe",
    jailbreakLink:
      "Warum ChatGPT-Jailbreaks für Fiktion immer wieder scheitern",
    chatLink: "Unzensierte KI-Modelle im Browser, mit Preis pro Nachricht",
  },
  cta: {
    title: "Schreib das Kapitel, vor dem du dich drückst.",
    subtitle:
      "{{guestCredits}} Gratis-Credits im Monat, kein Konto nötig. Fiktionsmodell wählen, jederzeit wechseln.",
    start: "Jetzt schreiben",
    models: "Alle Modelle vergleichen",
  },
};
