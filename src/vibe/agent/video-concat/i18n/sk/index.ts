import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    video: "Video",
    concat: "Spájanie",
    ai: "AI",
  },
  post: {
    title: "Spojiť videoklipy",
    titleShort: "Spojiť videá",
    dynamicTitle: "Spojiť klipy ({{count}})",
    description:
      "Spracuje 1 až 20 videoklipov do jedného súboru MP4 v zadanom poradí. Hodí sa, keď chceš z viacerých vygenerovaných scén urobiť jedno video. Odovzdaj videoUrls: presné hodnoty videoUrl klipov vytvorených tu alebo nahraných týmto používateľom (cudzie súbory a externé odkazy sa odmietnu). Klipy s rovnakými kodekmi a rozmerom sa spoja bez straty kvality; rôznorodé klipy sa prekódujú do H.264 + AAC na rozmer prvého klipu, s čiernymi pruhmi namiesto natiahnutia obrazu. Spolu najviac 30 minút. Zadarmo. Vracia videoUrl, durationSeconds, clipCount a reencoded.",
    videoUrls: {
      label: "Klipy v poradí prehrávania",
      description:
        "Jeden odkaz na video na riadok, prvý klip hore. Len tvoje klipy: súbory vytvorené alebo nahrané v tvojich chatoch alebo v štúdiu.",
      placeholder: "/api/en-GLOBAL/vibe/agent/chat/threads/files/...mp4",
    },
    reencode: {
      label: "Prekódovať video",
      description:
        "Obnoví časové značky a vytvorí MP4 v H.264. Jeden klip sa vždy prekóduje.",
    },
    crf: {
      label: "Kvalita videa (CRF)",
      description:
        "Voliteľné. Hodnota 0 znamená bezstratové kódovanie, 51 najnižšiu kvalitu. Predvolená hodnota je 23. Po zadaní hodnoty sa video prekóduje.",
    },
    backButton: {
      label: "Späť",
    },
    submitButton: {
      label: "Spojiť klipy",
      loadingText: "Spájam...",
    },
    response: {
      videoUrl: "Hotový súbor",
      durationSeconds: "Dĺžka v sekundách",
      clipCount: "Spojené klipy",
      reencoded: "Prekódované",
    },
    errors: {
      validation_failed: {
        title: "Skontroluj klipy",
        description: "Zadaj 1 až 20 odkazov na klipy.",
      },
      network_error: {
        title: "Chyba siete",
        description: "Server je nedostupný.",
      },
      unauthorized: {
        title: "Treba sa prihlásiť",
        description: "Prihlás sa, aby si mohol spájať videoklipy.",
      },
      forbidden: {
        title: "Nepovolené",
        description: "Na tento nástroj nemáš oprávnenie.",
      },
      not_found: {
        title: "Klip sa nenašiel",
        description: "Jeden z klipov neexistuje alebo nie je tvoj.",
      },
      server_error: {
        title: "Chyba servera",
        description: "Pri spájaní klipov sa niečo pokazilo.",
      },
      unknown_error: {
        title: "Neznáma chyba",
        description: "Klipy sa nepodarilo spojiť.",
      },
      unsaved_changes: {
        title: "Neuložené zmeny",
        description: "Najprv ulož zmeny.",
      },
      conflict: {
        title: "Konflikt",
        description: "Iná požiadavka to zmenila v rovnakom čase.",
      },
      clipUnavailable:
        "Klip {{position}} sa nepodarilo otvoriť. Použi presnú videoUrl klipu, ktorý si tu vytvoril alebo nahral.",
      notVideo:
        "Klip {{position}} nie je video, ktoré tento nástroj vie prečítať. Použi klipy MP4.",
      tooLong:
        "Spojené video by malo {{minutes}} minút. Limit je {{limit}} minút.",
      tooLarge:
        "Klipy majú spolu viac ako {{limit}} MB. Spájaj menej klipov naraz.",
      ffmpegMissing:
        "Spájanie videí na tomto serveri ešte nie je nastavené (chýba ffmpeg).",
      joinFailed:
        "Klipy sa nepodarilo spojiť. Skús to znova alebo spoj menej klipov.",
      storeFailed: "Spojené video sa nepodarilo uložiť. Skús to znova.",
    },
    success: {
      title: "Video spojené",
      description: "Z tvojich klipov je teraz jedno video.",
    },
  },
  widget: {
    clips: "Klipy: {{count}}",
    duration: "{{minutes}}:{{seconds}}",
    free: "Zadarmo",
    download: "Stiahnuť",
    joining: "Spájam tvoje klipy...",
    copied: "Spojené bez prekódovania",
    reencoded: "Prekódované do H.264 + AAC",
  },
};
