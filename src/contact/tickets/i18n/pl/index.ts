import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    supportTickets: "Zgłoszenia do supportu",
    bugReports: "Zgłoszenia błędów",
    featureRequests: "Pomysły na funkcje",
    supportQueue: "Kolejka supportu",
  },

  enums: {
    assignee: {
      me: "Przypisane do mnie",
      unassigned: "Bez przypisania",
    },
    category: {
      bug: "Błąd",
      featureRequest: "Pomysł na funkcję",
      question: "Pytanie",
      billing: "Płatności",
      other: "Inne",
    },
    author: {
      user: "Klient",
      support: "Support",
      note: "Notatka wewnętrzna",
    },
    replyKind: {
      reply: "Odpowiedź dla klienta",
      note: "Notatka wewnętrzna",
      userEmail: "Mail od klienta",
    },
  },

  /** Contact status values, labelled in this scope too. */
  status: {
    new: "Otwarte",
    inProgress: "W trakcie",
    waitingForUser: "Czeka na klienta",
    resolved: "Rozwiązany",
    closed: "Zamknięty",
  },
  /** Contact priority values, labelled in this scope too. */
  priority: {
    low: "Niski",
    medium: "Średni",
    high: "Wysoki",
    urgent: "Pilne",
  },
  /** Contact form subjects, labelled in this scope too. */
  subject: {
    helpSupport: "Pomoc i wsparcie",
    generalInquiry: "Ogólne zapytanie",
    technicalSupport: "Wsparcie techniczne",
    accountQuestion: "Pytanie o konto",
    billingQuestion: "Pytanie o rozliczenia",
    salesInquiry: "Zapytanie sprzedażowe",
    featureRequest: "Prośba o funkcję",
    bugReport: "Zgłoszenie błędu",
    feedback: "Opinia",
    complaint: "Skarga",
    partnership: "Partnerstwo",
    other: "Inne",
  },

  fields: {
    assignee: "Przypisane do",
    supportAgents: "Zespół wsparcia",
    accessToken: {
      label: "Token dostępu",
      description:
        "Z linku do zgłoszenia w mailu od supportu. Otwiera tylko to zgłoszenie, bez logowania.",
    },
    id: "ID",
    ticketId: {
      label: "Zgłoszenie",
      description: "Numer zgłoszenia, np. T-42, albo ID zgłoszenia.",
      placeholder: "T-42",
    },
    ticketRef: "Zgłoszenie",
    ticketUrl: "Link do zgłoszenia",
    title: "Tytuł",
    category: "Kategoria",
    status: "Status",
    priority: "Priorytet",
    subject: "Temat z formularza kontaktowego",
    messageCount: "Wiadomości",
    lastMessagePreview: "Ostatnia wiadomość",
    lastMessageAuthor: "Ostatnio od",
    lastActivityAt: "Ostatnia aktywność",
    createdAt: "Otwarte",
    authorType: "Od",
    authorName: "Imię",
    body: "Wiadomość",
    emailDelivered: "Mail dostarczony",
    sourceMailbox: "Skrzynka",
    requesterName: "Klient",
    requesterEmail: "E-mail",
    isGuest: "Gość",
    waitingOnSupport: "Czeka na odpowiedź",
    userId: "ID użytkownika",
    leadId: "ID leada",
    locale: "Język",
    page: "Wysłane ze strony",
  },

  list: {
    title: "Moje zgłoszenia",
    titleShort: "Zgłoszenia",
    description:
      "Twoje zgłoszenia błędów, pomysły i pytania do supportu, ze statusem i ostatnią odpowiedzią. Odpowiedzi masz tutaj, nie musisz szukać ich w skrzynce.",
    openCount: "Otwarte zgłoszenia",
    status: {
      label: "Status",
      description: "Pokaż tylko zgłoszenia z tymi statusami.",
      placeholder: "Wszystkie statusy",
    },
    success: {
      title: "Zgłoszenia wczytane",
      description: "Masz aktualny stan swoich zgłoszeń.",
    },
  },

  detail: {
    title: "Zgłoszenie do supportu",
    titleShort: "Zgłoszenie",
    description:
      "Jedno z twoich zgłoszeń z całą rozmową: twoje wiadomości i każda odpowiedź supportu.",
    success: {
      title: "Zgłoszenie wczytane",
      description: "Widzisz całą rozmowę.",
    },
  },

  reply: {
    title: "Odpowiedz w zgłoszeniu",
    titleShort: "Odpowiedz",
    description:
      "Dopisz wiadomość do swojego zgłoszenia. Rozwiązane lub zamknięte zgłoszenie otworzy się ponownie, a support dostanie twoją wiadomość.",
    message: {
      label: "Wiadomość",
      description: "Co chcesz przekazać supportowi.",
      placeholder: "Napisz odpowiedź…",
    },
    response: {
      success:
        "Twoja wiadomość jest w zgłoszeniu {{ticketRef}}. Support już ją ma.",
    },
    success: {
      title: "Wiadomość wysłana",
      description: "Support dostał twoją wiadomość.",
    },
  },

  resolve: {
    title: "Oznacz zgłoszenie jako rozwiązane",
    titleShort: "Oznacz jako rozwiązane",
    description:
      "Potwierdź, że Twoje zgłoszenie do supportu jest rozwiązane. Dostaje status rozwiązane; nowa wiadomość otworzy je ponownie.",
    response: {
      success:
        "Zgłoszenie {{ticketRef}} jest rozwiązane. Napisz w nim w dowolnej chwili, a otworzy się ponownie.",
    },
    success: {
      title: "Zgłoszenie rozwiązane",
      description:
        "Super, że działa. Zgłoszenie jest zamknięte jako rozwiązane.",
    },
  },

  autoResolve: {
    title: "Automatycznie zamykaj zgłoszenia bez odpowiedzi",
    titleShort: "Autozamykanie zgłoszeń",
    description:
      "Oznacza jako rozwiązane zgłoszenia, które czekają na klienta i od 7 dni nie mają odpowiedzi. Gdy klient napisze później, zgłoszenie otworzy się ponownie. Działa codziennie.",
    dryRun: {
      label: "Próba",
      description: "Tylko policz zaległe zgłoszenia, niczego nie zmieniaj.",
    },
    resolved: "Rozwiązane",
    due: "Do zamknięcia",
    success: {
      title: "Przegląd zakończony",
      description: "Zgłoszenia bez odpowiedzi są rozwiązane.",
    },
    taskName: "Zgłoszenia: automatyczne rozwiązywanie",
    taskDescription:
      "Codziennie: rozwiązuje zgłoszenia, które od 7 dni czekają na klienta bez odpowiedzi.",
  },

  notes: {
    feedbackNoAccount:
      "Zgłoszenie nie ma konta, więc 800 kredytów za opinię nie zostało przyznanych. Poproś o e-mail konta i przyznaj je ręcznie.",
  },
  mailSync: {
    reviewedMatches:
      "Sprawdzone powiązania (numer zgłoszenia i Message-ID w każdym wierszu)",
    title: "Dopisz do zgłoszeń odpowiedzi ze skrzynek",
    titleShort: "Synchronizacja maili zgłoszeń",
    description:
      "Czyta folder Wysłane i skrzynkę odbiorczą skrzynek supportu i dopisuje do zgłoszenia każdy mail między supportem a klientem: odpowiedzi napisane w programie pocztowym i odpowiedzi klienta na nie. Najpierw dopasowuje po numerze [#T-42] albo wątku maila, potem po adresie klienta, dopóki zgłoszenie jest otwarte. Nowe zgłoszenie czeka potem na klienta. Tylko odczyt, działa co 5 minut. Więcej dni uzupełnia starsze zgłoszenia.",
    dryRun: {
      label: "Próba na sucho",
      description: "Pokaż tylko, co zostałoby dopisane. Nic nie zmieniaj.",
    },
    days: {
      label: "Dni wstecz",
      description:
        "Ile dni wstecz czytać oba foldery. 2 przy zwykłym przebiegu, więcej, by uzupełnić starsze zgłoszenia.",
    },
    mailboxes: "Skrzynki",
    listed: "Znalezione maile",
    repliesFiled: "Dopisane odpowiedzi",
    answersFiled: "Dopisane odpowiedzi klientów",
    alreadyOnTicket: "Już w zgłoszeniu",
    feedbackCreditsGranted: "Przyznane kredyty za opinię",
    ticketRefs: "Zgłoszenia",
    failedMailboxes: "Niedostępne skrzynki",
    success: {
      title: "Skrzynki zsynchronizowane",
      description: "Każda odpowiedź do klienta jest w zgłoszeniu.",
    },
    taskName: "Zgłoszenia: odpowiedzi ze skrzynek",
    taskDescription:
      "Co 5 minut: dopisuje do zgłoszeń odpowiedzi wysłane ze skrzynek supportu i odpowiedzi klientów na nie.",
    errors: {
      notConfigured: "Ta instancja nie ma skonfigurowanej skrzynki supportu.",
      mailbox:
        "Nie udało się odczytać skrzynek supportu. Sprawdź dziennik błędów.",
    },
  },
  mailIntake: {
    title: "Dopisz odpowiedzi mailowe do zgłoszeń",
    titleShort: "Maile do zgłoszeń",
    description:
      "Czyta nieprzeczytane maile w skrzynce supportu z numerem zgłoszenia, np. [#T-42]. Jeśli nadawcą jest klient ze zgłoszenia, nowy tekst trafia do zgłoszenia jako jego wiadomość, zgłoszenie znów się otwiera, a mail zostaje oznaczony jako przeczytany. Pozostałe maile zostają nieprzeczytane. Działa co 5 minut.",
    dryRun: {
      label: "Próba na sucho",
      description: "Pokaż tylko, co zostałoby dopisane. Nic nie zmieniaj.",
    },
    limit: {
      label: "Maile na przebieg",
      description:
        "Ile najnowszych nieprzeczytanych maili ze zgłoszeń czyta jeden przebieg.",
    },
    scanned: "Przeczytane maile",
    filed: "Dopisane do zgłoszeń",
    skipped: "Zostawione nieprzeczytane",
    ticketRefs: "Zgłoszenia",
    success: {
      title: "Skrzynka sprawdzona",
      description: "Odpowiedzi klientów są w ich zgłoszeniach.",
    },
    taskName: "Zgłoszenia: odpowiedzi z maili",
    taskDescription:
      "Co 5 minut: dopisuje odpowiedzi klientów ze skrzynki supportu do ich zgłoszeń.",
    errors: {
      notConfigured: "Ta instancja nie ma skonfigurowanej skrzynki supportu.",
      mailbox:
        "Nie udało się odczytać skrzynki supportu. Sprawdź dziennik błędów.",
    },
  },
  admin: {
    list: {
      title: "Kolejka supportu",
      titleShort: "Kolejka supportu",
      description:
        "Wszystkie zgłoszenia z formularza kontaktowego i z narzędzia kontaktu AI. Filtruj po statusie, kategorii i priorytecie; otwórz zgłoszenie, żeby odpowiedzieć.",
      countsByStatus: "Zgłoszenia wg statusu",
      summary:
        "{{open}} otwarte · {{waiting}} czeka na klienta · {{done}} załatwione",
      empty: "Brak zgłoszeń dla tych filtrów.",
      search: {
        label: "Szukaj",
        description: "Imię, e-mail, treść wiadomości lub numer zgłoszenia.",
        placeholder: "T-42, imię lub tekst…",
      },
      category: {
        label: "Kategoria",
        description: "Pokaż tylko te kategorie.",
        placeholder: "Wszystkie kategorie",
      },
      priority: {
        label: "Priorytet",
        description: "Pokaż tylko te priorytety.",
        placeholder: "Wszystkie priorytety",
      },
      assignee: {
        label: "Opiekun",
        description: "Pokaż zgłoszenia przypisane do ciebie albo do nikogo.",
        placeholder: "Wszyscy",
      },
      presets: {
        mine: "Moje zgłoszenia",
        unassigned: "Bez opiekuna",
        needsReply: "Czeka na odpowiedź",
        waiting: "Czeka na klienta",
        bugs: "Błędy",
        features: "Pomysły na funkcje",
      },
      success: {
        title: "Kolejka wczytana",
        description: "Kolejka supportu jest aktualna.",
      },
    },
    detail: {
      title: "Zgłoszenie (widok supportu)",
      titleShort: "Zgłoszenie",
      description:
        "Zgłoszenie tak, jak widzi je support: dane klienta, cała rozmowa i notatki wewnętrzne.",
      success: {
        title: "Zgłoszenie wczytane",
        description: "Widzisz rozmowę i notatki.",
      },
    },
    update: {
      assignee: {
        description:
          "Administrator wsparcia, który prowadzi zgłoszenie. Puste pole usuwa przypisanie. Pierwsza odpowiedź na nieprzypisane zgłoszenie przypisuje je odpowiadającemu.",
      },
      title: "Zmień zgłoszenie",
      titleShort: "Zmień zgłoszenie",
      description: "Zmień status, priorytet lub kategorię zgłoszenia.",
      status: {
        description: "Nowy status. Klient zobaczy go w swoim zgłoszeniu.",
      },
      priority: {
        description: "Jak pilne to jest dla supportu.",
      },
      category: {
        description: "Błąd, pomysł na funkcję, pytanie, płatności lub inne.",
      },
      success: {
        title: "Zgłoszenie zaktualizowane",
        description: "Zmiana zapisana.",
      },
    },
    reply: {
      title: "Odpowiedz w zgłoszeniu (support)",
      titleShort: "Odpowiedź supportu",
      description:
        "Odpowiedz na zgłoszenie klienta: odpowiedź zapisze się w zgłoszeniu i pójdzie do klienta mailem z linkiem do niego. Rodzaj 'notatka wewnętrzna' to notatka dla zespołu, 'mail od klienta' dołącza maila, którego klient przysłał. Mail wychodzi ze skrzynki supportu, więc odpowiedź klienta wraca do supportu. Tym narzędziem support odpowiada na zgłoszenia.",
      body: {
        label: "Wiadomość",
        description: "Odpowiedź, notatka albo treść maila od klienta.",
        placeholder: "Napisz odpowiedź…",
      },
      kind: {
        label: "Rodzaj",
        description:
          "Odpowiedź idzie mailem do klienta. Notatka wewnętrzna zostaje w supporcie. Mail od klienta dołącza wiadomość, którą przysłał.",
      },
      status: {
        label: "Status po zapisaniu",
        description:
          "Zostaw puste: odpowiedź ustawia 'czeka na klienta', dołączony mail klienta otwiera zgłoszenie ponownie, notatka nie zmienia statusu.",
      },
      skipFeedbackCredits: {
        label: "Bez kredytów za feedback (spam lub duplikat)",
        description:
          "Zgłoszenia błędów i propozycje funkcji od zalogowanych użytkowników dostają 800 kredytów przy pierwszej odpowiedzi. Zaznacz przy spamie lub duplikacie.",
      },
      feedbackCredits: "Przyznane kredyty za feedback",
      response: {
        mailed: "Odpowiedź zapisana w {{ticketRef}} i wysłana klientowi.",
        noAddress:
          "Odpowiedź zapisana w {{ticketRef}}. Klient nie podał adresu e-mail, więc zobaczy ją tylko w zgłoszeniu.",
        mailFailed:
          "Odpowiedź zapisana w {{ticketRef}}, ale mail do klienta nie doszedł. Sprawdź log błędów i wyślij ponownie.",
        note: "Notatka wewnętrzna zapisana w {{ticketRef}}.",
        userEmail: "Mail klienta dołączony do {{ticketRef}}.",
      },
      success: {
        title: "Zapisano w zgłoszeniu",
        description: "Wiadomość jest w zgłoszeniu.",
      },
    },
  },

  widget: {
    customerSupportActivity: "Zgłoszenia do pomocy technicznej",
    unassigned: "Nikt",
    assigneeMe: "{{name}} (ja)",
    loading: "Wczytuję zgłoszenie…",
    you: "Ty",
    supportBy: "Support · {{name}}",
    noteBy: "Notatka wewnętrzna · {{name}}",
    waitingForYou: "Czeka na twoją odpowiedź",
    waitingHint:
      "Support odpowiedział. Jeśli problem nie jest rozwiązany, odpisz poniżej, a zgłoszenie otworzy się ponownie.",
    markSolved: "Rozwiązane",
    autoResolveHint:
      "Bez odpowiedzi w ciągu {{days}} dni zamkniemy je jako rozwiązane.",
    backToList: "Wszystkie zgłoszenia",
    openedOn: "Otwarte {{date}}",
    send: "Wyślij",
    sending: "Wysyłam…",
    save: "Zapisz",
    saving: "Zapisuję…",
    replyHint: "Support od razu zobaczy twoją odpowiedź.",
    reopenHint: "To zgłoszenie jest zamknięte. Odpowiedź otworzy je ponownie.",
    filters: {
      all: "Wszystkie",
      open: "Otwarte",
      waiting: "Czekają na ciebie",
      done: "Załatwione",
    },
    newTicket: "Nowe zgłoszenie",
    emptyTitle: "Nie masz jeszcze zgłoszeń",
    emptyHint:
      "Tu pojawią się zgłoszenia błędów, pomysły i pytania, które wyślesz do supportu, razem z każdą odpowiedzią.",
    openTicket: "Otwórz zgłoszenie {{ticketRef}}",
    guest: "Gość",
    noEmail: "Brak e-maila",
    noPriority: "Bez priorytetu",
    account: "Konto",
    requester: "Klient",
    triage: "Kwalifikacja",
    mailDelivered: "Wysłano mailem do klienta",
    mailFailed: "Mail do klienta nie doszedł",
    sentByMail: "Wysłane mailem z {{mailbox}}",
    receivedByMail: "Odebrane mailem w {{mailbox}}",
    composer: {
      reply: {
        placeholder: "Odpowiedz klientowi…",
        send: "Wyślij odpowiedź",
        hint: "Trafi na {{email}} i do zgłoszenia.",
        noEmail: "Brak e-maila: klient zobaczy to tylko w zgłoszeniu.",
      },
      note: {
        placeholder: "Notatka dla zespołu supportu…",
        send: "Zapisz notatkę",
      },
      userEmail: {
        placeholder: "Wklej maila od klienta…",
        send: "Dołącz mail klienta",
      },
    },
  },

  email: {
    reply: {
      subject: "{{tag}} Re: {{title}}",
      title: "Support odpowiedział w zgłoszeniu {{ticketRef}}",
      previewText: "Nowa odpowiedź: {{title}}",
      greeting: "Cześć {{name}},",
      intro:
        "support odpowiedział na twoje zgłoszenie {{ticketRef}} ({{title}}):",
      cta: "Otwórz zgłoszenie",
      answerHint:
        "Odpowiedz na stronie zgłoszenia albo po prostu odpisz na tego maila. Zostaw numer zgłoszenia w temacie.",
    },
    userMessage: {
      subject: "{{tag}} Nowa wiadomość od {{name}}: {{title}}",
      title: "Nowa wiadomość w zgłoszeniu {{ticketRef}}",
      previewText: "{{name}} napisał(a) w swoim zgłoszeniu",
      intro:
        "{{name}} dopisał(a) wiadomość do zgłoszenia {{ticketRef}} ({{title}}):",
      cta: "Otwórz zgłoszenie",
    },
  },

  emailTemplates: {
    category: "Zgłoszenia do supportu",
    reply: {
      name: "Odpowiedź w zgłoszeniu",
      description:
        "Odpowiedź supportu dla klienta, z linkiem do zgłoszenia i jego numerem w temacie.",
    },
    userMessage: {
      name: "Zgłoszenie: nowa wiadomość od klienta",
      description:
        "Powiadamia support, że klient dopisał wiadomość do swojego zgłoszenia.",
    },
  },

  errors: {
    assigneeNotSupport:
      "Zgłoszenie może prowadzić tylko administrator wsparcia.",
    ticketNotFound: "Brak zgłoszenia {{ticketId}} na tym koncie.",
    database: "Nie udało się odczytać ani zapisać zgłoszenia: {{error}}",
    messageNotSaved: "Wiadomość nie została zapisana. Spróbuj ponownie.",
    nothingToUpdate: "Podaj status, priorytet lub kategorię do zmiany.",
    validation: {
      title: "Sprawdź dane",
      description: "Niektórych pól brakuje albo są niepoprawne.",
    },
    network: {
      title: "Problem z połączeniem",
      description: "Żądanie nie dotarło do serwera. Spróbuj ponownie.",
    },
    unauthorized: {
      title: "Zaloguj się",
      description: "Zaloguj się, żeby zobaczyć swoje zgłoszenia.",
    },
    forbidden: {
      title: "Brak dostępu",
      description: "Twoje konto nie może tego otworzyć.",
    },
    notFound: {
      title: "Nie znaleziono zgłoszenia",
      description: "To zgłoszenie nie istnieje albo należy do kogoś innego.",
    },
    serverError: {
      title: "Błąd serwera",
      description: "Coś się u nas zepsuło. Spróbuj ponownie za minutę.",
    },
    unknown: {
      title: "Nieoczekiwany błąd",
      description: "Coś poszło nie tak. Spróbuj ponownie.",
    },
    unsavedChanges: {
      title: "Niezapisane zmiany",
      description: "Najpierw wyślij albo odrzuć swoją wiadomość.",
    },
    conflict: {
      title: "Zgłoszenie się zmieniło",
      description:
        "Ktoś właśnie zaktualizował to zgłoszenie. Odśwież stronę i spróbuj ponownie.",
    },
  },
};
