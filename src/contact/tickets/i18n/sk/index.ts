import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tags: {
    supportTickets: "Tikety podpory",
    bugReports: "Nahlásené chyby",
    featureRequests: "Návrhy funkcií",
    supportQueue: "Fronta podpory",
  },

  enums: {
    assignee: {
      me: "Pridelené mne",
      unassigned: "Nepridelené",
    },
    category: {
      bug: "Chyba",
      featureRequest: "Návrh funkcie",
      question: "Otázka",
      billing: "Fakturácia",
      other: "Iné",
    },
    author: {
      user: "Zákazník",
      support: "Podpora",
      note: "Interná poznámka",
    },
    replyKind: {
      reply: "Odpoveď zákazníkovi",
      note: "Interná poznámka",
      userEmail: "E-mail od zákazníka",
    },
  },

  /** Contact status values, labelled in this scope too. */
  status: {
    new: "Otvorené",
    inProgress: "Spracúva sa",
    waitingForUser: "Čaká na zákazníka",
    resolved: "Vyriešené",
    closed: "Uzatvorené",
  },
  /** Contact priority values, labelled in this scope too. */
  priority: {
    low: "Nízka",
    medium: "Stredná",
    high: "Vysoká",
    urgent: "Naliehavá",
  },
  /** Contact form subjects, labelled in this scope too. */
  subject: {
    helpSupport: "Pomoc a podpora",
    generalInquiry: "Všeobecná otázka",
    technicalSupport: "Technická podpora",
    accountQuestion: "Otázka k účtu",
    billingQuestion: "Otázka k fakturácii",
    salesInquiry: "Obchodná otázka",
    featureRequest: "Návrh funkcie",
    bugReport: "Nahlásenie chyby",
    feedback: "Spätná väzba",
    complaint: "Sťažnosť",
    partnership: "Partnerstvo",
    other: "Iné",
  },

  fields: {
    assignee: "Pridelené",
    supportAgents: "Tím podpory",
    accessToken: {
      label: "Prístupový token",
      description:
        "Z odkazu na tiket v maile od podpory. Otvorí iba tento tiket, bez prihlásenia.",
    },
    id: "ID",
    ticketId: {
      label: "Tiket",
      description: "Číslo tiketu, napríklad T-42, alebo ID tiketu.",
      placeholder: "T-42",
    },
    ticketRef: "Tiket",
    ticketUrl: "Odkaz na tiket",
    title: "Názov",
    category: "Kategória",
    status: "Stav",
    priority: "Priorita",
    subject: "Predmet z kontaktného formulára",
    messageCount: "Správy",
    lastMessagePreview: "Posledná správa",
    lastMessageAuthor: "Naposledy písal",
    lastActivityAt: "Posledná aktivita",
    createdAt: "Otvorené",
    authorType: "Od",
    authorName: "Meno",
    body: "Správa",
    emailDelivered: "E-mail doručený",
    sourceMailbox: "Schránka",
    requesterName: "Zákazník",
    requesterEmail: "E-mail",
    isGuest: "Hosť",
    waitingOnSupport: "Čaká na odpoveď",
    userId: "ID používateľa",
    leadId: "ID leadu",
    locale: "Jazyk",
    page: "Odoslané zo stránky",
  },

  list: {
    title: "Moje tikety podpory",
    titleShort: "Tikety podpory",
    description:
      "Vaše nahlásené chyby, návrhy funkcií a otázky na podporu so stavom a poslednou odpoveďou. Odpovede hľadajte tu, nie v e-mailovej schránke.",
    openCount: "Otvorené tikety",
    status: {
      label: "Stav",
      description: "Zobraziť len tikety s týmito stavmi.",
      placeholder: "Všetky stavy",
    },
    success: {
      title: "Tikety načítané",
      description: "Vaše tikety podpory sú aktuálne.",
    },
  },

  detail: {
    title: "Tiket podpory",
    titleShort: "Tiket",
    description:
      "Jeden z vašich tiketov s celou konverzáciou: vaše správy a všetky odpovede podpory.",
    success: {
      title: "Tiket načítaný",
      description: "Zobrazuje sa celá konverzácia.",
    },
  },

  reply: {
    title: "Odpovedať na tiket podpory",
    titleShort: "Odpovedať",
    description:
      "Pridajte správu k svojmu tiketu. Vyriešený alebo uzatvorený tiket sa znova otvorí a podpora vašu správu dostane.",
    message: {
      label: "Správa",
      description: "Čo chcete podpore povedať.",
      placeholder: "Napíšte odpoveď…",
    },
    response: {
      success: "Vaša správa je v tikete {{ticketRef}}. Podpora ju už má.",
    },
    success: {
      title: "Správa odoslaná",
      description: "Podpora vašu správu dostala.",
    },
  },

  resolve: {
    title: "Označiť tiket podpory ako vyriešený",
    titleShort: "Označiť ako vyriešený",
    description:
      "Potvrďte, že váš tiket podpory je vyriešený. Prejde do stavu vyriešený; nová správa ho znova otvorí.",
    response: {
      success:
        "Tiket {{ticketRef}} je vyriešený. Kedykoľvek doň napíšte a znova sa otvorí.",
    },
    success: {
      title: "Tiket vyriešený",
      description: "Teší nás, že to funguje. Tiket je uzavretý ako vyriešený.",
    },
  },

  autoResolve: {
    title: "Automaticky vyriešiť tikety bez odpovede",
    titleShort: "Automatické riešenie tiketov",
    description:
      "Označí ako vyriešené tikety, ktoré čakajú na zákazníka a 7 dní nemajú odpoveď. Ak zákazník napíše neskôr, tiket sa znova otvorí. Beží denne.",
    dryRun: {
      label: "Skúšobný beh",
      description: "Iba spočíta tikety na vyriešenie, nič nemení.",
    },
    resolved: "Vyriešené",
    due: "Na vyriešenie",
    success: {
      title: "Kontrola dokončená",
      description: "Tikety bez odpovede sú vyriešené.",
    },
    taskName: "Tikety podpory: automatické riešenie",
    taskDescription:
      "Denne: vyrieši tikety, ktoré 7 dní čakajú na zákazníka bez odpovede.",
  },

  notes: {
    feedbackNoAccount:
      "Tiket nemá účet, preto sa 800 kreditov za spätnú väzbu nepridelilo. Vypýtajte si e-mail účtu a pridelte ich ručne.",
  },
  mailSync: {
    reviewedMatches:
      "Overené zhody (číslo požiadavky a Message-ID na každom riadku)",
    title: "Priradiť odpovede zo schránok k tiketom",
    titleShort: "Synchronizácia mailov tiketov",
    description:
      "Číta priečinok Odoslané a doručenú poštu schránok podpory a uloží do tiketu každý mail medzi podporou a zákazníkom: odpovede napísané v poštovom programe a reakcie zákazníka na ne. Najprv priraďuje podľa označenia [#T-42] alebo vlákna mailu, inak podľa adresy zákazníka, kým je tiket otvorený. Nový tiket potom čaká na zákazníka. Iba čítanie, beží každých 5 minút. Viac dní doplní staršie tikety.",
    dryRun: {
      label: "Skúšobný beh",
      description: "Iba ukáže, čo by sa uložilo. Nič nemení.",
    },
    days: {
      label: "Dní dozadu",
      description:
        "Koľko dní dozadu sa čítajú oba priečinky. 2 pri bežnom behu, viac na doplnenie starších tiketov.",
    },
    mailboxes: "Schránky",
    listed: "Nájdené maily",
    repliesFiled: "Uložené odpovede",
    answersFiled: "Uložené reakcie zákazníkov",
    alreadyOnTicket: "Už v tikete",
    feedbackCreditsGranted: "Pridelené kredity za spätnú väzbu",
    ticketRefs: "Tikety",
    failedMailboxes: "Nedostupné schránky",
    success: {
      title: "Schránky zosynchronizované",
      description: "Každá odpoveď zákazníkovi je v tikete.",
    },
    taskName: "Tikety podpory: odpovede zo schránok",
    taskDescription:
      "Každých 5 minút: uloží do tiketov odpovede odoslané zo schránok podpory a reakcie zákazníkov na ne.",
    errors: {
      notConfigured: "Na tejto inštancii nie je nastavená schránka podpory.",
      mailbox: "Schránky podpory sa nepodarilo prečítať. Pozrite denník chýb.",
    },
  },
  mailIntake: {
    title: "Priradiť odpovede z mailov k tiketom",
    titleShort: "Maily k tiketom",
    description:
      "Číta neprečítané maily v schránke podpory s označením tiketu, napr. [#T-42]. Ak je odosielateľ zákazník z tiketu, nový text sa uloží do tiketu ako jeho správa, tiket sa znova otvorí a mail sa označí ako prečítaný. Ostatné maily zostanú neprečítané. Beží každých 5 minút.",
    dryRun: {
      label: "Skúšobný beh",
      description: "Iba ukáže, čo by sa priradilo. Nič nemení.",
    },
    limit: {
      label: "Mailov na beh",
      description:
        "Koľko najnovších neprečítaných mailov k tiketom prečíta jeden beh.",
    },
    scanned: "Prečítané maily",
    filed: "Uložené do tiketov",
    skipped: "Ponechané neprečítané",
    ticketRefs: "Tikety",
    success: {
      title: "Schránka skontrolovaná",
      description: "Odpovede zákazníkov sú v ich tiketoch.",
    },
    taskName: "Tikety podpory: odpovede z mailov",
    taskDescription:
      "Každých 5 minút: presunie odpovede zákazníkov zo schránky podpory do ich tiketov.",
    errors: {
      notConfigured: "Na tejto inštancii nie je nastavená schránka podpory.",
      mailbox: "Schránku podpory sa nepodarilo prečítať. Pozrite denník chýb.",
    },
  },
  admin: {
    list: {
      title: "Fronta podpory",
      titleShort: "Fronta podpory",
      description:
        "Všetky tikety z kontaktného formulára a z kontaktného nástroja AI. Filtrujte podľa stavu, kategórie a priority, otvorte tiket a odpovedzte.",
      countsByStatus: "Tikety podľa stavu",
      summary:
        "{{open}} otvorených · {{waiting}} čaká na zákazníka · {{done}} hotových",
      empty: "Týmto filtrom nezodpovedá žiadny tiket.",
      search: {
        label: "Hľadať",
        description: "Meno, e-mail, text správy alebo číslo tiketu.",
        placeholder: "T-42, meno alebo text…",
      },
      category: {
        label: "Kategória",
        description: "Zobraziť len tieto kategórie.",
        placeholder: "Všetky kategórie",
      },
      priority: {
        label: "Priorita",
        description: "Zobraziť len tieto priority.",
        placeholder: "Všetky priority",
      },
      assignee: {
        label: "Riešiteľ",
        description: "Zobrazí tikety pridelené vám alebo nikomu.",
        placeholder: "Ktokoľvek",
      },
      presets: {
        mine: "Moje tikety",
        unassigned: "Nepridelené",
        needsReply: "Čaká na odpoveď",
        waiting: "Čaká na zákazníka",
        bugs: "Chyby",
        features: "Návrhy funkcií",
      },
      success: {
        title: "Fronta načítaná",
        description: "Fronta podpory je aktuálna.",
      },
    },
    detail: {
      title: "Tiket podpory (pohľad podpory)",
      titleShort: "Tiket",
      description:
        "Tiket tak, ako ho vidí podpora: údaje zákazníka, celá konverzácia a interné poznámky.",
      success: {
        title: "Tiket načítaný",
        description: "Zobrazuje sa konverzácia aj poznámky.",
      },
    },
    update: {
      assignee: {
        description:
          "Admin podpory, ktorý tiket rieši. Prázdne pole pridelenie zruší. Prvá odpoveď na nepridelený tiket ho pridelí tomu, kto odpovedá.",
      },
      title: "Upraviť tiket podpory",
      titleShort: "Upraviť tiket",
      description: "Zmeňte stav, prioritu alebo kategóriu tiketu.",
      status: {
        description: "Nový stav. Zákazník ho uvidí pri svojom tikete.",
      },
      priority: {
        description: "Ako naliehavé je to pre podporu.",
      },
      category: {
        description: "Chyba, návrh funkcie, otázka, fakturácia alebo iné.",
      },
      success: {
        title: "Tiket upravený",
        description: "Zmena je uložená.",
      },
    },
    reply: {
      title: "Odpovedať na tiket podpory (podpora)",
      titleShort: "Odpoveď podpory",
      description:
        "Odpovedzte na tiket zákazníka: odpoveď sa uloží k tiketu a zákazník ju dostane e-mailom s odkazom. Druh 'poznámka' je interná poznámka, 'e-mail od zákazníka' založí e-mail, ktorý zákazník poslal. E-mail odchádza zo schránky podpory, takže odpoveď zákazníka sa vráti podpore. Týmto nástrojom podpora odpovedá na tikety.",
      body: {
        label: "Správa",
        description: "Odpoveď, poznámka alebo text e-mailu od zákazníka.",
        placeholder: "Napíšte odpoveď…",
      },
      kind: {
        label: "Druh",
        description:
          "Odpoveď ide zákazníkovi e-mailom. Interná poznámka zostane v podpore. E-mail od zákazníka založí správu, ktorú poslal.",
      },
      status: {
        label: "Stav potom",
        description:
          "Nechajte prázdne: odpoveď nastaví 'čaká na zákazníka', založený e-mail zákazníka tiket znova otvorí, poznámka stav nemení.",
      },
      skipFeedbackCredits: {
        label: "Bez kreditov za spätnú väzbu (spam alebo duplikát)",
        description:
          "Hlásenia chýb a návrhy funkcií od prihlásených používateľov dostanú pri prvej odpovedi 800 kreditov. Pri spame alebo duplikáte zaškrtnite.",
      },
      feedbackCredits: "Pripísané kredity za spätnú väzbu",
      response: {
        mailed:
          "Odpoveď je uložená v {{ticketRef}} a odoslaná zákazníkovi e-mailom.",
        noAddress:
          "Odpoveď je uložená v {{ticketRef}}. Zákazník nezadal e-mail, uvidí ju len pri tikete.",
        mailFailed:
          "Odpoveď je uložená v {{ticketRef}}, ale e-mail zákazníkovi sa neodoslal. Pozrite sa do logu chýb a pošlite ho znova.",
        note: "Interná poznámka je uložená v {{ticketRef}}.",
        userEmail: "E-mail zákazníka je založený v {{ticketRef}}.",
      },
      success: {
        title: "Uložené v tikete",
        description: "Správa je v tikete.",
      },
    },
  },

  widget: {
    customerSupportActivity: "Požiadavky na podporu",
    unassigned: "Nikto",
    assigneeMe: "{{name}} (ja)",
    loading: "Načítava sa tiket…",
    you: "Vy",
    supportBy: "Podpora · {{name}}",
    noteBy: "Interná poznámka · {{name}}",
    waitingForYou: "Čaká sa na vašu odpoveď",
    waitingHint:
      "Podpora odpovedala. Ak to ešte nie je vyriešené, odpovedzte nižšie a tiket sa znova otvorí.",
    markSolved: "Je to vyriešené",
    autoResolveHint:
      "Ak do {{days}} dní neodpoviete, uzavrieme ho ako vyriešený.",
    backToList: "Všetky tikety",
    openedOn: "Otvorené {{date}}",
    send: "Odoslať",
    sending: "Odosiela sa…",
    save: "Uložiť",
    saving: "Ukladá sa…",
    replyHint: "Podpora vašu odpoveď uvidí hneď.",
    reopenHint: "Tento tiket je uzatvorený. Odpoveďou ho znova otvoríte.",
    filters: {
      all: "Všetky",
      open: "Otvorené",
      waiting: "Čaká sa na vás",
      done: "Hotové",
    },
    newTicket: "Nový tiket",
    emptyTitle: "Zatiaľ žiadne tikety",
    emptyHint:
      "Tu nájdete nahlásené chyby, návrhy funkcií a otázky, ktoré pošlete podpore, aj so všetkými odpoveďami.",
    openTicket: "Otvoriť tiket {{ticketRef}}",
    guest: "Hosť",
    noEmail: "E-mail nezadaný",
    noPriority: "Bez priority",
    account: "Účet",
    requester: "Zákazník",
    triage: "Triedenie",
    mailDelivered: "Odoslané zákazníkovi e-mailom",
    mailFailed: "E-mail zákazníkovi sa neodoslal",
    sentByMail: "Odoslané mailom z {{mailbox}}",
    receivedByMail: "Prijaté mailom v {{mailbox}}",
    composer: {
      reply: {
        placeholder: "Odpoveď zákazníkovi…",
        send: "Odoslať odpoveď",
        hint: "Pôjde na {{email}} a uloží sa k tiketu.",
        noEmail: "Žiadny e-mail: zákazník to uvidí len pri tikete.",
      },
      note: {
        placeholder: "Poznámka pre tím podpory…",
        send: "Uložiť poznámku",
      },
      userEmail: {
        placeholder: "Vložte e-mail od zákazníka…",
        send: "Založiť e-mail zákazníka",
      },
    },
  },

  email: {
    reply: {
      subject: "{{tag}} Re: {{title}}",
      title: "Podpora odpovedala na tiket {{ticketRef}}",
      previewText: "Nová odpoveď k: {{title}}",
      greeting: "Dobrý deň, {{name}},",
      intro: "Podpora odpovedala na váš tiket {{ticketRef}} ({{title}}):",
      cta: "Otvoriť tiket",
      answerHint:
        "Odpovedzte na stránke tiketu alebo na tento e-mail. Číslo tiketu v predmete nechajte.",
    },
    userMessage: {
      subject: "{{tag}} Nová správa od {{name}}: {{title}}",
      title: "Nová správa v tikete {{ticketRef}}",
      previewText: "{{name}} napísal do svojho tiketu",
      intro: "{{name}} pridal správu do tiketu {{ticketRef}} ({{title}}):",
      cta: "Otvoriť tiket",
    },
  },

  emailTemplates: {
    category: "Tikety podpory",
    reply: {
      name: "Odpoveď na tiket podpory",
      description:
        "Odpoveď podpory zákazníkovi s odkazom na tiket a číslom tiketu v predmete.",
    },
    userMessage: {
      name: "Tiket podpory: nová správa od zákazníka",
      description: "Upozorní podporu, že zákazník pridal správu do tiketu.",
    },
  },

  errors: {
    assigneeNotSupport: "Tiket môže riešiť iba admin podpory.",
    ticketNotFound: "Tiket {{ticketId}} pre tento účet neexistuje.",
    database: "Tiket sa nepodarilo načítať ani uložiť: {{error}}",
    messageNotSaved: "Správa sa neuložila. Skúste to znova.",
    nothingToUpdate:
      "Zadajte stav, prioritu alebo kategóriu, ktorú chcete zmeniť.",
    validation: {
      title: "Skontrolujte údaje",
      description: "Niektoré polia chýbajú alebo nie sú platné.",
    },
    network: {
      title: "Problém s pripojením",
      description: "Požiadavka sa nedostala na server. Skúste to znova.",
    },
    unauthorized: {
      title: "Je potrebné prihlásenie",
      description: "Prihláste sa a uvidíte svoje tikety podpory.",
    },
    forbidden: {
      title: "Nepovolené",
      description: "Váš účet toto nemôže otvoriť.",
    },
    notFound: {
      title: "Tiket sa nenašiel",
      description: "Tento tiket neexistuje alebo patrí niekomu inému.",
    },
    serverError: {
      title: "Chyba servera",
      description: "Niečo sa pokazilo u nás. Skúste to o minútu znova.",
    },
    unknown: {
      title: "Neočakávaná chyba",
      description: "Niečo sa pokazilo. Skúste to znova.",
    },
    unsavedChanges: {
      title: "Neuložené zmeny",
      description: "Najprv správu odošlite alebo zahoďte.",
    },
    conflict: {
      title: "Tiket sa zmenil",
      description:
        "Niekto tento tiket upravil. Načítajte stránku znova a skúste to ešte raz.",
    },
  },
};
