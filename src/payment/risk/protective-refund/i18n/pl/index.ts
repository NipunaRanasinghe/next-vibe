import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  title: "Zwrot w ramach ochrony płatności",
  description:
    "Zwróć wszystkie płatności z konta lub wybrane płatności. Zakończ powiązane subskrypcje i usuń niewykorzystane kredyty z tych zakupów.",
  account: "Identyfikator konta",
  payments: "Identyfikatory płatności",
  resume: "Identyfikator sprawy do wznowienia",
  validation: "Podaj konto, listę płatności lub sprawę do wznowienia.",
  confirm: "Potwierdź zwrot",
  case: "Sprawa zwrotu",
  complete: "Zwrot zakończony",
  pending: "Niektóre działania są jeszcze w toku",
  mailSent: "Wiadomość do klienta wysłana",
  mailPending: "Wiadomość do klienta oczekuje",
  mailUnconfirmed: "Dostarczenie wiadomości niepotwierdzone",
  email: {
    subject: "Zwróciliśmy Twoje płatności",
    refunded:
      "Nie udało nam się potwierdzić płatności kartą, dlatego zwróciliśmy w całości {{amount}}.",
    free: "Nadal możesz korzystać z bezpłatnego planu.",
    crypto: "Zapłać kryptowalutą",
    reply:
      "Jeśli to Twoja karta, odpowiedz na tę wiadomość. Sprawdzimy sprawę.",
  },
};
