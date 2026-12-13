import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  breadcrumb: "Bezpečnosť",
  meta: {
    title: "Bezpečnosť a architektúra dát | {{appName}}",
    category: "Bezpečnosť",
    description:
      "Kde {{appName}} ukladá dáta v Nemecku, ako funguje TLS, WireGuard a hashovanie, stav šifrovania v pokoji a vlastný hosting.",
    imageAlt: "Bezpečnosť a architektúra {{appName}}",
    keywords:
      "{{appName}} bezpečnosť, šifrovanie v pokoji, hosting Nemecko, GDPR bezpečnosť, architektúra súkromia AI",
  },
  printAriaLabel: "Vytlačiť prehľad bezpečnosti",
  onThisPage: "Na tejto stránke",
  printButton: "Tlačiť",
  title: "Bezpečnosť a architektúra dát",
  lastUpdated: "Overené voči produkčnej architektúre: 13. decembra 2026",
  introduction:
    "Táto stránka dokumentuje, ako {{appName}} ukladá, izoluje a prenáša dáta v hostovanej službe, vrátane toho, čo je dnes šifrované a čo nie.",
  summary: {
    title: "Zhrnutie jasným jazykom",
    body: "{{appName}} beží na virtuálnych serveroch v Nemecku s TLS pri prenose, WireGuard medzi uzlami, hashmi hesiel Argon2id a API kľúčmi hashovanými SHA-256. Nevlastníme vlastnú certifikáciu ISO 27001 ani SOC 2 a synchronizované chaty ani súbory v databáze a objektovom úložisku nie sú momentálne šifrované na aplikačnej vrstve ani vrstve súborového systému hosťa.",
  },
  sections: {
    location: {
      title: "Kde sú uložené tvoje dáta",
      intro: "Umiestnenia úložísk pre hostovanú službu:",
      items: {
        servers:
          "Hlavné dáta platformy (účty, synchronizované súkromné chaty, pamäte, nahrané a vygenerované súbory, fakturačné záznamy) bežia na virtuálnych serveroch prenajatých od Hostinger v dátových centrách v Nemecku. PostgreSQL, objektové úložisko MinIO a Redis prevádzkujeme sami bez externého cloudového úložiska.",
        backups:
          "Denné zálohy databázy a zrkadlá objektového úložiska sa sťahujú cez SSH na hardvér pod kontrolou prevádzkovateľa v Nemecku (7 denných a 4 týždenné kópie). Vymazané dáta sa zo záloh vytratia najneskôr do 35 dní.",
        email:
          "Transakčné a podporné e-maily bežia na vlastnom poštovom serveri vo Švajčiarsku (rozhodnutie Európskej komisie o primeranosti).",
        incognito:
          "Textová história inkognito chatu zostáva v lokálnom úložisku tvojho prehliadača a neukladá sa do našej databázy. Médiá vytvorené bez účtu sa dočasne ukladajú na stiahnutie a po 4 mesiacoch sa automaticky vymažú.",
        api: "API /v1 je bezstavové: ukladá iba fakturačný záznam (model a zaúčtované kredity), nie tvoje prompty ani odpovede modelu.",
      },
    },
    transit: {
      title: "Šifrovanie pri prenose",
      intro: "Ako je chránená prevádzka medzi klientmi a infraštruktúrou:",
      items: {
        tls: "Všetky webové, API a WebSocket pripojenia k platforme používajú HTTPS (TLS).",
        nodes:
          "Replikácia databázy a synchronizácia objektového úložiska medzi našimi vysoko dostupnými uzlami v Nemecku prebiehajú cez šifrované tunely WireGuard.",
        admin:
          "Nasadenia, administrátorský prístup a sťahovanie záloh prebiehajú cez SSH s kľúčmi Ed25519.",
      },
    },
    atRest: {
      title: "Ukladanie a šifrovanie v pokoji",
      intro: "Presný stav uložených prihlasovacích údajov, tabuliek a súborov:",
      items: {
        passwords:
          "Heslá používateľov sa nikdy neukladajú v čitateľnej podobe. Hashujú sa algoritmom Argon2id.",
        apiKeys:
          "API kľúče sa zobrazia iba raz pri vytvorení a ukladajú sa len ako SHA-256 hashe.",
        payments:
          "Celé čísla platobných kariet sa na našich serveroch nikdy neukladajú. Platby kartou spracúva Whop (staršie predplatné Stripe).",
        databaseAndFiles:
          "Synchronizované chaty, pamäte, záznamy účtov v PostgreSQL, súbory v MinIO a zálohy nie sú momentálne šifrované na aplikačnej vrstve, vrstve stĺpcov databázy ani na disku hosťovského OS. Ochrana v pokoji sa opiera o sieťovú izoláciu, súkromné oprávnenia bucketu, firewall hostiteľa, SSH prístup iba kľúčom a fyzickú bezpečnosť dátového centra.",
        selfHost:
          "Ak tvoje nasadenie vyžaduje šifrované zväzky, objektové úložisko s KMS alebo úplnú rezidenciu dát na vlastnej infraštruktúre, môžeš open-source kód hostovať na vlastných šifrovaných diskoch.",
      },
      selfHostLink: "Prečítať návod na vlastný hosting",
    },
    isolation: {
      title: "Sieťová izolácia a riadenie prístupu",
      intro: "Technické opatrenia chrániace hostovanú infraštruktúru:",
      items: {
        firewall:
          "Firewall na hostiteľovi otvára verejne iba webové, DNS a SSH porty. PostgreSQL, MinIO a Redis bežia interne a z verejného internetu nie sú dostupné.",
        storage:
          "Bucket médií v MinIO blokuje anonymný prístup. Každé stiahnutie súboru prechádza aplikáciou po overení oprávnení účtu alebo relácie.",
        ssh: "Správa serverov používa autentifikáciu SSH kľúčmi s automatickým blokovaním opakovaných neúspešných pokusov.",
        application:
          "Záznamy sú viazané na konkrétny účet, súkromné priečinky vidí len ich vlastník a administračné rozhrania vynucujú roly.",
      },
    },
    upstream: {
      title: "Externí poskytovatelia modelov a prístup k promptom",
      body: "{{appName}} netrénuje AI modely na tvojom obsahu a nepredáva tvoje chaty. Keď odošleš správu, vygeneruješ médiá alebo zavoláš API, požiadavka ide poskytovateľovi vybraného modelu (nikdy tvoj e-mail ani ID účtu).",
      routing:
        "Ukladanie, uchovávanie, tréning a záruky pre medzinárodné prenosy sa líšia podľa poskytovateľa. Pred odoslaním citlivých údajov si pozri podmienky každého poskytovateľa v našich Zásadách ochrany osobných údajov.",
      providersLink:
        "Pozrieť všetkých poskytovateľov AI a vyhľadávania v Zásadách ochrany súkromia",
    },
    certifications: {
      title: "Certifikácie a firemný súlad",
      own: "{{appName}} v súčasnosti nevlastní vlastnú certifikáciu ISO 27001, SOC 2 ani obdobnú nezávislú bezpečnostnú certifikáciu.",
      vendors:
        "Náš poskytovateľ hostingu uvádza, že Hostinger Operations, UAB má certifikáciu ISO/IEC 27001:2022, a hlasový subdodávateľ Eden AI SAS uvádza certifikáciu ISO/IEC 27001.",
      dpa: "Firemní zákazníci spracúvajúci osobné údaje môžu uzatvoriť našu zmluvu o spracúvaní údajov podľa článku 28 GDPR, ktorá dokumentuje technické opatrenia a práva na audit.",
      dpaLink: "Prečítať zmluvu o spracúvaní údajov (čl. 28 GDPR)",
    },
    verification: {
      title: "Vymazanie, export a overenie",
      items: {
        exportDelete:
          "Exportuj dáta účtu ako JSON (vrátane odkazov na stiahnutie súborov) alebo vymaž účet priamo v Nastaveniach.",
        retention:
          "Vymazanie účtu ihneď odstráni profil, chaty a pamäte, vymaže súbory do 1 hodiny a vyčistí zálohy do 35 dní. Fakturačné záznamy vyžadované daňovými zákonmi zostávajú pseudonymizované 8 rokov.",
        openSource:
          "Platforma je open source (MIT, s jadrom frameworku next-vibe pod GPL-3.0). Autentifikáciu, úložisko a smerovanie môže ktokoľvek skontrolovať na GitHube.",
        status:
          "Aktuálna dostupnosť služieb a 90-dňová história incidentov sú zverejnené na verejnej stránke stavu.",
      },
      githubLink: "Skontrolovať zdrojový kód na GitHube",
      statusLink: "Zobraziť verejnú stránku stavu",
      supportLink: "Kontaktovať podporu",
      reportPrefix:
        "Ak chceš nahlásiť bezpečnostný problém alebo požiadať o podpísané DPA, napíš na",
    },
  },
};
