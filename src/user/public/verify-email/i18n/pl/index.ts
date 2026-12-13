import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  category: "Konto",
  title: "Potwierdź e-mail",
  titleShort: "Potwierdź e-mail",
  description:
    "Potwierdź adres e-mail linkiem, który Ci wysłaliśmy. Bez tokenu link zostanie wysłany ponownie.",
  tag: "potwierdz-email",
  token: {
    label: "Token potwierdzający",
    description:
      "Z linku w e-mailu potwierdzającym. Zostaw puste, aby wysłać e-mail ponownie.",
    placeholder: "Token z e-maila",
  },
  response: {
    verified: "Potwierdzono",
    message: "Status",
    email: "E-mail",
    emailChanged: "E-mail zmieniony",
  },
  widget: {
    heroTitle: "Potwierdź e-mail",
    heroDescription: "Jedno kliknięcie i adres jest potwierdzony.",
    confirmButton: "Potwierdź mój e-mail",
    confirming: "Potwierdzanie...",
    doneTitle: "E-mail potwierdzony",
    doneDescription: "Adres potwierdzony. Wszystko gotowe.",
    resend: "Wyślij nowy link",
    continue: "Dalej",
    changedTitle: "E-mail zmieniony",
    changedDescription:
      "Od teraz logujesz się adresem {{email}}. Stary adres nie jest już używany.",
  },
  accountChallenge: {
    settings: "Ustawienia konta",
    prompt:
      "Wpisz sześciocyfrowy kod wysłany na {{email}}. Masz na to 30 minut. Możesz też kliknąć link w wiadomości i zalogować się ponownie.",
    mail: "Potwierdź adres e-mail, klikając poniższy link. Przy logowaniu możesz też wpisać ten kod w ciągu 30 minut.",
    notice:
      "Potwierdź adres e-mail {{email}}. W międzyczasie możesz normalnie korzystać z konta.",
    undeliverable:
      "Nie udało się dostarczyć wiadomości na {{email}}. Jeśli masz otwarte konto, sprawdź adres w ustawieniach. Możesz też skontaktować się z pomocą.",
    invalid:
      "Kod jest błędny lub stracił ważność. Sprawdź ostatnią wiadomość lub poproś o nowy kod.",
    cooldown: "Kolejną wiadomość możesz zamówić po pięciu minutach.",
    dismiss: "Ukryj",
  },
  creditsPrompt: {
    title: "Potwierdź e-mail i odbierz darmowe kredyty",
    description:
      "Kliknij link z naszego maila, a Twoje konto będzie dostawać {{credits}} darmowych kredytów co miesiąc.",
    resend: "Wyślij link ponownie",
    sending: "Wysyłanie...",
    sent: "Link wysłany na {{email}}. Zajrzyj też do spamu.",
  },
  email: {
    subject: "Potwierdź e-mail: {{credits}} darmowych kredytów w {{appName}}",
    title: "Potwierdź e-mail",
    previewText: "Jedno kliknięcie potwierdza adres i włącza darmowe kredyty.",
    greeting: "Cześć {{name}},",
    body: "Twoje konto jest gotowe. Potwierdź ten adres, a co miesiąc dostaniesz {{credits}} darmowych kredytów. Bez karty.",
    newsletter:
      "Ten sam klik potwierdza też Twoją subskrypcję newslettera: konto dostaje co miesiąc dodatkowe {{credits}} darmowych kredytów, dopóki subskrybujesz.",
    button: "Potwierdź i odbierz kredyty",
    reminder: {
      subject: "{{credits}} darmowych kredytów wciąż na Ciebie czeka",
      previewText: "Jedno kliknięcie w link je odblokuje.",
      body: "Wczoraj powstało Twoje konto w {{appName}}, ale ten adres nie jest jeszcze potwierdzony. Do tego czasu {{credits}} darmowych kredytów miesięcznie jest wstrzymanych. Wystarczy jedno kliknięcie.",
    },
    expiry:
      "Link działa przez {{days}} dni. Jeśli nie zakładałeś konta, zignoruj tę wiadomość.",
    signoff: "Zespół {{appName}}",
  },
  emailTemplates: {
    name: "Potwierdzenie e-maila",
    description:
      "Wysyłany po rejestracji i na żądanie, aby potwierdzić e-mail konta",
    category: "Konto",
  },
  errors: {
    emailTaken:
      "Ten adres należy już do innego konta. Twój e-mail się nie zmienił.",
    invalidToken:
      "Ten link jest nieprawidłowy lub wygasł. Poproś o nowy w Ustawieniach.",
    userNotFound: "Nie znaleziono konta.",
    failed: "Nie udało się potwierdzić e-maila.",
    needLogin: "Zaloguj się, aby wysłać e-mail potwierdzający ponownie.",
    validation: {
      title: "Błąd walidacji",
      description: "Sprawdź dane i spróbuj ponownie",
    },
    unauthorized: {
      title: "Brak autoryzacji",
      description: "Zaloguj się, aby wysłać e-mail potwierdzający ponownie",
    },
    server: {
      title: "Błąd serwera",
      description: "Potwierdzenie nie powiodło się z powodu błędu serwera",
    },
    unknown: {
      title: "Nieznany błąd",
      description: "Wystąpił nieoczekiwany błąd",
    },
    network: {
      title: "Błąd sieci",
      description: "Połączenie sieciowe nie powiodło się",
    },
    forbidden: {
      title: "Dostęp zabroniony",
      description: "Nie masz uprawnień do tej akcji",
    },
    notFound: {
      title: "Nie znaleziono",
      description: "Nie znaleziono konta",
    },
    unsavedChanges: {
      title: "Niezapisane zmiany",
      description: "Masz niezapisane zmiany",
    },
    conflict: {
      title: "Konflikt",
      description: "Wystąpił konflikt",
    },
  },
  success: {
    title: "Gotowe",
    description: "Potwierdzenie e-maila zaktualizowane",
    verified: "Twój e-mail jest potwierdzony.",
    alreadyVerified: "Twój e-mail jest już potwierdzony.",
    emailChanged: "Gotowe. Twój e-mail to teraz {{email}}.",
    sent: "Wysłano e-mail potwierdzający. Sprawdź skrzynkę.",
  },
};
