import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  breadcrumb: "Bezpieczeństwo",
  meta: {
    title: "Bezpieczeństwo i architektura danych | {{appName}}",
    category: "Bezpieczeństwo",
    description:
      "Gdzie {{appName}} przechowuje dane w Niemczech, jak działają TLS, WireGuard i hashowanie, status szyfrowania w spoczynku i self-hosting.",
    imageAlt: "Bezpieczeństwo i architektura {{appName}}",
    keywords:
      "{{appName}} bezpieczeństwo, szyfrowanie w spoczynku, hosting w Niemczech, RODO bezpieczeństwo, architektura prywatności AI",
  },
  printAriaLabel: "Drukuj przegląd bezpieczeństwa",
  onThisPage: "Na tej stronie",
  printButton: "Drukuj",
  title: "Bezpieczeństwo i architektura danych",
  lastUpdated: "Zweryfikowano wobec architektury produkcyjnej: 13 grudnia 2026",
  introduction:
    "Ta strona dokumentuje, jak {{appName}} przechowuje, izoluje i przesyła dane w usłudze hostowanej, w tym co jest dziś szyfrowane, a co nie.",
  summary: {
    title: "Podsumowanie prostym językiem",
    body: "{{appName}} działa na serwerach wirtualnych w Niemczech z TLS w tranzycie, WireGuard między węzłami, hashami haseł Argon2id i kluczami API hashowanymi SHA-256. Nie posiadamy własnego certyfikatu ISO 27001 ani SOC 2, a zsynchronizowane czaty i pliki w bazie danych oraz pamięci obiektowej nie są obecnie szyfrowane w warstwie aplikacji ani systemu plików gościa.",
  },
  sections: {
    location: {
      title: "Gdzie przechowywane są Twoje dane",
      intro: "Lokalizacje przechowywania danych dla usługi hostowanej:",
      items: {
        servers:
          "Podstawowe dane platformy (konta, zsynchronizowane prywatne czaty, wspomnienia, przesłane i wygenerowane pliki, dane rozliczeniowe) działają na serwerach wirtualnych wynajmowanych od Hostinger w centrach danych w Niemczech. PostgreSQL, pamięć obiektową MinIO i Redis obsługujemy samodzielnie bez zewnętrznej chmury plików.",
        backups:
          "Codzienne zrzuty bazy danych i kopie pamięci obiektowej są pobierane przez SSH na sprzęt kontrolowany przez operatora w Niemczech (7 kopii dziennych i 4 tygodniowe). Usunięte dane znikają z kopii zapasowych najpóźniej po 35 dniach.",
        email:
          "Poczta transakcyjna i wsparcia działa na własnym serwerze pocztowym w Szwajcarii (objętej decyzją Komisji Europejskiej o odpowiednim stopniu ochrony).",
        incognito:
          "Historia tekstowa trybu incognito pozostaje w pamięci lokalnej przeglądarki i nie jest zapisywana w naszej bazie. Media wygenerowane bez konta są przechowywane na serwerach do pobrania i automatycznie usuwane po 4 miesiącach.",
        api: "API /v1 jest bezstanowe: zapisujemy wyłącznie rekord rozliczeniowy (model i pobrane kredyty), a nie Twoje prompty ani odpowiedzi modelu.",
      },
    },
    transit: {
      title: "Szyfrowanie podczas transmisji",
      intro: "Jak chronimy ruch między klientami a infrastrukturą:",
      items: {
        tls: "Wszystkie połączenia WWW, API i WebSocket z platformą korzystają z HTTPS (TLS).",
        nodes:
          "Replikacja bazy danych i synchronizacja pamięci obiektowej między węzłami wysokiej dostępności w Niemczech odbywają się przez szyfrowane tunele WireGuard.",
        admin:
          "Wdrożenia, dostęp administracyjny i pobieranie kopii zapasowych działają przez SSH z kluczami Ed25519.",
      },
    },
    atRest: {
      title: "Przechowywanie i szyfrowanie w spoczynku",
      intro:
        "Dokładny status przechowywanych poświadczeń, tabel bazy i plików:",
      items: {
        passwords:
          "Hasła użytkowników nigdy nie są zapisywane w postaci jawnej. Są hashowane algorytmem Argon2id.",
        apiKeys:
          "Klucze API są wyświetlane raz przy utworzeniu i przechowywane wyłącznie jako skróty SHA-256.",
        payments:
          "Pełne numery kart płatniczych nigdy nie trafiają na nasze serwery. Płatności kartą obsługuje Whop (starsze subskrypcje Stripe).",
        databaseAndFiles:
          "Zsynchronizowane czaty, wspomnienia, rekordy kont w PostgreSQL, pliki w MinIO oraz kopie zapasowe nie są obecnie szyfrowane w warstwie aplikacji, kolumn bazy ani dysku systemu gościa. Ochrona w spoczynku opiera się na izolacji sieciowej, prywatnych uprawnieniach bucketu, zaporze hosta, dostępie SSH wyłącznie na klucz oraz zabezpieczeniach fizycznych centrum danych.",
        selfHost:
          "Jeśli Twoje wymagania obejmują szyfrowane wolumeny, pamięć obiektową z KMS lub pełną rezydencję danych na własnym sprzęcie, możesz samodzielnie hostować kod open source na zaszyfrowanych dyskach.",
      },
      selfHostLink: "Przeczytaj przewodnik self-hostingu",
    },
    isolation: {
      title: "Izolacja sieci i kontrola dostępu",
      intro: "Techniczne zabezpieczenia chroniące infrastrukturę hostowaną:",
      items: {
        firewall:
          "Zapora hosta udostępnia publicznie tylko porty WWW, DNS i SSH. PostgreSQL, MinIO i Redis działają wewnętrznie i nie są dostępne z publicznego internetu.",
        storage:
          "Bucket mediów MinIO wyłącza dostęp anonimowy. Każde pobranie pliku przechodzi przez aplikację po sprawdzeniu uprawnień konta lub sesji.",
        ssh: "Administracja serwerami korzysta z uwierzytelniania kluczami SSH z automatycznym blokowaniem wielokrotnych nieudanych logowań.",
        application:
          "Rekordy są powiązane z kontem, foldery prywatne widzi tylko ich właściciel, a punkty administracyjne wymuszają kontrolę dostępu opartą na rolach.",
      },
    },
    upstream: {
      title: "Zewnętrzni dostawcy modeli i dostęp do promptów",
      body: "{{appName}} nie trenuje modeli AI na Twoich treściach i nie sprzedaje czatów. Gdy wysyłasz wiadomość, generujesz media lub wywołujesz API, treść żądania trafia do dostawcy wybranego modelu (nigdy Twój adres e-mail ani identyfikator konta).",
      routing:
        "Zasady przechowywania, retencji, trenowania oraz zabezpieczenia transferów międzynarodowych zależą od dostawcy modelu. Przed wysłaniem wrażliwych danych sprawdź warunki każdego dostawcy w naszej Polityce prywatności.",
      providersLink:
        "Sprawdź każdego dostawcę AI i wyszukiwania w Polityce prywatności",
    },
    certifications: {
      title: "Certyfikaty i zgodność biznesowa",
      own: "{{appName}} nie posiada obecnie własnego certyfikatu ISO 27001, SOC 2 ani podobnej niezależnej certyfikacji bezpieczeństwa.",
      vendors:
        "Nasz dostawca hostingu deklaruje, że Hostinger Operations, UAB posiada certyfikat ISO/IEC 27001:2022, a podprocesor mowy Eden AI SAS deklaruje certyfikat ISO/IEC 27001.",
      dpa: "Klienci biznesowi przetwarzający dane osobowe mogą zawrzeć naszą umowę powierzenia przetwarzania danych (art. 28 RODO), obejmującą środki techniczne i organizacyjne oraz prawo do audytu.",
      dpaLink: "Przeczytaj umowę powierzenia danych (art. 28 RODO)",
    },
    verification: {
      title: "Usuwanie, eksport i weryfikacja",
      items: {
        exportDelete:
          "Wyeksportuj dane konta jako JSON (z linkami do pobrania przesłanych i wygenerowanych plików) lub usuń konto bezpośrednio w Ustawieniach.",
        retention:
          "Usunięcie konta natychmiast kasuje profil, czaty i wspomnienia, usuwa pliki w ciągu 1 godziny i czyści kopie zapasowe w ciągu 35 dni. Dane rozliczeniowe wymagane przez prawo podatkowe są przechowywane w formie spseudonimizowanej przez 8 lat.",
        openSource:
          "Platforma jest otwartoźródłowa (MIT, z rdzeniem frameworka next-vibe na licencji GPL-3.0). Kod uwierzytelniania, przechowywania i routingu można zweryfikować na GitHubie.",
        status:
          "Bieżąca dostępność usług i 90-dniowa historia incydentów są publikowane na publicznej stronie statusu.",
      },
      githubLink: "Sprawdź kod źródłowy na GitHubie",
      statusLink: "Zobacz stronę statusu",
      supportLink: "Skontaktuj się ze wsparciem",
      reportPrefix:
        "Aby zgłosić problem bezpieczeństwa lub poprosić o podpisane DPA, napisz na",
    },
  },
};
