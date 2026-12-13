import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Odwołania od zwrotów ze względów bezpieczeństwa",
  customer: {
    title: "Odwołania od zwrotów",
    description:
      "Sprawdź płatności zwrócone ze względów bezpieczeństwa i zobacz, na jakim etapie są Twoje odwołania.",
    appeal: "Odwołaj się od zwrotu",
    decidedOn: "Data decyzji: {{date}}",
    identity: "Zarządzaj weryfikacją tożsamości na potrzeby API",
  },
  submit: {
    title: "Odwołaj się od zwrotu",
    description:
      "Opisz nam sytuację. Pomiń numery kart i dokumenty tożsamości.",
    message: "Co się stało?",
    send: "Wyślij odwołanie",
    done: "Twoje odwołanie wpłynęło.",
  },
  review: {
    title: "Odwołania od zwrotów ze względów bezpieczeństwa",
    description:
      "Rozpatruj odwołania klientów od zwrotów ze względów bezpieczeństwa.",
    allStatuses: "Wszystkie statusy",
    clearFilters: "Wyczyść filtry",
    empty: "Brak odwołań spełniających te warunki.",
    customer: "Identyfikator konta",
    identity: "Weryfikacja tożsamości na potrzeby API",
    noIdentity: "Brak weryfikacji",
    submittedAt: "Data wpływu",
    decidedAt: "Data decyzji",
    reviewer: "Identyfikator osoby rozpatrującej",
    deletedReviewer: "Konto usunięte",
    decide: "Rozpatrz odwołanie",
    decideDescription: "Zapisz wynik rozpatrzenia i uzasadnienie decyzji.",
    note: "Notatka wewnętrzna",
    noteHint:
      "Wskaż, na czym opierasz decyzję. Notatka jest widoczna wewnętrznie.",
    save: "Zapisz decyzję",
    saved: "Decyzja została zapisana.",
  },
  fields: {
    transaction: "Identyfikator płatności",
    status: "Status",
    page: "Strona",
    more: "Więcej wyników",
    appealId: "Identyfikator odwołania",
    decision: "Decyzja",
  },
  status: {
    pending: "Czeka na rozpatrzenie",
    approved: "Uwzględnione",
    rejected: "Odrzucone",
  },
  decision: {
    approve: "Uwzględnij odwołanie",
    reject: "Odrzuć odwołanie",
  },
  paging: {
    previous: "Poprzednia strona",
    next: "Następna strona",
  },
  errors: {
    validation: "Sprawdź pola i spróbuj ponownie.",
    network: "Połączenie zostało przerwane. Spróbuj ponownie.",
    unauthorized: "Zaloguj się, aby kontynuować.",
    forbidden:
      "Do rozpatrywania odwołań potrzebujesz uprawnień administratora.",
    notFound: "Nie udało się znaleźć tego odwołania.",
    ineligible: "Od zwrotu tej płatności nie można się odwołać.",
    selfReview: "Twoje odwołanie musi rozpatrzyć inny administrator.",
    conflict: "Decyzja w sprawie tego odwołania już zapadła.",
    server: "Nie udało się obsłużyć żądania. Spróbuj ponownie.",
    unsaved: "Masz niezapisane zmiany.",
  },
};
