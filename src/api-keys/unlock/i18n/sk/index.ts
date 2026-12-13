import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  tag: "Prístup k API",
  enums: {
    unlockSource: {
      noCardPayment: "Bez platby kartou",
      waitingPeriod: "Čakacia doba uplynula",
      verified: "Doklad overený",
      admin: "Účet správcu",
      locked: "Obmedzené",
    },
    verificationStatus: {
      pending: "Čaká na kontrolu",
      approved: "Schválené",
      rejected: "Zamietnuté",
    },
    verificationKind: {
      idCheck: "Overenie dokladu",
      appeal: "Žiadosť o preskúmanie",
    },
    unlockHold: {
      paymentRisk: "Platba kartou vyžaduje overenie totožnosti",
      rejectedCheck: "Overenie zamietnuté",
      awaitingCardPayment: "Po vrátení peňazí: čaká sa na novú platbu kartou",
    },
    documentType: {
      passport: "Cestovný pas",
      idCard: "Občiansky preukaz",
      drivingLicence: "Vodičský preukaz",
    },
    rejectReason: {
      nameMismatch: "meno sa nezhoduje s menom pri platbe kartou",
      unreadable: "fotka je rozmazaná alebo orezaná, nedá sa prečítať",
      notAnId: "súbor nie je cestovný pas, občiansky ani vodičský preukaz",
      expired: "platnosť dokladu už skončila",
      other: "z tejto fotky sme doklad nevedeli overiť",
    },
    decision: {
      approve: "Schváliť",
      reject: "Zamietnuť",
    },
  },
  errors: {
    validation: {
      title: "Skontroluj zadané údaje",
      description: "Niektoré polia chýbajú alebo sú nesprávne.",
    },
    unauthorized: {
      title: "Najprv sa prihlás",
      description:
        "Po prihlásení uvidíš stav prístupu k API a môžeš ho odomknúť.",
    },
    server: {
      title: "Chyba na našej strane",
      description: "Nepodarilo sa to dokončiť. Skús to znova o minútu.",
    },
    unknown: {
      title: "Neočakávaná chyba",
      description: "Niečo sa pokazilo. Skús to znova.",
    },
    network: {
      title: "Bez pripojenia",
      description: "Skontroluj pripojenie a skús to znova.",
    },
    forbidden: {
      title: "Nepovolené",
      description: "Tvoj účet na to nemá oprávnenie.",
    },
    notFound: {
      title: "Nenašlo sa",
      description: "Tento účet ani overenie dokladu sme nenašli.",
    },
    conflict: {
      title: "Teraz to nejde",
      description: "Nesedí to s aktuálnym stavom. Obnov stránku a skús znova.",
    },
    unsaved: {
      title: "Neuložené zmeny",
      description: "Najprv zmeny odošli alebo ich zahoď.",
    },
  },
  status: {
    title: "Odomknutie API",
    titleShort: "Odomknutie API",
    description:
      "Prečo je používanie API obmedzené, kedy sa odomkne a ako ho odomknúť hneď overením dokladu.",
    response: {
      status: "Stav odomknutia",
    },
    success: {
      title: "Stav načítaný",
      description: "Stav odomknutia API je aktuálny.",
    },
    widget: {
      paymentRiskTitle: "Overte si totožnosť a získajte prístup k API",
      paymentRiskWhy:
        "Na nákup kreditov sa použili ukradnuté karty, preto na prístup k API potrebuješ schválené overenie totožnosti alebo úspešné odvolanie. Chat môžeš ďalej používať.",
      paymentRiskError:
        "Aby sme zabránili nákupom kreditov ukradnutými kartami, over si totožnosť na {{url}}.",
      paymentRiskVerify: "Spustiť overenie totožnosti",
      paymentRiskSupport: "Požiadať podporu o pomoc s overením",
      lockedTitle: "Používanie API máš zatiaľ obmedzené",
      why: "Na nákup kreditov sa použili ukradnuté karty, preto sa API naplno sprístupní po {{days}} dňoch od prvej platby kartou. Skôr ho odomkne úspešné overenie totožnosti.",
      meanwhile:
        "Počas čakania sa API a pripojené inštancie delia o limit {{cap}} kreditov. V tomto chate môžeš kredity používať ďalej.",
      usedInWindow:
        "API a pripojené inštancie minuli {{spent}} z {{cap}} kreditov",
      trusted:
        "K tomu máš {{credits}} kreditov z kryptoplatieb alebo darčekov, ktoré API môže využiť naplno.",
      unlocksAt: "Samo sa odomkne o {{remaining}}, {{date}}.",
      remainingDays: "{{count}} d.",
      remainingHours: "{{count}} h",
      whyNoId:
        "Na nákup kreditov sa použili ukradnuté karty, preto sa API naplno sprístupní po {{days}} dňoch od prvej platby kartou.",
      afterRefund:
        "Platba na tomto účte bola vrátená alebo napadnutá. Celé API sa odomkne {{days}} dní po tvojej ďalšej platbe kartou. Platby kryptomenou fungujú v API hneď.",
      rejectedHold:
        "Tvoje overenie bolo zamietnuté, takže sa tento účet sám neodomkne. Môžeš nás požiadať, aby sme rozhodnutie preskúmali.",
      appealPending:
        "Žiadosť o preskúmanie sme dostali {{date}}. Prečíta si ju niekto z nášho tímu a výsledok ti pošle e-mailom.",
      appealRejected: "Tvoju žiadosť sme preskúmali a API odomknúť nemôžeme.",
      appealRejectedReason:
        "Tvoju žiadosť sme preskúmali a API odomknúť nemôžeme: {{reason}}.",
      appealHint:
        "Prehliadli sme niečo? Napíš nám, čo by sme mali vedieť, a niekto z nášho tímu sa na to pozrie.",
      appealCta: "Požiadať o preskúmanie",
      appealLater: "Ďalšiu žiadosť o preskúmanie môžeš poslať od {{date}}.",
      idCheckSoon: "Overenie dokladu už čoskoro.",
      code: "Tvoj kód na selfie:",
      codeHow:
        "Napíš tento kód rukou na papierik. Potom si urob selfie, na ktorom držíš doklad aj papierik, a tvár, doklad aj kód sú čitateľné. Príklad: papierik s nápisom {{example}} vedľa pasu.",
      codeExpires: "Platí do {{date}}. Potom dostaneš nový kód.",
      pending:
        "Žiadosť o overenie sme dostali {{date}}. Skontroluje ju naša asistentka AI Thea a výsledok ti pošleme e-mailom.",
      rejected: "Tvoje overenie dokladu bolo zamietnuté: {{reason}}.",
      verifyCta: "Odomknúť hneď overením dokladu",
      unlockedTitle: "Plný prístup k API",
      source: {
        noCardPayment:
          "Na tomto účte nie je žiadna platba kartou, takže nie je čo odomykať.",
        waitingPeriod:
          "Odomknuté: tvoja prvá platba kartou je staršia ako {{days}} dní.",
        verified: "Odomknuté vďaka schválenému overeniu dokladu.",
        appeal: "Odomknuté po preskúmaní tvojej žiadosti.",
        admin: "Účet správcu: bez obmedzení.",
      },
      loading: "Načítava sa stav API...",
      remoteRiskError:
        "Aby pripojený poskytovateľ zabránil nákupom kreditov ukradnutými kartami, žiada ťa o overenie totožnosti na {{url}}.",
      remoteAllowanceError:
        "Pripojený poskytovateľ obmedzuje čerpanie kreditov, aby zabránil nákupom ukradnutými kartami, a zvyšok limitu ({{remaining}} kreditov) na túto požiadavku nestačí ({{url}}).",
      remoteVerify: "Prejsť na overenie totožnosti",
      remoteReviewPrivacy:
        "Asistentka AI Thea overí doklad a selfie podľa platby kartou a jednorazového kódu a rozhodnutím sa spúšťa mazanie fotiek z poštovej schránky na overovanie.",
      remoteErrorWithPrivacy: "{{reason}} {{privacy}}",
      reviewPrivacy:
        "Naša asistentka AI Thea overí doklad a selfie podľa platby kartou a jednorazového kódu. Rozhodnutím sa spúšťa mazanie fotiek zo schránky na overovanie a môžeš požiadať, aby prípad posúdil človek.",
    },
  },
  submit: {
    title: "Odomkni API overením dokladu",
    titleShort: "Overenie dokladu",
    description:
      "Doklady overujeme, lebo na nákup kreditov sa použili ukradnuté karty. Naša asistentka AI Thea skontroluje doklad a selfie podľa platby kartou a kódu, pričom rozhodnutie spustí mazanie fotiek z poštovej schránky na overovanie.",
    intro:
      "Doklady overujeme, lebo na nákup kreditov sa použili ukradnuté karty. Pošli fotku pasu, občianskeho alebo vodičského preukazu a selfie, na ktorej držíš doklad aj kód.",
    privacy: {
      title: "Čo sa stane s tvojou fotkou",
      aiReview:
        "Naša asistentka AI Thea porovná meno na doklade s menom pri platbe kartou, tvár na selfie s fotkou na doklade a overí rukou napísaný kód. Potom rozhodne o schválení alebo zamietnutí.",
      provider:
        "Pri overovaní pomocou AI spracúva fotky a podklady spoločnosť Anthropic (USA), priamo alebo cez OpenRouter.",
      human:
        "Ak Thea overenie zamietne, na tejto stránke môžeš požiadať, aby rozhodnutie preskúmal človek.",
      noStorage:
        "Fotky dostaneme do poštovej schránky na overovanie. V databáze vedieme záznam o overení.",
      deletion:
        "Rozhodnutie spustí mazanie e-mailu s fotkami z našej schránky na overovanie. Uchováme záznam a digitálny odtlačok súboru, aby sme zistili, keď ten istý súbor príde z viacerých účtov.",
      redact:
        "Číslo dokladu môžeš zakryť. Meno, fotku, typ dokladu a dátum skončenia platnosti nechaj viditeľné.",
      linkPrefix: "Všetky podrobnosti:",
      link: "Zásady ochrany osobných údajov, overenie totožnosti pre API",
    },
    fields: {
      documentType: {
        label: "Doklad",
        description: "Aký doklad je na fotke.",
      },
      document: {
        label: "Fotka dokladu",
        description:
          "JPG, PNG, WebP, HEIC alebo PDF, najviac 8 MB. Strana s menom a fotkou.",
        validation: {
          required: "Pridaj fotku dokladu.",
          tooLarge: "Súbor má viac ako 8 MB.",
        },
      },
      selfie: {
        label: "Selfie s dokladom a kódom",
        description:
          "Ty s dokladom vedľa papierika, na ktorom je rukou napísaný tvoj jednorazový kód zo stránky s API kľúčmi. JPG, PNG, WebP alebo HEIC, do 8 MB.",
        validation: {
          required: "Pridaj selfie s dokladom a kódom.",
        },
      },
      consent: {
        label:
          "Súhlasím, aby asistentka AI Thea skontrolovala fotku môjho dokladu a údaje o platbe kartou a rozhodla o prístupe k API. Fotky a údaje na overenie spracúva Anthropic (USA) a o preskúmanie môžem požiadať človeka.",
        description:
          "Povinný súhlas podľa čl. 6 ods. 1 písm. a) a čl. 22 ods. 2 písm. c) GDPR. Súhlas môžeš kedykoľvek odvolať.",
        validation: {
          required:
            "Zaškrtni políčko, aby Thea mohla skontrolovať tvoj doklad.",
        },
      },
      biometricConsent: {
        label:
          "Súhlasím, aby Thea porovnala moju tvár na selfie s fotkou na doklade. Porovnanie môže zahŕňať spracovanie biometrických údajov.",
        description:
          "Vyžaduje sa samostatný súhlas podľa čl. 9 ods. 2 písm. a) GDPR. Rozhodnutie spustí mazanie selfie zo schránky na overovanie.",
        validation: {
          required:
            "Zaškrtni políčko, aby Thea mohla porovnať tvoje selfie s dokladom.",
        },
      },
    },
    response: {
      verificationId: "Overenie dokladu",
      status: "Stav",
    },
    backButton: "Späť",
    submitButton: {
      label: "Poslať na kontrolu",
      loading: "Odosiela sa...",
    },
    success: {
      title: "Doklad odoslaný",
      description:
        "Naša asistentka AI Thea skontroluje fotky podľa platby kartou a kódu. Výsledok ti pošleme e-mailom.",
    },
    done: "Ďakujeme za fotky. Naša asistentka AI Thea ich skontroluje podľa platby kartou a kódu a výsledok ti pošleme e-mailom.",
    errors: {
      alreadyUnlocked: "Prístup k API už máš odomknutý. Overenie netreba.",
      alreadyPending:
        "Doklad už čaká na overenie. Pred poslaním ďalšieho počkaj na výsledok.",
      badDocument:
        "Tento súbor sa nedá prečítať. Pošli JPG, PNG, WebP, HEIC alebo PDF do 8 MB.",
      badSelfie:
        "Selfie sa nedá prečítať. Pošli JPG, PNG, WebP alebo HEIC do 8 MB.",
      mailFailed:
        "Fotky sa nepodarilo poslať do schránky na overovanie. Skús to o pár minút znova.",
      disabled:
        "Doklad totožnosti teraz nemôžete nahrať. Ďalší postup nájdete na stránke Kľúče API.",
      useAppeal:
        "Tvoje overenie bolo zamietnuté. Namiesto nového overenia požiadaj o preskúmanie.",
      selfieRequired:
        "Pridaj selfie s dokladom a rukou napísaným kódom. Potrebujeme obe fotky.",
      codeExpired:
        "Platnosť kódu vypršala. Obnov stránku, dostaneš nový kód, a urob selfie znova.",
    },
  },
  appeal: {
    title: "Požiadaj o preskúmanie overenia dokladu",
    titleShort: "Požiadať o preskúmanie",
    description:
      "Doklady overujeme, lebo na nákup kreditov sa použili ukradnuté karty. Ak sme overenie zamietli, môžeš požiadať niekoho z nášho tímu, aby ho preskúmal.",
    intro:
      "Doklady overujeme, lebo na nákup kreditov sa použili ukradnuté karty. Napíš, čo by sme mali vedieť, a niekto z nášho tímu žiadosť posúdi.",
    privacy: {
      decision:
        "O odvolaní rozhoduje človek z nášho tímu. Nové fotky slúžia na overenie platby kartou a pri porovnaní môže pomôcť naša asistentka AI Thea.",
      deletion:
        "Rozhodnutie spustí mazanie nových fotiek zo schránky na overovanie. Uchováme tvoju správu a záznam o overení vrátane digitálneho odtlačku súboru, ak pošleš nový doklad.",
    },
    fields: {
      message: {
        label: "Tvoja správa",
        description: "10 až 1 000 znakov. Čo by sme mali vedieť?",
        placeholder: "Karta patrí mojej partnerke, tento účet zdieľame.",
        validation: {
          tooShort: "Napíš aspoň 10 znakov.",
          tooLong: "Zmesti sa do 1 000 znakov.",
        },
      },
      documentType: {
        label: "Doklad (nepovinné)",
        description: "Aký doklad je na novej fotke.",
      },
      document: {
        label: "Nová fotka dokladu (nepovinné)",
        description:
          "JPG, PNG, WebP, HEIC alebo PDF, do 8 MB. Len ak nová fotka pomôže.",
      },
      consent: {
        label:
          "Súhlasím, aby unbottled.ai pri odvolaní skontroloval moje nové fotky a údaje o platbe kartou. Rozhoduje človek a asistentka AI Thea môže pri porovnaní pomôcť prostredníctvom Anthropic (USA).",
        description: "Povinné, len ak pridáš fotku.",
      },
    },
    response: {
      verificationId: "Žiadosť o preskúmanie",
      status: "Stav",
    },
    backButton: "Späť",
    submitButton: {
      label: "Odoslať žiadosť",
      loading: "Odosiela sa...",
    },
    success: {
      title: "Žiadosť odoslaná",
      description:
        "Niekto z nášho tímu si prečíta tvoju žiadosť a výsledok ti pošle e-mailom.",
    },
    done: "Ďakujeme za vysvetlenie. Niekto z nášho tímu žiadosť posúdi a výsledok ti pošle e-mailom.",
    errors: {
      notRejected: "O preskúmanie môžeš požiadať len po zamietnutom overení.",
      alreadyPending:
        "Jednu žiadosť už máš otvorenú. Počkaj na výsledok, kým pošleš ďalšiu.",
      cooldown: "Ďalšiu žiadosť o preskúmanie môžeš poslať od {{date}}.",
      documentDisabled:
        "Nahrávanie fotiek zatiaľ nie je dostupné. Pošli správu bez fotky.",
      documentTypeRequired: "Vyber, aký doklad je na fotke.",
      mailFailed:
        "Žiadosť sa nepodarilo poslať do schránky na overovanie. Skús to o pár minút znova.",
    },
  },
  review: {
    list: {
      title: "Doklady na kontrolu",
      titleShort: "Overenia dokladov",
      description:
        "Overovanie dokladov a odvolania pomáhajú brániť nákupom ukradnutými kartami. Fotky dokladov a selfie sú v schránke na overovanie.",
      response: {
        pending: "Čaká na rozhodnutie",
      },
      success: {
        title: "Zoznam načítaný",
        description: "Tieto overenia čakajú na rozhodnutie.",
      },
      widget: {
        empty: "Žiadne overenia nečakajú.",
        submitted: "Odoslané {{date}}",
        selfie: "selfie priložené",
        sameDocument: "Presne tento súbor poslali aj iné účty: {{count}}",
        approve: "Schváliť",
        reject: "Zamietnuť",
        noDocument: "bez dokladu",
        message: "Správa: {{message}}",
        code: "kód {{code}}",
      },
    },
    decide: {
      title: "Rozhodnúť o overení",
      titleShort: "Rozhodnúť",
      description:
        "Schváľ alebo zamietni overenie či odvolanie. Pri uložení rozhodnutia sa systém pokúsi vymazať e-mail aj s prílohami zo schránky na overovanie.",
      fields: {
        verificationId: {
          label: "Overenie dokladu",
          description: "ID z predmetu e-mailu na kontrolu.",
        },
        decision: {
          label: "Rozhodnutie",
          description: "Schválenie odomkne API okamžite.",
        },
        rejectReason: {
          label: "Dôvod (pri zamietnutí)",
          description:
            "Povinný pri overení dokladu, nepovinný pri žiadosti o preskúmanie. Používateľ ho uvidí v e-maile s výsledkom.",
        },
      },
      response: {
        status: "Stav",
        decidedAt: "Rozhodnuté",
        documentDeleted: "E-mail na kontrolu zmazaný",
      },
      backButton: "Späť",
      submitButton: {
        label: "Uložiť rozhodnutie",
        loading: "Ukladá sa...",
      },
      success: {
        title: "Rozhodnutie uložené",
        description: "Používateľ dostane e-mail s výsledkom.",
      },
      widget: {
        deleted: "E-mail aj prílohy sme vymazali zo schránky na overovanie.",
        notDeleted:
          "Vymazanie e-mailu zo schránky na overovanie sa nepotvrdilo. Vymaž ho tam ručne.",
      },
      errors: {
        reasonRequired: "Vyber dôvod zamietnutia.",
        notPending: "Toto overenie neexistuje alebo už bolo rozhodnuté.",
      },
    },
  },
  mail: {
    approved: {
      subject: "Prístup k API máš odomknutý",
      greeting: "Ahoj {{name}},",
      body: "Overenie totožnosti je schválené. Cez API môžeš používať všetky svoje kredity.",
    },
    rejected: {
      subject: "Overenie dokladu neprešlo",
      greeting: "Ahoj {{name}},",
      body: "Overenie totožnosti sme nemohli schváliť, lebo {{reason}}.",
      next: "Na stránke s API kľúčmi nás môžeš požiadať o preskúmanie tohto rozhodnutia. Kredity ti v chate fungujú ďalej.",
    },
    appealApproved: {
      subject: "Tvoj prístup k API je odomknutý",
      greeting: "Ahoj {{name}},",
      body: "Tvoje odvolanie sme schválili. Cez API môžeš používať všetky svoje kredity.",
    },
    appealRejected: {
      subject: "Tvoja žiadosť o preskúmanie neprešla",
      greeting: "Ahoj {{name}},",
      body: "Tvoje odvolanie sme preskúmali, ale prístup k API sme nemohli odomknúť.",
      reason: "Dôvod: {{reason}}.",
      next: "Ďalšiu žiadosť môžeš poslať od {{date}} na stránke s API kľúčmi. Kredity ti v chate fungujú ďalej.",
    },
    deleted:
      "Po rozhodnutí sme fotku dokladu aj selfie vymazali z našej schránky na overovanie.",
    link: "Tvoje kľúče API: {{url}}",
    idReview:
      "O overenie totožnosti žiadame, lebo na nákup kreditov sa použili ukradnuté karty. Naša asistentka AI Thea skontrolovala doklad a selfie podľa platby kartou a jednorazového kódu.",
    appealReview:
      "Doklady overujeme, lebo na nákup kreditov sa použili ukradnuté karty. Tvoje odvolanie preskúmal človek z nášho tímu.",
    appealPhotoReview:
      "Nové fotky, ktoré si poslal, sme použili na overenie platby kartou.",
    deletionUnconfirmed:
      "Vymazanie fotky dokladu a selfie z našej schránky na overovanie sa nám nepodarilo potvrdiť.",
  },
};
