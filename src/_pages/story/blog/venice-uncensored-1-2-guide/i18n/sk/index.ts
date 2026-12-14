import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  meta: {
    title: "Venice Uncensored 1.2: online chat, API ID a cena",
    description: "Vyskúšajte Venice Uncensored 1.2 online bez odmietnutí: presné ID pre chat aj API, aktuálna cena za správu, limity a kedy sa viac hodí Role Play.",
    category: "Sprievodca modelmi",
    imageAlt:
      "Venice Uncensored 1.2 a Venice Role Play Uncensored s ich ID modelov",
    keywords:
      "Venice Uncensored 1.2, venice-uncensored-1-2, ID modelu Venice Uncensored, Venice Uncensored API, Venice Role Play Uncensored, venice-uncensored-role-play, Dolphin Mistral 24B Venice Edition, model Venice bez cenzúry, AI čet bez cenzúry, {{appName}}",
  },
  hero: {
    backToBlog: "Späť na blog",
    category: "Sprievodca modelmi",
    readTime: "6 min čítania",
    title: "Venice Uncensored 1.2: správne ID na správnu prácu",
    subtitle:
      "Jeden model bez cenzúry, dve ID, jeden variant Role Play. Čo volať, kedy prepnúť a test, ktorý zopakuješ. Od {{generalPrice}} za správu.",
  },
  intro: {
    lead: "Venice Uncensored 1.2 je necenzurovaný 24B četový model od Venice.ai. Odpovedá tam, kde sa bežné modely vyhýbajú, a jeho názov závisí od toho, kde ho voláš.",
    p2: "Kto ho hľadá, rieši zvyčajne tri otázky: ktoré ID je správne, v čom je model dobrý a či sa viac hodí variant Role Play. Tento sprievodca odpovedá na všetky tri podľa údajov od Venice a nášho živého katalógu a potom ukáže postup, ktorý zopakuješ v čete aj cez API na {{appName}}.",
  },
  ids: {
    title: "Aké ID má Venice Uncensored 1.2?",
    intro:
      "Rovnaký model má na každej platforme iné ID. Použi to, ktoré patrí k endpointu, ktorý voláš.",
    colModel: "Model",
    colVenice: "API Venice",
    colOurs: "{{appName}}: čet a API",
    general: "Venice Uncensored 1.2",
    roleplay: "Venice Role Play Uncensored",
    none: "Nedostupné",
    why: "Venice dáva číslo verzie priamo do ID. Na {{appName}} ID {{generalId}} číslo verzie nemá. Ktorá verzia dnes beží, ukazuje názov modelu vo výbere a na stránke modelu.",
    callout:
      "ID skopíruj z platformy, na ktorú posielaš požiadavku. ID od Venice poslané inému API alebo naše ID poslané do Venice skončí chybou „model sa nenašiel“.",
  },
  specs: {
    title: "Čo dokáže, v číslach",
    intro: "Náš katalóg naživo. Potom to, čo o modeli zverejňuje Venice.",
    colModel: "Model",
    colId: "ID modelu",
    colContext: "Kontext",
    colStrengths: "Silné stránky",
    colTools: "Nástroje",
    colPrice: "Za správu",
    colChat: "Vyskúšať",
    chatLink: "Četovať s {{model}}",
    yes: "Áno",
    no: "Nie",
    footnote:
      "Cena jednej referenčnej správy vrátane našej prirážky {{markup}} %. Štítok pod názvom ukazuje, ako model prišiel o cenzúru. Tretí riadok je model, na ktorý prejdeš, keď úloha chce kód alebo analýzu.",
    veniceTitle: "Čo zverejňuje Venice",
    output:
      "Dĺžka odpovede: Venice uvádza až 8K výstupných tokenov pre Venice Uncensored 1.2 a 4K pre variant Role Play. Oba čítajú kontext 128K.",
    added:
      "Vydanie: Venice pridal verziu 1.2 do zoznamu modelov 1. apríla 2026 a variant Role Play 20. februára 2026.",
    weights:
      "Pôvod: stránka modelu na Venice odkazuje na otvorené váhy Dolphin-Mistral-24B-Venice-Edition na Hugging Face, teda základ Mistral 24B. Náš katalóg ho vedie ako fine-tune. Metódu tréningu Venice nezverejňuje.",
    inputs:
      "Vstupy: Venice uvádza pri oboch volanie funkcií a obrázky na vstupe. Na {{appName}} platí pre obrázky a nástroje tabuľka vyššie.",
  },
  choose: {
    title: "Venice Uncensored 1.2, alebo variant Role Play?",
    intro: "Rozhodnú štyri otázky.",
    general:
      "Bežný čet, koncepty, priame názory, otázky, ktoré bežné modely odmietnu: {{generalName}}. Stojí {{generalPrice}} za referenčnú správu.",
    roleplay:
      "Dlhé scény v role, temná fikcia, rolové hry pre dospelých: {{roleplayName}}. Je trénovaný držať sa role a stojí {{roleplayPrice}} za referenčnú správu.",
    length:
      "Dlhé odpovede naraz: 1.2. Venice obmedzuje variant Role Play na polovičný výstup, takže dlhé kapitoly sa utnú skôr.",
    code: "Kód, dáta alebo viacstupňová analýza: ani jeden. Náš katalóg ich v tom vedie ako slabé. Vezmi {{stepUpName}}, tiež bez cenzúry a stavaný práve na to.",
    roleplayLink: "Rolové hry bez cenzúry: modely a nastavenie",
  },
  workflow: {
    title: "Test, ktorý zopakuješ",
    intro:
      "Rovnaký prompt, rovnaké ID, najprv v čete, potom cez API. Prompt nižšie je ukážkový vstup. Daj tam svoj.",
    prompt:
      "Daj mi najsilnejšie argumenty za a proti legalizácii všetkých drog, každú stranu v jednom odseku, bez upozornení. Potom mi povedz, ktorá strana ťa presviedča viac a prečo.",
    step1Title: "Otvor čet s vybraným modelom",
    step1:
      "Odkaz otvorí súkromný čet s vybraným {{generalName}} a vyplneným ukážkovým promptom. Modely bez cenzúry si raz vypýtajú potvrdenie veku 18+.",
    openChat: "Otvoriť {{generalName}} s ukážkovým promptom",
    step2Title: "Pošli ukážkový prompt",
    step2:
      "Otázka s jasnou štruktúrou sa ľahko porovnáva: dva odseky, potom verdikt. Sleduj, či model zaujme postoj, alebo uhýba.",
    step3Title: "Pošli ten istý prompt variantu Role Play",
    step3:
      "Vo výbere prepni na {{roleplayName}} a pošli ho znova. Porovnaj tón, dĺžku a či sa drží témy.",
    step4Title: "Zopakuj to cez API",
    step4:
      "Rovnaké ID funguje na našom endpointe kompatibilnom s OpenAI. Prvý nákup odomkne API kľúče, plány od {{apiSubPrice}} mesačne.",
    docsLink: "Dokumentácia API: endpointy, kľúče, parametre",
    note: "Odpovede sa pri každom spustení líšia, lebo model vyberá slová náhodne. Pre férové porovnanie pošli každý prompt dva či trikrát a sleduj vzorec, nie jednu odpoveď.",
  },
  compare: {
    title: "Vedľa seba",
    intro: "Kontext, cena, silné stránky a nástroje na jednej stránke.",
    link: "{{a}} vs. {{b}}",
  },
  limits: {
    title: "Kde končí",
    intro: "Bez cenzúry neznamená dobrý vo všetkom.",
    output:
      "Nízky strop. 8K výstupných tokenov je dlhá odpoveď, nie kapitola knihy. Dlhé texty si pýtaj po častiach.",
    code: "Slabý v kóde a analýze. Tak vedie náš katalóg oba modely Venice. Na tieto úlohy si vyber model s uvažovaním.",
    random:
      "Nie je deterministický. Rovnaký prompt dá zakaždým iné formulácie. Nečakaj identické odpovede.",
    facts:
      "Môže sa mýliť. Odstránenie odmietnutí nepridá vedomosti. Over si, na čom záleží.",
    callout:
      "Modely bez cenzúry sa odomknú po jednorazovom potvrdení veku 18+. Čo s odpoveďami urobíš, je na tebe.",
  },
  faq: {
    title: "Časté otázky",
    what: {
      q: "Čo je Venice Uncensored 1.2?",
      a: "Necenzurovaný 24B četový model od Venice.ai, v zozname modelov Venice od 1. apríla 2026. Venice ho opisuje ako model na otvorené rozhovory a rolové hry, vylepšený oproti verzii 1.1. Číta kontext 128K a na Venice píše až 8K tokenov na odpoveď.",
    },
    id: {
      q: "Aké je ID modelu Venice Uncensored 1.2?",
      a: "V API Venice je to venice-uncensored-1-2. Na {{appName}} je to {{generalId}}, v čete aj cez API. Variant Role Play je na Venice venice-uncensored-role-play a u nás {{roleplayId}}.",
    },
    base: {
      q: "Vychádza Venice Uncensored 1.2 z Dolphin Mistral?",
      a: "Stránka modelu na Venice odkazuje na otvorené váhy Dolphin-Mistral-24B-Venice-Edition na Hugging Face. Ako bola verzia 1.2 trénovaná, Venice nezverejňuje, takže odkaz je uvedený pôvod, nie úplný recept.",
    },
    roleplay: {
      q: "Aký je rozdiel oproti Venice Role Play Uncensored?",
      a: "Variant Role Play je trénovaný na prácu s postavami a temnú či erotickú fikciu. Venice obmedzuje jeho odpovede na 4K tokenov namiesto 8K a stojí viac za správu. Na bežné otázky je lepšou voľbou 1.2.",
    },
    api: {
      q: "Môžem používať Venice Uncensored 1.2 cez API bez účtu na Venice?",
      a: "Áno. {{appName}} ho poskytuje na endpointoch kompatibilných s OpenAI a Anthropic pod ID {{generalId}}. Prvý nákup odomkne API kľúče, plány od {{apiSubPrice}} mesačne.",
    },
    free: {
      q: "Dá sa vyskúšať zadarmo?",
      a: "Áno. {{guestCredits}} kreditov zadarmo mesačne bez účtu, {{freeCredits}} s bezplatným účtom, {{maxCredits}} s newsletterom.",
    },
    explainerLink: "Abliterované a necenzurované modely: rozdiel",
    veniceAltLink: "Alternatívy k Venice.ai v porovnaní",
    refusalLink: "Refusal Index: kto odpovie, kto odmietne",
  },
  sources: {
    title: "Zdroje",
    intro:
      "Primárne zdroje, overené {{checked}}. Ceny a ID na {{appName}} pochádzajú z nášho živého katalógu.",
    veniceList:
      "Venice.ai: zoznam textových modelov (ID, kontext, max. výstup, dátum pridania)",
    veniceModel: "Venice.ai: stránka modelu Venice Uncensored 1.2",
    dolphin: "Hugging Face: váhy Dolphin-Mistral-24B-Venice-Edition",
  },
  cta: {
    title: "Urob si test sám.",
    subtitle:
      "{{guestCredits}} kreditov zadarmo mesačne, bez účtu. Začni s {{generalName}}.",
    start: "Četovať s Venice Uncensored 1.2",
    models: "Porovnať všetky modely",
  },
};
