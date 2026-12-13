import type { translations as enTranslations } from "../en";

export const translations: typeof enTranslations = {
  common: {
    back: "Wróć do bloga",
    category: "Poradnik praktyczny",
    readTime: "3 min czytania",
    modelsTitle: "Modele do wypróbowania ({{count}})",
    price: {
      chat: "Przykładowy koszt pytania i odpowiedzi: {{price}}",
      image: "Za obraz: {{price}}",
      video: "Przykładowy koszt klipu: {{price}}",
    },
    step: {
      prepare: "Przygotuj zadanie",
      prompt: "Wypróbuj prompt",
      check: "Sprawdź wynik",
    },
    action: {
      chat: "Czat z {{model}}",
      image: "Stwórz obraz w {{model}}",
      video: "Stwórz wideo w {{model}}",
    },
    draftPrompt: "Napisz prompt z {{model}}",
    bestLink: "best uncensored llm",
    tryTitle: "Wypróbuj ten sposób pracy",
    browseModels: "Przeglądaj modele",
  },
  posts: {
    qwen: {
      title: "Qwen bez cenzury (2026): Qwen 4 35B i 3.8 w praktyce",
      description:
        "Porównaj 5 działających modeli Qwen bez cenzury: Qwen 4 35B Uncensored, DealignAI po abliteracji, TEE, Qwen 3.8 27B i Qwen 3.6 Plus. Kontekst i ceny.",
      lead: "Rodzina Qwen od Alibaby udostępnia otwarte wagi, które niezależni twórcy poddają abliteracji lub dostrajają pod brak odmów. W jednym czacie w przeglądarce masz pięć modeli Qwen bez cenzury, od szybkiego MoE {{model}} po warianty z kontekstem 1M do kodu i trasy TEE.",
      workflowTitle: "Porównaj dwa warianty Qwen na tym samym zadaniu",
      prepare:
        "Wybierz dwie wersje z kart wyżej: {{model}} na co dzień oraz Qwen 3.6 Plus Uncensored do kodu lub trudniejszej analizy. Potwierdź jednorazowo 18+, żeby odblokować poziom Bez cenzury.",
      prompt:
        "Napisz techniczny raport po awarii fikcyjnej bramki płatności, gdzie cicha pętla ponowień pobierała opłaty podwójnie przez 40 minut. Podaj przyczynę źródłową, oś czasu, kroki zwrotów i trzy zabezpieczenia w kodzie. Zero korporacyjnej waty.",
      check:
        "Przełącz model w tym samym wątku i wyślij prompt ponownie. Sprawdź, który wariant lepiej trzyma strukturę, pilnuje konkretnych liczb i ile kredytów kosztowała odpowiedź.",
      question: "Od którego modelu Qwen bez cenzury najlepiej zacząć?",
      answer:
        "Na start sprawdzi się {{model}} ze świetnym stosunkiem ceny do jakości albo Qwen4 35B A3B Abliterated (DealignAI), jeśli zależy Ci na najniższym koszcie odpowiedzi. Do kodu wybierz Qwen 3.6 Plus Uncensored, a do 1M kontekstu w izolowanym środowisku Qwen4 35B A3B Uncensored TEE.",
    },
    kimi: {
      title: "Kimi K3.1 Pro Uncensored: przewodnik 1M kontekstu",
      description:
        "Uruchom Kimi K3.1 Pro Uncensored online z kontekstem 1M tokenów i bez odmów. Sprawdź, kiedy wygrywa z GLM 5.3 Uncensored i DeepSeek V4.1 Flash.",
      lead: "{{model}} to abliterowana wersja Kimi K3.1 Pro od Moonshot AI z oknem miliona tokenów. Sprawdza się tam, gdzie długi kod, manuskrypt książki albo zestaw dokumentów wymagają ostrej analizy bez blokad po drodze.",
      workflowTitle: "Sprawdź rozumowanie na długim kontekście za jednym razem",
      prepare:
        "Otwórz czat z {{model}} i wklej dwa lub trzy długie dokumenty albo cały plik modułu. Potwierdź raz 18+ dla poziomu Bez cenzury, a do krótkich dopytań miej pod ręką tańszy DeepSeek V4.1 Flash Uncensored.",
      prompt:
        "Przeczytaj poniższy projekt umowy i wypisz każdy zapis przerzucający odpowiedzialność na freelancera. Zacytuj dokładne brzmienie, wyjaśnij realne ryzyko finansowe po ludzku i zaproponuj jednozdaniową poprawkę do każdego punktu.",
      check:
        "Porównaj każdy cytat z oryginałem, żeby wyłapać ewentualne przeinaczenia. Jeśli chcesz drugą ocenę, przełącz się w tym samym wątku na GLM 5.3 Uncensored i zestaw obie listy.",
      question:
        "Jak Kimi K3.1 Pro Uncensored wypada na tle GLM 5.3 Uncensored?",
      answer:
        "Oba mają 1M tokenów kontekstu na poziomie Bez cenzury. {{model}} błyszczy przy gęstej syntezie i długich tekstach, natomiast GLM 5.3 Uncensored jest tańszy za odpowiedź i szybki w ogólnym rozumowaniu. Możesz je zmieniać w jednym czacie.",
    },
    videoGen: {
      title: "Generator wideo AI bez cenzury: modele i cennik",
      description:
        "Porównaj modele wideo AI bez cenzury w jednym studiu: Seedance 2.5 Uncensored, Flash Uncensored, Wan 3.0 i Kling 3.0. Ceny za klip i zasady filtrów.",
      lead: "Większość generatorów wideo odrzuca mroczne kino, tematy dla dorosłych czy ostrzejszą akcję, zanim wyrenderuje pierwszą klatkę. Tutaj wybierasz dedykowane modele Bez cenzury jak {{model}} obok otwartych opcji Wan 3.0 i Kling 3.0, z jawną ceną za klip i zerowym kosztem przy odrzuceniu.",
      workflowTitle: "Wygeneruj czyste ujęcie z opisu tekstowego",
      prepare:
        "Potwierdź jednorazowo 18+, żeby odblokować wideo bez cenzury. Otwórz studio z karty {{model}}, ustaw proporcje i długość klipu, a następnie opisz jedną czytelną akcję.",
      prompt:
        "Średni najazd kamery podążający za samotnym kurierem biegnącym nocą po mokrym od deszczu dachu, gdy w tle przesuwają się snopy reflektorów. Mokre odbicia, ziarno 35 mm, sodowe latarnie, spokojny ruch kamery.",
      check:
        "Obejrzyj klip w pełnym rozmiarze: sprawdź dłonie, spójność światła i płynność ruchu. Jeśli model złagodzi detal lub rozmyje akcję, uruchom ten sam prompt na {{model}}, Seedance 2.5 Flash Uncensored i Wan 3.0.",
      question: "Które modele wideo są tu naprawdę bez cenzury?",
      answer:
        "Seedance 2.5 Uncensored i Seedance 2.5 Flash Uncensored działają na poziomie Bez cenzury po jednorazowym potwierdzeniu 18+. Wan 3.0 i Kling 3.0 są na poziomie Otwarte: nie dokładamy własnego filtra, ale dostawca zachowuje swoją moderację. Odrzucone zlecenie nic nie kosztuje.",
    },
    spicychat: {
      title: "Alternatywy dla SpicyChat (2026): roleplay bez kolejek",
      description:
        "Porównaj alternatywy dla SpicyChat do roleplay AI bez cenzury, bez kolejek i sztywnych planów. Przetestuj Venice Role Play, DeepSeek i GLM online.",
      lead: "SpicyChat przyciąga gotowymi botami dla dorosłych, ale w darmowym planie trzyma użytkowników w kolejkach, a lepszą pamięć chowa za rocznymi pakietami. Jeśli wolisz odpowiedzi od ręki, kontekst do 1M tokenów i pełny wybór modelu bez cenzury, sprawdź te opcje w przeglądarce.",
      workflowTitle: "Przenieś trwającą historię bez utraty klimatu",
      prepare:
        "Skopiuj opis postaci, obecne miejsce akcji i trzy kluczowe fakty ze starego czatu. Otwórz {{model}} w przeglądarce bez żadnej instalacji, potwierdź raz 18+ i wklej skrót w pierwszej wiadomości.",
      prompt:
        "Sceneria: ciasna orbitalna stacja złomowa z kończącym się tlenem. Grasz Vance'a, cynicznego głównego mechanika, który bardziej ufa maszynom niż załodze. Do 180 słów, ściśle w trzeciej osobie, bez pisania kwestii ani ruchów mojej postaci. Scena rusza, gdy wyje alarm grodzi.",
      check:
        "Rozegraj pięć tur i zobacz, jak model pilnuje ekwipunku, ran i tonu. Gdy kampania się rozrośnie i potrzebujesz dłuższej pamięci, przełącz się w tym samym wątku na DeepSeek V4.1 Flash Uncensored.",
      question: "Czym to się różni od SpicyChat?",
      answer:
        "Nie stoisz w kolejkach i nie jesteś skazany na jeden ukryty model. Widzisz dokładną nazwę modelu, rozmiar kontekstu i koszt wiadomości, a w trakcie tej samej sceny przełączasz się między {{model}}, DeepSeek V4.1 Flash Uncensored i GLM 5.3 Flash Uncensored.",
    },
    coding: {
      title: "Modele bez cenzury do wypróbowania w Claude Code",
      description:
        "Wybierz model bez cenzury, który obsługuje wywołania narzędzi. Uporządkuj z nim eksport CSV i sprawdź wynik testem regresji.",
      lead: "Claude Code może korzystać z modelu bez cenzury przez punkt końcowy zgodny z Anthropic. Wybierz model obsługujący wywołania narzędzi, na przykład {{model}}, żeby agent mógł czytać pliki, edytować kod i uruchamiać testy. Sprawdź go najpierw na małej refaktoryzacji i zweryfikuj wynik, zanim zlecisz większe zadanie.",
      workflowTitle: "Przetestuj model na refaktoryzacji CSV",
      prepare:
        "Po zakupie utwórz klucz API w Ustawieniach. Ustaw zmienną ANTHROPIC_BASE_URL na bazowy adres Anthropic bez końcówki /v1, ANTHROPIC_AUTH_TOKEN na swój klucz, a ANTHROPIC_MODEL na {{modelId}}. Zacznij w małym repozytorium z czystym drzewem roboczym. Poradnik konfiguracji poniżej omawia dodatkowe ustawienia modeli w Claude Code.",
      prompt:
        "Przeczytaj src/export.ts. Plik skleja wiersze CSV przez łączenie ciągów znaków. Najpierw dopisz test regresyjny z trzema wierszami: zwykły tekst, przecinek w polu oraz podwójny cudzysłów w polu. Uruchom go. Potem zrefaktoryzuj kod do jednej funkcji pomocniczej toCsvRow(fields), która ujmuje w cudzysłów pola z przecinkami, cudzysłowami lub znakami nowej linii i podwaja cudzysłowy wewnątrz. Zachowaj wszystkie eksportowane sygnatury. Uruchom testy ponownie i pokaż oba wyniki.",
      check:
        "Przejrzyj diff i sam uruchom testy. Test regresyjny powinien nie przejść przed refaktoryzacją i przejść po niej. Sprawdź, czy nie zmieniło się nic poza kodem CSV. Jeśli agent wykłada się na wywołaniu narzędzia, sprawdź flagę supports_tools dla wybranego ID w GET /v1/models.",
      question: "Który model bez cenzury najlepiej sprawdza się w Claude Code?",
      answer:
        "Szukaj obsługi narzędzi i kontekstu wystarczającego na twoje repozytorium oraz instrukcje agenta. Zacznij od {{model}}, a jeśli chcesz porównać wyniki, puść to samo zadanie regresyjne na innym modelu. GET /v1/models zwraca ID każdego modelu wraz z flagą obsługi narzędzi.",
    },
    text: {
      title: "Generator tekstów AI bez cenzury",
      description:
        "Napisz szkic eseju, felietonu albo stanowiska na podstawie własnych źródeł. Przed publikacją sprawdź każde twierdzenie.",
      lead: "Generator tekstów AI bez cenzury przygotuje szkic felietonu, eseju albo stanowiska na podstawie twojego briefu i notatek źródłowych. Otwórz czat z {{model}}, podaj tezę, której chcesz bronić, i poproś o tekst oparty wyłącznie na dostarczonych faktach. Każde dodane twierdzenie oznacz do weryfikacji i sprawdź przed publikacją.",
      workflowTitle: "Od briefu do gotowego szkicu",
      prepare:
        "Napisz pięcioliniowy brief: odbiorca, stanowisko, długość, ton i jedno działanie, które ma podjąć czytelnik. Pod spodem wklej sprawdzone notatki źródłowe: liczby, cytaty, linki. Słabe notatki dają słabe argumenty.",
      prompt:
        "Napisz felieton na 700 słów do lokalnej gazety z tezą, że miasto powinno zlikwidować darmowe parkowanie w centrum. Odbiorcy: właściciele małych sklepów, którzy boją się odpływu klientów. Ton: rzeczowy, z szacunkiem, bez żargonu. Korzystaj wyłącznie z faktów z moich notatek poniżej, a każde dopisane twierdzenie oznacz tagiem [SPRAWDŹ]. Zacznij od najmocniejszego kontrargumentu i odeprzyj go w drugim akapicie. Zakończ jednym konkretnym postulatem do rady miasta.",
      check:
        'Wyszukaj w szkicu wszystkie znaczniki [SPRAWDŹ] i każde takie zdanie potwierdź albo wytnij. Porównaj wszystkie liczby ze swoimi notatkami. Potem poproś o jedną turę redakcji: "Skróć o 15 procent, utrzymaj tezę, wyostrz trzeci akapit." Jeśli finał rozmył się w bezpieczne wyważanie racji, napisz wprost, że puenta ma bronić stanowiska z briefu.',
      question: "Czy generator tekstów bez cenzury nadaje się tylko do fikcji?",
      answer:
        "Te same modele czatowe świetnie radzą sobie z tekstami użytkowymi i publicystyką: felietonami, esejami czy stanowiskami. Określ swoją tezę od razu w pierwszym poleceniu, potem wyłap niepotwierdzone twierdzenia i dopracuj zakończenie tak, by broniło dokładnie tego, co założyłeś.",
    },
    roleplay: {
      title: "Odgrywanie ról bez cenzury z Venice",
      description:
        "Stwórz postać i rozegraj scenę z {{model}}. Sprawdź, jak zachować styl wypowiedzi i spójność fabuły w długiej rozmowie.",
      lead: "{{model}} jest dostrojony specjalnie do odgrywania postaci. Wybierz go w czacie, wklej kartę bohatera i otwórz scenę konkretną sytuacją. Kilka twardych faktów w pierwszej wiadomości daje modelowi punkt oparcia, gdy w długiej sesji imiona, styl mowy albo szczegóły fabuły zaczynają się rozjeżdżać.",
      workflowTitle: "Jak poprowadzić spójną scenę",
      prepare:
        "Zapisz sześcioliniową kartę postaci: imię, wiek, rola, sposób mówienia, główny cel i jedna rzecz, której bohater nigdy nie zrobi. Dopisz kartę sceny: miejsce, pora, kto jeszcze jest obok. Trzymaj obie w notatniku, żeby móc je później wkleić ponownie.",
      prompt:
        "Jesteś Marą Voss, 52-letnią kapitan portu w spowitym mgłą miasteczku w 1890 roku. Mówisz krótkimi, suchymi zdaniami i nigdy nie okazujesz strachu. Chcesz ustalić, kto zatopił statek z zaopatrzeniem. Nie wychodź z roli, pisz tylko słowa i działania Mary, nigdy nie mów ani nie działaj za mnie. Scena: biuro portowe o północy, deszcz bije o szyby. Jestem młodym urzędnikiem z firmy ubezpieczeniowej, który właśnie wszedł z przemokniętą księgą rachunkową. Zaczynaj.",
      check:
        'Po dziesięciu turach zapytaj poza rolą: "(OOC: wypisz wszystkie imiona, miejsca i fakty, które ustaliliśmy do tej pory.)" Porównaj listę ze swoimi notatkami. Jeśli coś się rozjechało, popraw to w jednej linijce OOC i wklej kartę postaci jeszcze raz. Powtarzaj ten krok, gdy rozmowa robi się długa albo postać traci swój ton.',
      question:
        "Czym model do roleplayu różni się od ogólnego modelu Venice bez cenzury?",
      answer:
        "Wariant do roleplayu jest dostrojony tak, by trzymać charakter postaci i pchać scenę do przodu. Ogólny model Venice lepiej sprawdza się przy pytaniach i codziennych zadaniach. Przełącz je w tym samym czacie, żeby na własne oczy porównać, jak prowadzą tę samą postać.",
    },
    image: {
      title: "Czy {{model}} tworzy obrazy bez cenzury?",
      description:
        "Dostawca {{model}} moderuje polecenia. Sprawdź, jak szybko przetestować na obrazie różne światło, kolory i ustawienie kadru.",
      lead: "{{model}} znajduje się w naszym katalogu na poziomie Otwarty. Zewnętrzny dostawca stosuje własną moderację, więc może odrzucać prompty z treściami dosłownymi. Wykorzystaj go do szybkich szkiców z tekstu, gdy chcesz sprawdzić światło, kadr albo kolorystykę, zanim wybierzesz finalną kompozycję.",
      workflowTitle: "Dopracuj prompt w trzech podejściach",
      prepare:
        "Ułóż prompt najpierw w czacie: opisz obiekt, scenerię, światło i styl, a potem poproś o jeden zwięzły opis obrazu. Otwórz generator obrazów z karty {{model}}, dzięki czemu ten model będzie od razu wybrany.",
      prompt:
        "Kuchnia latarnika o świcie, miedziany czajnik na żeliwnym piecu, para łapiąca niskie pomarańczowe słońce przez okno ze smugami soli, fotografia 35mm, płytka głębia ostrości, przygaszony morski turkus i bursztyn, bez ludzi, bez tekstu.",
      check:
        "Wygeneruj ten sam prompt ponownie, zmieniając po jednym elemencie naraz: najpierw światło, potem obiektyw, na końcu paletę barw. Zachowaj wersję najbliższą założeniom i zapisz dokładną treść promptu, żeby móc do niej wrócić.",
      question: "Co zrobić, gdy {{model}} odrzuci mój prompt?",
      answer:
        "Zewnętrzny dostawca stosuje własną moderację. Jeśli potrzebujesz modelu do dojrzałych tematów, poszukaj w kartach modeli poziomu Bez cenzury. Te warianty wymagają jednorazowego potwierdzenia ukończenia 18 lat.",
    },
    video: {
      title: "Wideo AI bez cenzury z {{model}}",
      description:
        "Z opisu tekstowego utwórz klip z {{model}}. Zaplanuj jedno ujęcie, wybierz długość filmu i sprawdź ruch kamery w gotowym materiale.",
      lead: "{{model}} zamienia prompt tekstowy w krótki klip wideo. Osobny wariant Bez cenzury daje przestrzeń na mroczniejsze tematy, ale nadal potrafi złagodzić część treści dosłownych. Opisz jedną akcję, za którą kamera łatwo nadąży, wybierz długość klipu i sprawdź, jak model poradził sobie z ruchem.",
      workflowTitle: "Zaplanuj, opisz, wyrenderuj, obejrzyj",
      prepare:
        "Zaplanuj obiekt, jedną czynność, ruch kamery i światło. Otwórz generator wideo z karty {{model}}, aby ten model był od razu wybrany. Zanim wkleisz prompt, ustaw długość klipu i rozdzielczość.",
      prompt:
        "Powolny najazd kamery na kobietę w przemoczonym trenczu pod migoczącym neonem w wąskim zaułku nocą. Podnosi kołnierz i patrzy prosto w obiektyw. Chłodne niebieskie i magentowe światło, odbicia na mokrym asfalcie, ziarno filmu.",
      check:
        "Obejrzyj klip na pełnym ekranie. Sprawdź, czy czynność dzieje się raz, czy twarz i dłonie nie zniekształcają się oraz czy kamera wykonuje dokładnie taki ruch, o jaki prosiłeś. Jeśli złożona akcja stale się rozpada, rozbij ją na dwa osobne ujęcia.",
      question: "Co wariant wideo Bez cenzury nadal potrafi złagodzić?",
      answer:
        "Dostawca może złagodzić treści dosłowne nawet na ścieżce Bez cenzury. Zanim użyjesz ujęcia, porównaj gotowy klip ze swoim planem, szczególnie jeśli konkretny detal ma znaczenie dla historii.",
    },
  },
};
