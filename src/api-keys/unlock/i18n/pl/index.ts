import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Dostęp do API",
  enums: {
    unlockSource: {
      noCardPayment: "Brak płatności kartą",
      waitingPeriod: "Okres oczekiwania minął",
      verified: "Dokument sprawdzony",
      admin: "Konto administratora",
      locked: "Ograniczony",
    },
    verificationStatus: {
      pending: "Czeka na sprawdzenie",
      approved: "Zatwierdzona",
      rejected: "Odrzucona",
    },
    verificationKind: {
      idCheck: "Weryfikacja dokumentu",
      appeal: "Prośba o ponowne sprawdzenie",
    },
    unlockHold: {
      paymentRisk: "Płatność kartą wymaga potwierdzenia tożsamości",
      rejectedCheck: "Weryfikacja odrzucona",
      awaitingCardPayment: "Po zwrocie: czeka na nową płatność kartą",
    },
    documentType: {
      passport: "Paszport",
      idCard: "Dowód osobisty",
      drivingLicence: "Prawo jazdy",
    },
    rejectReason: {
      nameMismatch:
        "imię i nazwisko nie zgadzają się z danymi z płatności kartą",
      unreadable: "zdjęcie jest zbyt rozmazane albo ucięte, żeby je odczytać",
      notAnId:
        "plik nie przedstawia paszportu, dowodu osobistego ani prawa jazdy",
      expired: "dokument stracił ważność",
      other: "na tym zdjęciu nie dało się tego potwierdzić",
    },
    decision: {
      approve: "Zatwierdź",
      reject: "Odrzuć",
    },
  },
  errors: {
    validation: {
      title: "Sprawdź dane",
      description: "Brakuje niektórych pól albo są nieprawidłowe.",
    },
    unauthorized: {
      title: "Najpierw się zaloguj",
      description:
        "Zaloguj się, żeby zobaczyć albo odblokować swój dostęp do API.",
    },
    server: {
      title: "Coś nie działa po naszej stronie",
      description: "Nie udało się tego dokończyć. Spróbuj za minutę.",
    },
    unknown: {
      title: "Nieoczekiwany błąd",
      description: "Coś poszło nie tak. Spróbuj ponownie.",
    },
    network: {
      title: "Brak połączenia",
      description: "Sprawdź połączenie i spróbuj ponownie.",
    },
    forbidden: {
      title: "Brak uprawnień",
      description: "Twoje konto nie może tego zrobić.",
    },
    notFound: {
      title: "Nie znaleziono",
      description: "Nie znaleźliśmy tego konta ani tej weryfikacji.",
    },
    conflict: {
      title: "Teraz się nie da",
      description:
        "To koliduje z aktualnym stanem. Odśwież stronę i spróbuj ponownie.",
    },
    unsaved: {
      title: "Niezapisane zmiany",
      description: "Najpierw wyślij albo odrzuć zmiany.",
    },
  },
  status: {
    title: "Odblokowanie API",
    titleShort: "Odblokowanie API",
    description:
      "Dlaczego korzystanie z API jest ograniczone, kiedy się odblokuje i jak odblokować je od razu, weryfikując dokument tożsamości.",
    response: {
      status: "Status odblokowania",
    },
    success: {
      title: "Status wczytany",
      description: "Twój status odblokowania API jest aktualny.",
    },
    widget: {
      paymentRiskTitle: "Potwierdź tożsamość, by korzystać z API",
      paymentRiskWhy:
        "Zdarzało się, że ktoś kupował kredyty kradzioną kartą. Dlatego dostęp do API odblokujemy po potwierdzeniu tożsamości albo uznaniu odwołania, a z czatu możesz nadal korzystać.",
      paymentRiskError:
        "Żeby zapobiegać zakupom kredytów kradzionymi kartami, prosimy Cię o potwierdzenie tożsamości na stronie {{url}}.",
      paymentRiskVerify: "Rozpocznij weryfikację tożsamości",
      paymentRiskSupport: "Skontaktuj się z nami w sprawie weryfikacji",
      lockedTitle: "Na razie z API korzystasz w ograniczonym zakresie",
      why: "Zdarzały się zakupy kredytów kradzionymi kartami, dlatego pełny dostęp do API otrzymasz po {{days}} dniach od pierwszej płatności kartą. Możesz odblokować go wcześniej, potwierdzając tożsamość.",
      meanwhile:
        "W czasie oczekiwania API i połączone instancje korzystają ze wspólnej puli kredytów ({{cap}}). Tutaj na czacie nadal możesz korzystać ze swoich kredytów.",
      usedInWindow:
        "API i połączone instancje wykorzystały {{spent}} z {{cap}} wspólnych kredytów",
      trusted:
        "Do tego {{credits}} kredytów z płatności kryptowalutami lub prezentów, które API może wykorzystać w całości.",
      unlocksAt: "Odblokuje się automatycznie {{date}} ({{remaining}}).",
      remainingDays: "pozostało dni: {{count}}",
      remainingHours: "pozostało godzin: {{count}}",
      whyNoId:
        "Zdarzały się zakupy kredytów kradzionymi kartami, dlatego pełny dostęp do API otrzymasz po {{days}} dniach od pierwszej płatności kartą.",
      afterRefund:
        "Płatność na tym koncie została zwrócona albo zakwestionowana. Pełne API odblokuje się {{days}} dni po twojej następnej płatności kartą. Płatności kryptowalutą działają w API od razu.",
      rejectedHold:
        "Twoja weryfikacja została odrzucona, więc to konto nie odblokuje się samo. Możesz poprosić nas o ponowne sprawdzenie tej decyzji.",
      appealPending:
        "Odwołanie wpłynęło {{date}}. Ktoś z naszego zespołu je rozpatrzy i napisze do Ciebie z wynikiem.",
      appealRejected: "Sprawdziliśmy twoją prośbę i nie możemy odblokować API.",
      appealRejectedReason:
        "Sprawdziliśmy twoją prośbę i nie możemy odblokować API: {{reason}}.",
      appealHint:
        "Coś nam umknęło? Napisz, co powinniśmy wiedzieć, a ktoś z naszego zespołu wróci do Twojej sprawy.",
      appealCta: "Poproś o ponowne sprawdzenie",
      appealLater: "Kolejną prośbę możesz wysłać od {{date}}.",
      idCheckSoon: "Weryfikacja dokumentu już wkrótce.",
      code: "Twój kod do selfie:",
      codeHow:
        "Napisz ten kod ręcznie na kartce. Potem zrób selfie, trzymając dokument i kartkę tak, żeby twarz, dokument i kod były czytelne. Przykład: kartka z napisem {{example}} obok paszportu.",
      codeExpires: "Ważny do {{date}}. Potem dostaniesz nowy kod.",
      pending:
        "Zgłoszenie wpłynęło {{date}}. Nasza asystentka AI Thea je sprawdzi, a wynik wyślemy Ci e-mailem.",
      rejected: "Twoja weryfikacja dokumentu została odrzucona: {{reason}}.",
      verifyCta: "Odblokuj teraz weryfikacją dokumentu",
      unlockedTitle: "Pełny dostęp do API",
      source: {
        noCardPayment:
          "Na tym koncie nie ma płatności kartą, więc nie ma czego odblokowywać.",
        waitingPeriod:
          "Odblokowane: od twojej pierwszej płatności kartą minęło ponad {{days}} dni.",
        verified: "Odblokowane dzięki zatwierdzonej weryfikacji dokumentu.",
        appeal: "Odblokowane po sprawdzeniu twojej prośby.",
        admin: "Konto administratora: bez ograniczeń.",
      },
      loading: "Wczytywanie statusu API…",
      remoteRiskError:
        "Żeby zapobiegać zakupom kredytów kradzionymi kartami, połączony dostawca prosi Cię o potwierdzenie tożsamości na stronie {{url}}.",
      remoteAllowanceError:
        "Połączony dostawca ogranicza zużycie kredytów, żeby zapobiegać zakupom kradzionymi kartami, a pozostała pula ({{remaining}}) nie wystarczy na to żądanie ({{url}}).",
      remoteVerify: "Przejdź do weryfikacji",
      remoteReviewPrivacy:
        "Asystentka AI Thea sprawdza dokument i selfie na podstawie płatności kartą i kodu jednorazowego, a decyzja rozpoczyna usuwanie zdjęć ze skrzynki do weryfikacji.",
      reviewPrivacy:
        "Nasza asystentka AI Thea sprawdza dokument i selfie na podstawie płatności kartą i kodu jednorazowego. Po decyzji rozpoczyna się usuwanie zdjęć ze skrzynki do weryfikacji, a Ty możesz poprosić pracownika o ponowne rozpatrzenie sprawy.",
      remoteErrorWithPrivacy: "{{reason}} {{privacy}}",
    },
  },
  submit: {
    title: "Odblokuj API weryfikacją dokumentu",
    titleShort: "Weryfikacja dokumentu",
    description:
      "Sprawdzamy dokumenty, bo zdarzały się zakupy kredytów kradzionymi kartami. Nasza asystentka AI Thea sprawdza dokument i selfie na podstawie płatności kartą i jednorazowego kodu, a decyzja rozpoczyna usuwanie zdjęć ze skrzynki do weryfikacji.",
    intro:
      "Sprawdzamy dokumenty, bo zdarzały się zakupy kredytów kradzionymi kartami. Prześlij zdjęcie paszportu, dowodu osobistego lub prawa jazdy oraz selfie z dokumentem i kodem.",
    privacy: {
      title: "Co dzieje się z twoim zdjęciem",
      aiReview:
        "Nasza asystentka AI Thea sprawdza, czy dane z dokumentu zgadzają się z danymi płatności kartą, porównuje twarz na selfie ze zdjęciem w dokumencie i odczytuje odręczny kod. Na tej podstawie podejmuje decyzję.",
      provider:
        "Dane do weryfikacji, w tym zdjęcia, przetwarza Anthropic (USA) bezpośrednio lub za pośrednictwem OpenRouter.",
      human:
        "Jeśli Thea odrzuci weryfikację, możesz tutaj poprosić osobę z naszego zespołu o ponowne rozpatrzenie sprawy.",
      noStorage:
        "Zdjęcia trafiają do naszej skrzynki do weryfikacji. W bazie danych zapisujemy przebieg weryfikacji.",
      deletion:
        "Decyzja uruchamia usuwanie e-maila ze zdjęciami ze skrzynki do weryfikacji. Zachowujemy zapis weryfikacji i cyfrowy odcisk dokumentu, żeby wykryć tę samą kopię pliku na kilku kontach.",
      redact:
        "Możesz zasłonić numer dokumentu. Zostaw widoczne imię i nazwisko, zdjęcie, rodzaj dokumentu i termin jego ważności.",
      linkPrefix: "Wszystkie szczegóły:",
      link: "Polityka prywatności, weryfikacja tożsamości dla API",
    },
    fields: {
      documentType: {
        label: "Dokument",
        description: "Jaki dokument jest na zdjęciu.",
      },
      document: {
        label: "Zdjęcie dokumentu",
        description:
          "JPG, PNG, WebP, HEIC lub PDF, do 8 MB. Strona z imieniem, nazwiskiem i zdjęciem.",
        validation: {
          required: "Dodaj zdjęcie dokumentu.",
          tooLarge: "Plik jest większy niż 8 MB.",
        },
      },
      selfie: {
        label: "Selfie z dokumentem i kodem",
        description:
          "Ty z dokumentem obok kartki, na której ręcznie napisano twój jednorazowy kod ze strony z kluczami API. JPG, PNG, WebP albo HEIC, do 8 MB.",
        validation: {
          required: "Dodaj selfie z dokumentem i kodem.",
        },
      },
      consent: {
        label:
          "Zgadzam się, by asystentka AI Thea sprawdziła zdjęcie mojego dokumentu i dane płatności kartą oraz zdecydowała o dostępie do API. Zdjęcia i dane do weryfikacji przetwarza Anthropic (USA), a o ponowne rozpatrzenie mogę poprosić osobę z zespołu.",
        description:
          "Zgoda jest wymagana na podstawie art. 6 ust. 1 lit. a i art. 22 ust. 2 lit. c RODO. Możesz ją wycofać w każdej chwili.",
        validation: {
          required: "Zaznacz pole, żeby Thea mogła sprawdzić twój dokument.",
        },
      },
      biometricConsent: {
        label:
          "Zgadzam się, by Thea porównała moją twarz na selfie ze zdjęciem w dokumencie. Może się to wiązać z przetwarzaniem danych biometrycznych.",
        description:
          "Wymagana jest osobna zgoda (art. 9 ust. 2 lit. a RODO). Po decyzji rozpoczyna się usuwanie selfie ze skrzynki do weryfikacji.",
        validation: {
          required:
            "Zaznacz pole, żeby Thea mogła porównać selfie z dokumentem.",
        },
      },
    },
    response: {
      verificationId: "Weryfikacja",
      status: "Status",
    },
    backButton: "Wstecz",
    submitButton: {
      label: "Wyślij do sprawdzenia",
      loading: "Wysyłanie…",
    },
    success: {
      title: "Weryfikacja wysłana",
      description:
        "Nasza asystentka AI Thea sprawdzi zdjęcia na podstawie płatności kartą i kodu. Wynik wyślemy Ci e-mailem.",
    },
    done: "Dziękujemy za zdjęcia. Nasza asystentka AI Thea sprawdzi je na podstawie płatności kartą i kodu, a wynik wyślemy Ci e-mailem.",
    errors: {
      alreadyUnlocked:
        "Twój dostęp do API jest już odblokowany. Weryfikacja nie jest potrzebna.",
      alreadyPending:
        "Weryfikacja jest już wysłana. Poczekaj na wynik, zanim wyślesz kolejną.",
      badDocument:
        "Nie możemy odczytać tego pliku. Wyślij JPG, PNG, WebP, HEIC lub PDF do 8 MB.",
      badSelfie:
        "Nie możemy odczytać selfie. Wyślij JPG, PNG, WebP lub HEIC do 8 MB.",
      mailFailed:
        "Nie udało się przesłać zdjęć do skrzynki do weryfikacji. Spróbuj ponownie za kilka minut.",
      disabled:
        "Przesłanie dokumentu tożsamości jest teraz niedostępne. Dalsze kroki znajdziesz na stronie „Klucze API”.",
      useAppeal:
        "Twoja weryfikacja została odrzucona. Zamiast wysyłać nową, poproś o ponowne sprawdzenie.",
      selfieRequired:
        "Dodaj selfie z dokumentem i ręcznie napisanym kodem. Potrzebujemy obu zdjęć.",
      codeExpired:
        "Twój kod wygasł. Odśwież stronę, żeby dostać nowy kod, i zrób selfie jeszcze raz.",
    },
  },
  appeal: {
    title: "Poproś o ponowne sprawdzenie weryfikacji",
    titleShort: "Ponowne sprawdzenie",
    description:
      "Sprawdzamy dokumenty, bo zdarzały się zakupy kredytów kradzionymi kartami. Jeśli odrzuciliśmy zgłoszenie, możesz poprosić osobę z naszego zespołu o ponowne rozpatrzenie sprawy.",
    intro:
      "Sprawdzamy dokumenty, bo zdarzały się zakupy kredytów kradzionymi kartami. Napisz, co powinniśmy wiedzieć, a ktoś z naszego zespołu rozpatrzy Twoje odwołanie.",
    privacy: {
      decision:
        "Odwołanie rozpatruje osoba z naszego zespołu. Nowe zdjęcia służą do sprawdzenia płatności kartą, a przy porównaniu może pomóc nasza asystentka AI Thea.",
      deletion:
        "Po decyzji rozpoczyna się usuwanie nowych zdjęć ze skrzynki do weryfikacji. Zachowujemy Twoją wiadomość i zapis weryfikacji, w tym cyfrowy odcisk pliku, jeśli prześlesz nowy dokument.",
    },
    fields: {
      message: {
        label: "Twoja wiadomość",
        description: "Od 10 do 1000 znaków. Co powinniśmy wiedzieć?",
        placeholder: "Karta należy do mojej partnerki, dzielimy to konto.",
        validation: {
          tooShort: "Napisz co najmniej 10 znaków.",
          tooLong: "Zmieść się w 1000 znakach.",
        },
      },
      documentType: {
        label: "Dokument (opcjonalnie)",
        description: "Jaki dokument jest na nowym zdjęciu.",
      },
      document: {
        label: "Nowe zdjęcie dokumentu (opcjonalnie)",
        description:
          "JPG, PNG, WebP, HEIC albo PDF, do 8 MB. Tylko jeśli nowe zdjęcie coś wnosi.",
      },
      consent: {
        label:
          "Zgadzam się, by unbottled.ai sprawdziło moje nowe zdjęcia i dane płatności kartą na potrzeby odwołania. Decyzję podejmuje osoba z zespołu, a asystentka AI Thea może pomóc w sprawdzeniu danych za pośrednictwem Anthropic (USA).",
        description: "Wymagane tylko, gdy dodajesz zdjęcie.",
      },
    },
    response: {
      verificationId: "Prośba o sprawdzenie",
      status: "Status",
    },
    backButton: "Wstecz",
    submitButton: {
      label: "Wyślij prośbę",
      loading: "Wysyłanie...",
    },
    success: {
      title: "Prośba wysłana",
      description:
        "Ktoś z naszego zespołu przeczyta Twoją wiadomość i wyśle Ci wynik e-mailem.",
    },
    done: "Dziękujemy za opis sprawy. Ktoś z naszego zespołu rozpatrzy odwołanie i wyśle Ci wynik e-mailem.",
    errors: {
      notRejected:
        "O ponowne sprawdzenie można poprosić tylko po odrzuconej weryfikacji.",
      alreadyPending:
        "Masz już prośbę, która czeka na decyzję. Poczekaj na wynik, zanim wyślesz kolejną.",
      cooldown: "Kolejną prośbę możesz wysłać od {{date}}.",
      documentDisabled:
        "Przesyłanie zdjęć nie jest jeszcze dostępne. Wyślij wiadomość bez zdjęcia.",
      documentTypeRequired: "Wybierz, jaki dokument jest na zdjęciu.",
      mailFailed:
        "Nie udało się przesłać odwołania do skrzynki do weryfikacji. Spróbuj ponownie za kilka minut.",
    },
  },
  review: {
    list: {
      title: "Weryfikacje do sprawdzenia",
      titleShort: "Weryfikacje",
      description:
        "Weryfikacja dokumentów i odwołania pomagają ograniczyć zakupy kradzionymi kartami. Zdjęcia dokumentów i selfie są w skrzynce do weryfikacji.",
      response: {
        pending: "Czeka na decyzję",
      },
      success: {
        title: "Lista wczytana",
        description: "Te weryfikacje czekają na decyzję.",
      },
      widget: {
        empty: "Brak weryfikacji do sprawdzenia.",
        submitted: "Wysłano {{date}}",
        selfie: "dołączone selfie",
        sameDocument: "Identyczny plik z innych kont: {{count}}",
        approve: "Zatwierdź",
        reject: "Odrzuć",
        noDocument: "bez dokumentu",
        message: "Wiadomość: {{message}}",
        code: "kod {{code}}",
      },
    },
    decide: {
      title: "Rozstrzygnij weryfikację",
      titleShort: "Decyzja",
      description:
        "Zatwierdź lub odrzuć zgłoszenie bądź odwołanie. Zapisanie decyzji uruchamia próbę usunięcia wiadomości z załącznikami ze skrzynki do weryfikacji.",
      fields: {
        verificationId: {
          label: "Weryfikacja",
          description: "ID z tematu maila do weryfikacji.",
        },
        decision: {
          label: "Decyzja",
          description: "Zatwierdzenie od razu odblokowuje API.",
        },
        rejectReason: {
          label: "Powód (przy odrzuceniu)",
          description:
            "Wymagany przy weryfikacji dokumentu, opcjonalny przy prośbie o ponowne sprawdzenie. Użytkownik zobaczy go w mailu z wynikiem.",
        },
      },
      response: {
        status: "Status",
        decidedAt: "Data decyzji",
        documentDeleted: "Mail do weryfikacji usunięty",
      },
      backButton: "Wstecz",
      submitButton: {
        label: "Zapisz decyzję",
        loading: "Zapisywanie…",
      },
      success: {
        title: "Decyzja zapisana",
        description: "Użytkownik dostanie maila z wynikiem.",
      },
      widget: {
        deleted:
          "Usunęliśmy wiadomość i jej załączniki ze skrzynki do weryfikacji.",
        notDeleted:
          "Usunięcie wiadomości ze skrzynki do weryfikacji nie zostało potwierdzone. Usuń ją ręcznie w tej skrzynce.",
      },
      errors: {
        reasonRequired: "Wybierz powód odrzucenia.",
        notPending:
          "Ta weryfikacja nie istnieje albo została już rozstrzygnięta.",
      },
    },
  },
  mail: {
    approved: {
      subject: "Twój dostęp do API jest odblokowany",
      greeting: "Cześć {{name}},",
      body: "Potwierdziliśmy Twoją tożsamość. Możesz już korzystać ze wszystkich kredytów przez API.",
    },
    rejected: {
      subject: "Twoja weryfikacja nie przeszła",
      greeting: "Cześć {{name}},",
      body: "Nie udało się potwierdzić Twojej tożsamości, ponieważ {{reason}}.",
      next: "Na stronie z kluczami API możesz poprosić o ponowne sprawdzenie tej decyzji. Twoje kredyty dalej działają w czacie.",
    },
    appealApproved: {
      subject: "Twój dostęp do API jest odblokowany",
      greeting: "Cześć {{name}},",
      body: "Uznaliśmy Twoje odwołanie. Możesz już korzystać ze wszystkich kredytów przez API.",
    },
    appealRejected: {
      subject: "Twoja prośba o ponowne sprawdzenie nie przeszła",
      greeting: "Cześć {{name}},",
      body: "Rozpatrzyliśmy Twoje odwołanie, ale nie mogliśmy odblokować dostępu do API.",
      reason: "Powód: {{reason}}.",
      next: "Kolejną prośbę możesz wysłać od {{date}} na stronie z kluczami API. Twoje kredyty dalej działają w czacie.",
    },
    deleted:
      "Po decyzji usunęliśmy zdjęcie dokumentu i selfie z naszej skrzynki do weryfikacji.",
    link: "Twoje klucze API: {{url}}",
    idReview:
      "Sprawdzamy dokumenty, bo zdarzały się zakupy kredytów kradzionymi kartami. Nasza asystentka AI Thea sprawdziła dokument i selfie na podstawie płatności kartą i kodu jednorazowego.",
    appealReview:
      "Sprawdzamy dokumenty, bo zdarzały się zakupy kredytów kradzionymi kartami. Twoje odwołanie rozpatrzyła osoba z naszego zespołu.",
    appealPhotoReview:
      "Wykorzystaliśmy przesłane nowe zdjęcia, by sprawdzić płatność kartą.",
    deletionUnconfirmed:
      "Nie udało nam się potwierdzić usunięcia zdjęcia dokumentu i selfie z naszej skrzynki do weryfikacji.",
  },
};
