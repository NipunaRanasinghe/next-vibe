import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    video: "Video",
    concat: "Unione",
    ai: "AI",
  },
  post: {
    title: "Unisci clip video",
    titleShort: "Unisci video",
    dynamicTitle: "Unisci {{count}} clip",
    description:
      "Elabora da 1 a 20 clip video in un unico file MP4, nell'ordine indicato. Serve a trasformare più scene generate in un solo video. Passa videoUrls: i valori videoUrl esatti di clip create qui o caricate da questo utente (file di altre persone e link esterni vengono rifiutati). Le clip con gli stessi codec e la stessa dimensione vengono unite senza perdita di qualità; le clip diverse vengono ricodificate in H.264 + AAC alla dimensione della prima clip, con bande nere invece di deformare l'immagine. Massimo 30 minuti in totale. Gratis. Restituisce videoUrl, durationSeconds, clipCount e reencoded.",
    videoUrls: {
      label: "Clip in ordine di riproduzione",
      description:
        "Un link video per riga, la prima clip in alto. Solo clip tue: file creati o caricati nelle tue chat o nello studio.",
      placeholder: "/api/en-GLOBAL/vibe/agent/chat/threads/files/...mp4",
    },
    reencode: {
      label: "Ricodifica il video",
      description:
        "Rigenera i riferimenti temporali e crea un MP4 in H.264. Le clip singole vengono sempre ricodificate.",
    },
    crf: {
      label: "Qualità video (CRF)",
      description:
        "Facoltativo. Con 0 la codifica è senza perdita, con 51 la qualità è minima. Il valore predefinito è 23. Impostando un valore si ricodifica il video.",
    },
    backButton: {
      label: "Indietro",
    },
    submitButton: {
      label: "Unisci clip",
      loadingText: "Unione in corso...",
    },
    response: {
      videoUrl: "File unito",
      durationSeconds: "Durata in secondi",
      clipCount: "Clip unite",
      reencoded: "Ricodificato",
    },
    errors: {
      validation_failed: {
        title: "Controlla le clip",
        description: "Indica da 1 a 20 link di clip.",
      },
      network_error: {
        title: "Errore di rete",
        description: "Impossibile raggiungere il server.",
      },
      unauthorized: {
        title: "Accesso richiesto",
        description: "Accedi per unire clip video.",
      },
      forbidden: {
        title: "Non consentito",
        description: "Non hai i permessi per questo strumento.",
      },
      not_found: {
        title: "Clip non trovata",
        description: "Una delle clip non esiste o non è tua.",
      },
      server_error: {
        title: "Errore del server",
        description: "Qualcosa è andato storto durante l'unione delle clip.",
      },
      unknown_error: {
        title: "Errore sconosciuto",
        description: "Non è stato possibile unire le clip.",
      },
      unsaved_changes: {
        title: "Modifiche non salvate",
        description: "Prima salva le modifiche.",
      },
      conflict: {
        title: "Conflitto",
        description:
          "Un'altra richiesta ha modificato questo dato nello stesso momento.",
      },
      clipUnavailable:
        "Impossibile aprire la clip {{position}}. Usa la videoUrl esatta di una clip creata o caricata qui.",
      notVideo:
        "La clip {{position}} non è un file video che questo strumento sa leggere. Usa clip MP4.",
      tooLong:
        "Il video unito durerebbe {{minutes}} minuti. Il limite è {{limit}} minuti.",
      tooLarge:
        "Le clip superano in totale {{limit}} MB. Unisci meno clip alla volta.",
      ffmpegMissing:
        "L'unione video non è ancora configurata su questo server (manca ffmpeg).",
      joinFailed:
        "Non è stato possibile unire le clip. Riprova o unisci meno clip.",
      storeFailed: "Non è stato possibile salvare il video unito. Riprova.",
    },
    success: {
      title: "Video unito",
      description: "Le tue clip ora sono un unico video.",
    },
  },
  widget: {
    clips: "{{count}} clip",
    duration: "{{minutes}}:{{seconds}}",
    free: "Gratis",
    download: "Scarica",
    joining: "Sto unendo le tue clip...",
    copied: "Unito senza ricodifica",
    reencoded: "Ricodificato in H.264 + AAC",
  },
};
