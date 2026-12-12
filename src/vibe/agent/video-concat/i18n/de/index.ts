import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    video: "Video",
    concat: "Zusammenfügen",
    ai: "KI",
  },
  post: {
    title: "Videoclips zusammenfügen",
    titleShort: "Videos zusammenfügen",
    dynamicTitle: "{{count}} Clips zusammenfügen",
    description:
      "Verarbeitet 1 bis 20 Videoclips in der angegebenen Reihenfolge zu einer MP4-Datei zusammen. Ideal, um mehrere generierte Szenen zu einem Video zu machen. Übergib videoUrls: die exakten videoUrl-Werte von Clips, die hier erstellt oder von diesem Nutzer hochgeladen wurden (fremde Dateien und externe Links werden abgelehnt). Clips mit gleichen Codecs und gleicher Größe werden ohne Qualitätsverlust verbunden; gemischte Clips werden in H.264 + AAC neu kodiert, in der Größe des ersten Clips und mit schwarzen Balken statt Verzerrung. Höchstens 30 Minuten insgesamt. Kostenlos. Gibt videoUrl, durationSeconds, clipCount und reencoded zurück.",
    videoUrls: {
      label: "Clips in Abspielreihenfolge",
      description:
        "Ein Videolink pro Zeile, der erste Clip zuerst. Nur eigene Clips: Dateien, die du in deinen Chats oder im Studio erstellt oder hochgeladen hast.",
      placeholder: "/api/en-GLOBAL/vibe/agent/chat/threads/files/...mp4",
    },
    reencode: {
      label: "Video neu kodieren",
      description:
        "Schreibt die Zeitstempel neu und erzeugt eine MP4-Datei mit H.264. Einzelne Clips werden immer neu kodiert.",
    },
    crf: {
      label: "Videoqualität (CRF)",
      description:
        "Optional. 0 ist verlustfrei, 51 ist die niedrigste Qualität. Standard 23. Mit einem eigenen Wert wird das Video neu kodiert.",
    },
    backButton: {
      label: "Zurück",
    },
    submitButton: {
      label: "Clips zusammenfügen",
      loadingText: "Wird zusammengefügt...",
    },
    response: {
      videoUrl: "Fertige Datei",
      durationSeconds: "Länge in Sekunden",
      clipCount: "Zusammengefügte Clips",
      reencoded: "Neu kodiert",
    },
    errors: {
      validation_failed: {
        title: "Clips prüfen",
        description: "Gib 1 bis 20 Clip-Links an.",
      },
      network_error: {
        title: "Netzwerkfehler",
        description: "Der Server ist nicht erreichbar.",
      },
      unauthorized: {
        title: "Anmeldung nötig",
        description: "Melde dich an, um Videoclips zusammenzufügen.",
      },
      forbidden: {
        title: "Nicht erlaubt",
        description: "Du darfst dieses Tool nicht nutzen.",
      },
      not_found: {
        title: "Clip nicht gefunden",
        description: "Einer der Clips existiert nicht oder gehört nicht dir.",
      },
      server_error: {
        title: "Serverfehler",
        description: "Beim Zusammenfügen ist etwas schiefgelaufen.",
      },
      unknown_error: {
        title: "Unbekannter Fehler",
        description: "Die Clips ließen sich nicht zusammenfügen.",
      },
      unsaved_changes: {
        title: "Ungespeicherte Änderungen",
        description: "Speichere zuerst deine Änderungen.",
      },
      conflict: {
        title: "Konflikt",
        description: "Eine andere Anfrage hat das gleichzeitig geändert.",
      },
      clipUnavailable:
        "Clip {{position}} ließ sich nicht öffnen. Nutze die exakte videoUrl eines Clips, den du hier erstellt oder hochgeladen hast.",
      notVideo:
        "Clip {{position}} ist keine Videodatei, die dieses Tool lesen kann. Nutze MP4-Clips.",
      tooLong:
        "Das fertige Video wäre {{minutes}} Minuten lang. Erlaubt sind {{limit}} Minuten.",
      tooLarge:
        "Die Clips sind zusammen größer als {{limit}} MB. Füg weniger Clips auf einmal zusammen.",
      ffmpegMissing:
        "Videos zusammenfügen ist auf diesem Server noch nicht eingerichtet (ffmpeg fehlt).",
      joinFailed:
        "Die Clips ließen sich nicht zusammenfügen. Versuch es noch einmal oder nimm weniger Clips.",
      storeFailed:
        "Das fertige Video ließ sich nicht speichern. Versuch es noch einmal.",
    },
    success: {
      title: "Video zusammengefügt",
      description: "Aus deinen Clips ist ein Video geworden.",
    },
  },
  widget: {
    clips: "{{count}} Clips",
    duration: "{{minutes}}:{{seconds}}",
    free: "Kostenlos",
    download: "Herunterladen",
    joining: "Deine Clips werden zusammengefügt...",
    copied: "Ohne Neukodierung zusammengefügt",
    reencoded: "Neu kodiert in H.264 + AAC",
  },
};
