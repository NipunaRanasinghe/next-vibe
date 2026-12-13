import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Odvolania proti vráteniu platieb z bezpečnostných dôvodov",
  customer: {
    title: "Odvolania proti vráteniu platieb",
    description:
      "Pozrite si platby vrátené z bezpečnostných dôvodov a sledujte stav svojich odvolaní.",
    appeal: "Odvolať sa proti vráteniu platby",
    decidedOn: "Rozhodnutie z {{date}}",
    identity: "Spravovať overenie totožnosti pre API",
  },
  submit: {
    title: "Odvolanie proti vráteniu platby",
    description:
      "Napíšte nám, čo sa stalo. Vynechajte čísla kariet a doklady totožnosti.",
    message: "Čo sa stalo?",
    send: "Odoslať odvolanie",
    done: "Vaše odvolanie sme prijali.",
  },
  review: {
    title: "Odvolania proti vráteniu platieb z bezpečnostných dôvodov",
    description:
      "Posúďte odvolania zákazníkov proti vráteniu platieb z bezpečnostných dôvodov.",
    allStatuses: "Všetky stavy",
    clearFilters: "Zrušiť filtre",
    empty: "Zadaným filtrom nezodpovedá žiadne odvolanie.",
    customer: "ID účtu",
    identity: "Overenie totožnosti pre API",
    noIdentity: "Bez záznamu o overení",
    submittedAt: "Dátum prijatia",
    decidedAt: "Dátum rozhodnutia",
    reviewer: "ID osoby, ktorá rozhodla",
    deletedReviewer: "Zrušený účet",
    decide: "Rozhodnúť o odvolaní",
    decideDescription: "Zapíšte výsledok posúdenia aj jeho odôvodnenie.",
    note: "Interná poznámka",
    noteHint: "Zhrňte, z čoho rozhodnutie vychádza. Poznámka zostáva interná.",
    save: "Uložiť rozhodnutie",
    saved: "Rozhodnutie je uložené.",
  },
  fields: {
    transaction: "ID platby",
    status: "Stav",
    page: "Strana",
    more: "Ďalšie výsledky",
    appealId: "ID odvolania",
    decision: "Rozhodnutie",
  },
  status: {
    pending: "Čaká na posúdenie",
    approved: "Vyhovené",
    rejected: "Zamietnuté",
  },
  decision: {
    approve: "Vyhovieť odvolaniu",
    reject: "Zamietnuť odvolanie",
  },
  paging: {
    previous: "Predchádzajúca strana",
    next: "Nasledujúca strana",
  },
  errors: {
    validation: "Skontrolujte údaje a skúste to znova.",
    network: "Spojenie sa prerušilo. Skúste to znova.",
    unauthorized: "Ak chcete pokračovať, prihláste sa.",
    forbidden: "Na posudzovanie odvolaní potrebujete práva správcu.",
    notFound: "Toto odvolanie sme nenašli.",
    ineligible: "Proti vráteniu tejto platby sa nedá odvolať.",
    selfReview: "Vaše odvolanie musí posúdiť iný správca.",
    conflict: "O tomto odvolaní už bolo rozhodnuté.",
    server: "Požiadavku sa nepodarilo vybaviť. Skúste to znova.",
    unsaved: "Máte neuložené zmeny.",
  },
};
