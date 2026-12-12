import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    video: "Wideo",
    concat: "Łączenie",
    ai: "AI",
  },
  post: {
    title: "Połącz klipy wideo",
    titleShort: "Połącz wideo",
    dynamicTitle: "Połącz {{count}} klipów",
    description:
      "Przetwarza od 1 do 20 klipów wideo w jeden plik MP4, w podanej kolejności. Użyj, żeby z kilku wygenerowanych scen zrobić jeden film. Przekaż videoUrls: dokładne wartości videoUrl klipów utworzonych tutaj lub wgranych przez tego użytkownika (cudze pliki i linki zewnętrzne są odrzucane). Klipy z tymi samymi kodekami i rozmiarem łączą się bez utraty jakości; mieszane klipy są przekodowywane do H.264 + AAC w rozmiarze pierwszego klipu, z czarnymi pasami zamiast rozciągania. Łącznie maksymalnie 30 minut. Za darmo. Zwraca videoUrl, durationSeconds, clipCount i reencoded.",
    videoUrls: {
      label: "Klipy w kolejności odtwarzania",
      description:
        "Jeden link do wideo w każdej linii, pierwszy klip na górze. Tylko Twoje klipy: pliki utworzone lub wgrane w Twoich czatach albo w studiu.",
      placeholder: "/api/en-GLOBAL/vibe/agent/chat/threads/files/...mp4",
    },
    reencode: {
      label: "Zakoduj film ponownie",
      description:
        "Przelicza znaczniki czasu i zapisuje MP4 w H.264. Pojedynczy klip zawsze kodujemy ponownie.",
    },
    crf: {
      label: "Jakość wideo (CRF)",
      description:
        "Opcjonalnie. 0 oznacza kodowanie bezstratne, a 51 najniższą jakość. Domyślna wartość to 23. Podanie wartości uruchamia ponowne kodowanie.",
    },
    backButton: {
      label: "Wstecz",
    },
    submitButton: {
      label: "Połącz klipy",
      loadingText: "Łączę...",
    },
    response: {
      videoUrl: "Gotowy plik",
      durationSeconds: "Długość w sekundach",
      clipCount: "Połączone klipy",
      reencoded: "Przekodowano",
    },
    errors: {
      validation_failed: {
        title: "Sprawdź klipy",
        description: "Podaj od 1 do 20 linków do klipów.",
      },
      network_error: {
        title: "Błąd sieci",
        description: "Nie udało się połączyć z serwerem.",
      },
      unauthorized: {
        title: "Musisz się zalogować",
        description: "Zaloguj się, żeby łączyć klipy wideo.",
      },
      forbidden: {
        title: "Brak dostępu",
        description: "Nie masz uprawnień do tego narzędzia.",
      },
      not_found: {
        title: "Nie znaleziono klipu",
        description: "Jeden z klipów nie istnieje albo nie należy do Ciebie.",
      },
      server_error: {
        title: "Błąd serwera",
        description: "Coś poszło nie tak podczas łączenia klipów.",
      },
      unknown_error: {
        title: "Nieznany błąd",
        description: "Nie udało się połączyć klipów.",
      },
      unsaved_changes: {
        title: "Niezapisane zmiany",
        description: "Najpierw zapisz zmiany.",
      },
      conflict: {
        title: "Konflikt",
        description: "Inne żądanie zmieniło to w tym samym czasie.",
      },
      clipUnavailable:
        "Nie da się otworzyć klipu {{position}}. Użyj dokładnego videoUrl klipu, który tutaj utworzono lub wgrano.",
      notVideo:
        "Klip {{position}} to nie jest plik wideo, który to narzędzie potrafi odczytać. Użyj klipów MP4.",
      tooLong:
        "Połączone wideo miałoby {{minutes}} minut. Limit to {{limit}} minut.",
      tooLarge:
        "Klipy razem przekraczają {{limit}} MB. Połącz mniej klipów naraz.",
      ffmpegMissing:
        "Łączenie wideo nie jest jeszcze skonfigurowane na tym serwerze (brakuje ffmpeg).",
      joinFailed:
        "Nie udało się połączyć klipów. Spróbuj ponownie albo połącz mniej klipów.",
      storeFailed: "Nie udało się zapisać połączonego wideo. Spróbuj ponownie.",
    },
    success: {
      title: "Wideo połączone",
      description: "Twoje klipy są teraz jednym filmem.",
    },
  },
  widget: {
    clips: "Klipy: {{count}}",
    duration: "{{minutes}}:{{seconds}}",
    free: "Za darmo",
    download: "Pobierz",
    joining: "Łączę Twoje klipy...",
    copied: "Połączono bez przekodowania",
    reencoded: "Przekodowano do H.264 + AAC",
  },
};
