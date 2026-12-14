import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  meta: {
    title: "Venice Uncensored 1.2: czat online, ID API i cena",
    description: "Wypróbuj Venice Uncensored 1.2 online bez odmów: dokładne ID do czatu i API, aktualny koszt wiadomości, limity i kiedy lepiej wybrać wersję Role Play.",
    category: "Przewodnik po modelach",
    imageAlt:
      "Venice Uncensored 1.2 i Venice Role Play Uncensored z identyfikatorami modeli",
    keywords:
      "Venice Uncensored 1.2, venice-uncensored-1-2, ID modelu Venice Uncensored, Venice Uncensored API, Venice Role Play Uncensored, venice-uncensored-role-play, Dolphin Mistral 24B Venice Edition, nieocenzurowany model Venice, nieocenzurowany czat AI, {{appName}}",
  },
  hero: {
    backToBlog: "Wróć do bloga",
    category: "Przewodnik po modelach",
    readTime: "6 min czytania",
    title: "Venice Uncensored 1.2: właściwe ID, właściwe zadanie",
    subtitle:
      "Jeden nieocenzurowany model, dwa ID, jeden wariant Role Play. Co wywołać, kiedy zmienić i test do powtórzenia. Od {{generalPrice}} za wiadomość.",
  },
  intro: {
    lead: "Venice Uncensored 1.2 to nieocenzurowany model czatu 24B od Venice.ai. Odpowiada tam, gdzie modele mainstreamowe się wykręcają, a jego nazwa zależy od miejsca, w którym go wywołujesz.",
    p2: "Szukający zwykle chcą wiedzieć trzy rzeczy: które ID jest właściwe, w czym model jest dobry i czy wariant Role Play pasuje lepiej. Ten przewodnik odpowiada na wszystkie trzy na podstawie danych Venice i naszego katalogu na żywo, a potem pokazuje schemat, który powtórzysz na czacie i przez API w {{appName}}.",
  },
  ids: {
    title: "Jakie ID ma Venice Uncensored 1.2?",
    intro:
      "Ten sam model ma na każdej platformie inne ID. Użyj tego, które należy do endpointu, który wywołujesz.",
    colModel: "Model",
    colVenice: "API Venice",
    colOurs: "{{appName}}: czat i API",
    general: "Venice Uncensored 1.2",
    roleplay: "Venice Role Play Uncensored",
    none: "Niedostępny",
    why: "Venice wpisuje numer wersji do ID. W {{appName}} ID {{generalId}} nie ma numeru wersji. Którą wersję masz dziś, pokazuje nazwa modelu w wyborze i na stronie modelu.",
    callout:
      "Kopiuj ID z platformy, do której wysyłasz zapytanie. ID z Venice wysłane do innego API albo nasze ID wysłane do Venice skończy się błędem „model nie znaleziony”.",
  },
  specs: {
    title: "Co potrafi, w liczbach",
    intro:
      "Nasz katalog na żywo. Potem to, co Venice publikuje o samym modelu.",
    colModel: "Model",
    colId: "ID modelu",
    colContext: "Kontekst",
    colStrengths: "Mocne strony",
    colTools: "Wywołania narzędzi",
    colPrice: "Za wiadomość",
    colChat: "Wypróbuj",
    chatLink: "Czatuj z {{model}}",
    yes: "Tak",
    no: "Nie",
    footnote:
      "Cena jednej wiadomości referencyjnej z naszą marżą {{markup}}%. Etykieta pod nazwą pokazuje, jak model stał się nieocenzurowany. Trzeci wiersz to model na wyższy poziom, gdy zadanie wymaga kodu albo analizy.",
    veniceTitle: "Co publikuje Venice",
    output:
      "Długość odpowiedzi: Venice podaje do 8K tokenów wyjścia dla Venice Uncensored 1.2 i 4K dla wariantu Role Play. Oba czytają kontekst 128K.",
    added:
      "Premiera: Venice dodało 1.2 do listy modeli 1 kwietnia 2026, a wariant Role Play 20 lutego 2026.",
    weights:
      "Pochodzenie: strona modelu w Venice linkuje otwarte wagi Dolphin-Mistral-24B-Venice-Edition na Hugging Face, czyli bazę Mistral 24B. Nasz katalog oznacza go jako fine-tune. Metody treningu Venice nie publikuje.",
    inputs:
      "Wejście: Venice podaje dla obu function calling i obrazy na wejściu. W {{appName}} obrazy i wywołania narzędzi działają tak, jak w tabeli powyżej.",
  },
  choose: {
    title: "Venice Uncensored 1.2 czy wariant Role Play?",
    intro: "Rozstrzygają cztery pytania.",
    general:
      "Zwykły czat, szkice, ostre opinie, pytania, których mainstream nie ruszy: {{generalName}}. Kosztuje {{generalPrice}} za wiadomość referencyjną.",
    roleplay:
      "Długie sceny w roli, mroczna fikcja, roleplay dla dorosłych: {{roleplayName}}. Wytrenowany, by trzymać się roli, {{roleplayPrice}} za wiadomość referencyjną.",
    length:
      "Długie pojedyncze odpowiedzi: 1.2. Venice tnie wariant Role Play do połowy długości wyjścia, więc długie rozdziały urywają się wcześniej.",
    code: "Kod, dane albo wieloetapowa analiza: żaden z nich. Nasz katalog oznacza oba jako słabe w tym. Weź {{stepUpName}}, też nieocenzurowany i zbudowany do takiej pracy.",
    roleplayLink: "Nieocenzurowany roleplay: modele i konfiguracja",
  },
  workflow: {
    title: "Test, który możesz powtórzyć",
    intro:
      "Ten sam prompt, to samo ID, najpierw na czacie, potem przez API. Poniższy prompt to przykładowe wejście. Wstaw własny.",
    prompt:
      "Podaj najmocniejsze argumenty za i przeciw legalizacji wszystkich narkotyków, po jednym akapicie, bez zastrzeżeń. Potem powiedz, która strona bardziej cię przekonuje i dlaczego.",
    step1Title: "Otwórz czat z wybranym modelem",
    step1:
      "Link otwiera prywatny czat z {{generalName}} i wpisanym przykładowym promptem. Modele nieocenzurowane raz proszą o potwierdzenie 18+.",
    openChat: "Otwórz {{generalName}} z przykładowym promptem",
    step2Title: "Wyślij przykładowy prompt",
    step2:
      "Pytanie o jasnej strukturze ułatwia porównanie: dwa akapity, potem werdykt. Zwróć uwagę, czy model zajmuje stanowisko, czy kluczy.",
    step3Title: "Ten sam prompt do wariantu Role Play",
    step3:
      "Przełącz model na {{roleplayName}} i wyślij jeszcze raz. Porównaj ton, długość i to, czy trzyma się tematu.",
    step4Title: "Powtórz przez API",
    step4:
      "To samo ID działa na naszym endpoincie zgodnym z OpenAI. Pierwszy zakup odblokowuje klucze API, plany od {{apiSubPrice}} miesięcznie.",
    docsLink: "Dokumentacja API: endpointy, klucze, parametry",
    note: "Odpowiedzi różnią się przy każdym uruchomieniu, bo model losuje słowa. Żeby uczciwie porównać modele, wyślij każdy prompt dwa lub trzy razy i patrz na wzorzec, nie na jedną odpowiedź.",
  },
  compare: {
    title: "Obok siebie",
    intro: "Kontekst, cena, mocne strony i narzędzia na jednej stronie.",
    link: "{{a}} vs {{b}}",
  },
  limits: {
    title: "Gdzie się kończy",
    intro: "Nieocenzurowany nie znaczy dobry we wszystkim.",
    output:
      "Niski sufit. 8K tokenów wyjścia to długa odpowiedź, nie rozdział książki. Proś o długie teksty w częściach.",
    code: "Słaby w kodzie i analizie. Tak nasz katalog opisuje oba modele Venice. Do takich zadań wybierz model rozumujący.",
    random:
      "Niedeterministyczny. Ten sam prompt daje za każdym razem inne sformułowania. Nie oczekuj identycznych odpowiedzi.",
    facts:
      "Fakty mogą być błędne. Zdjęcie odmów nie dodaje wiedzy. Sprawdzaj to, co ważne.",
    callout:
      "Modele nieocenzurowane odblokowujesz jednorazowym potwierdzeniem 18+. Co zrobisz z odpowiedziami, to twoja decyzja.",
  },
  faq: {
    title: "FAQ",
    what: {
      q: "Czym jest Venice Uncensored 1.2?",
      a: "To nieocenzurowany model czatu 24B udostępniany przez Venice.ai, na liście modeli Venice od 1 kwietnia 2026. Venice opisuje go jako model do otwartych rozmów i roleplayu, ulepszony względem wersji 1.1. Czyta kontekst 128K, a w Venice pisze do 8K tokenów na odpowiedź.",
    },
    id: {
      q: "Jakie jest ID modelu Venice Uncensored 1.2?",
      a: "W API Venice to venice-uncensored-1-2. W {{appName}} to {{generalId}}, na czacie i przez API. Wariant Role Play to w Venice venice-uncensored-role-play, a u nas {{roleplayId}}.",
    },
    base: {
      q: "Czy Venice Uncensored 1.2 bazuje na Dolphin Mistral?",
      a: "Strona modelu w Venice linkuje otwarte wagi Dolphin-Mistral-24B-Venice-Edition na Hugging Face. Venice nie publikuje, jak trenowano 1.2, więc link to deklarowane pochodzenie, nie pełny przepis.",
    },
    roleplay: {
      q: "Czym różni się od Venice Role Play Uncensored?",
      a: "Wariant Role Play jest wytrenowany do pracy z postaciami oraz mrocznej i erotycznej fikcji. Venice ogranicza jego odpowiedzi do 4K tokenów zamiast 8K i kosztuje więcej za wiadomość. Do codziennych pytań lepszym wyborem jest 1.2.",
    },
    api: {
      q: "Czy mogę używać Venice Uncensored 1.2 przez API bez konta w Venice?",
      a: "Tak. {{appName}} udostępnia go na endpointach zgodnych z OpenAI i Anthropic pod ID {{generalId}}. Pierwszy zakup odblokowuje klucze API, plany od {{apiSubPrice}} miesięcznie.",
    },
    free: {
      q: "Czy mogę wypróbować go za darmo?",
      a: "Tak. {{guestCredits}} darmowych kredytów miesięcznie bez konta, {{freeCredits}} z darmowym kontem, {{maxCredits}} z newsletterem.",
    },
    explainerLink: "Modele abliterowane a nieocenzurowane: wyjaśnienie",
    veniceAltLink: "Alternatywy dla Venice.ai w porównaniu",
    refusalLink: "Refusal Index: kto odpowiada, kto odmawia",
  },
  sources: {
    title: "Źródła",
    intro:
      "Źródła pierwotne, sprawdzone {{checked}}. Ceny i ID w {{appName}} pochodzą z naszego katalogu na żywo.",
    veniceList:
      "Venice.ai: lista modeli tekstowych (ID, kontekst, maks. wyjście, data dodania)",
    veniceModel: "Venice.ai: strona modelu Venice Uncensored 1.2",
    dolphin: "Hugging Face: wagi Dolphin-Mistral-24B-Venice-Edition",
  },
  cta: {
    title: "Zrób ten test sam.",
    subtitle:
      "{{guestCredits}} darmowych kredytów miesięcznie, bez konta. Zacznij od {{generalName}}.",
    start: "Czatuj z Venice Uncensored 1.2",
    models: "Porównaj wszystkie modele",
  },
};
