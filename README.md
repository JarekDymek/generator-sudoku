# Sudoku 4×A4 — Training, ranking i generator PWA

Generator tworzy cztery różne sudoku 9×9 na jednej stronie A4. Możesz wybrać jeden z czterech poziomów trudności i dołączyć osobną stronę z rozwiązaniami. Każda plansza jest sprawdzana pod kątem jednego rozwiązania i rozwiązywalności logicznej.

## Publikacja w GitHub Pages

Repozytorium publikuje aplikację automatycznie przez GitHub Actions po każdym wypchnięciu zmian do gałęzi `main`.

1. Wgraj zawartość tego katalogu do głównego katalogu repozytorium GitHub.
2. W ustawieniach repozytorium otwórz **Pages** i jako źródło wybierz **GitHub Actions**.
3. Po zakończeniu zadania `Publish Sudoku 4xA4 PWA` otwórz adres Pages wyświetlony w podsumowaniu wdrożenia.

GitHub Pages udostępnia stronę przez HTTPS, wymagane do instalacji PWA. Frontend nie wymaga instalowania bibliotek. Training korzysta z Supabase Edge Function i PostgreSQL.

## Instalacja

- **Android:** otwórz adres Pages w Chrome, wybierz menu i naciśnij „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”.
- **iPhone / iPad:** otwórz adres w Safari, naciśnij „Udostępnij”, a następnie „Dodaj do ekranu początkowego”.
- **Komputer:** otwórz stronę w Chrome lub Edge i wybierz ikonę instalacji w pasku adresu albo pozycję instalacji w menu.

Po pierwszym otwarciu aplikacja buforuje pliki na urządzeniu. Generator i swobodna gra działają offline; Training, rejestracja i ranking wymagają internetu. Nowe urządzenie musi połączyć się z internetem przynajmniej raz, aby pobrać aplikację.

## Drukowanie

Wybierz poziom, wygeneruj zestaw i naciśnij **Drukuj / Zapisz PDF**. Strona z odpowiedziami jest opcjonalna. W oknie drukowania wybierz A4, orientację pionową i skalę 100%.

## Gra na urządzeniu

Dotknij wybranej planszy lub przycisku **Graj na ekranie**. Plansza otworzy się w powiększonym widoku. Wybierz pole i cyfrę na klawiaturze ekranowej; na komputerze działają również cyfry, strzałki oraz Delete/Backspace. Liczby startowe są chronione. Dostępne są cofanie ruchu, usuwanie cyfry i sprawdzanie wpisów.

**Wróć do 4 plansz** zachowuje odpowiedzi. **Drukuj zestaw z wpisami** drukuje cztery plansze razem z uzupełnionymi cyframi. Postępy zapisują się wyłącznie w przeglądarce na tym urządzeniu. Wygenerowanie nowego zestawu z wpisanymi odpowiedziami wymaga potwierdzenia. Widok gry wypełnia okno również bez obsługi systemowego pełnego ekranu, np. na iPadzie.

## Poziomy

| Poziom | Wpisane liczby | Puste kratki |
|---|---:|---:|
| Łatwy | 40–41 | 40–41 |
| Średni | 30–35 | 46–51 |
| Wysoki | 25–30 | 51–56 |
| PRO | 17–20 | 61–64 |

Liczba wskazówek jest tylko przybliżeniem trudności. Aplikacja sprawdza unikalność rozwiązań oraz rozwiązywalność dedukcyjną bez zgadywania.


## Training i rejestracja

- Nick (2–24 znaki) i hasło (8–128 znaków), bez e-maila. Nick i wyniki są publiczne po potwierdzeniu w formularzu. Brak odzyskiwania zapomnianego hasła.
- Hasło: PBKDF2-SHA256, 210 000 iteracji i osobna losowa sól. Hasło nigdy nie trafia do localStorage. Sesja 30 dni ma losowy token; baza przechowuje tylko jego SHA-256.
- Trening zapisuje każdy potwierdzony ruch online i przywraca rozpoczętą planszę na innym urządzeniu po zalogowaniu. W czasie zapisu klawiatura jest blokowana; przy braku sieci należy ponowić ruch. Rewizje chronią przed podwójnym naliczeniem błędu po ponowieniu żądania.
- 8 różnych ukończonych plansz łatwych odblokowuje średni; 8 średnich — wysoki; 8 wysokich — PRO. Podpowiedzi nie wykluczają gry z postępu. Generator do druku nie zdobywa punktów.
- Podstawa punktacji: 100 / 200 / 350 / 500. Nowy błędny wpis: −10% podstawy, podpowiedź: −25%; łączna kara zaokrąglana w dół. Minimum: 10% podstawy. Usunięcie cyfry nie dodaje błędu. Wynik ustala serwer.
- Rekord osobisty to najwyższy wynik punktowy na danym poziomie. Pierwsza wygrana i poprawienie rekordu uruchamiają fanfary, mikroanimację i konfetti z pełnym nickiem. Remis nie uruchamia efektów. Dźwięk można wyłączyć; `prefers-reduced-motion` wyłącza animacje.
- Ranking TOP 50, ogólny lub tygodniowy, także z filtrem poziomu. Tydzień zaczyna się w poniedziałek według Europe/Warsaw. Remisy: więcej ukończeń, następnie nick alfabetycznie. Historia: 20 ostatnich ukończeń.

## Backend

Projekt Supabase: `tuxtnlqtakhtvdesbmow`. Funkcja `sudoku-training` ma własne uwierzytelnianie, dlatego `verify_jwt=false`. Endpoint jest zapisany w `training.js`. Klucz uprzywilejowany jest dostępny wyłącznie w środowisku Edge Function.

Tabele i funkcje mają prefiks `sudoku_`. Nie zmieniają danych innych aplikacji. Wszystkie tabele mają RLS i odebrane uprawnienia dla `anon` i `authenticated`; dostęp ma wyłącznie serwer przez `service_role`. Funkcje SQL są `SECURITY INVOKER`, z odebranym publicznym EXECUTE. Serwer generuje plansze, sprawdza poziom, wykonuje ruchy i wylicza punkty. Klucz odpowiedzi nie jest wysyłany do treningowego klienta.

Migracje w `supabase/migrations/` należy zastosować w kolejności. Funkcję wdraża się z `supabase/functions/sudoku-training/index.ts` i `core.mjs`. `core.mjs` jest kopią generatora z początku `app.js`; test wykrywa rozbieżności. Workflow GitHub Pages publikuje jawnie wskazane pliki frontendu; `_config.yml` wyklucza backend i testy również w równoległym, starszym trybie publikacji Jekyll. Po zmianie zasobów zwiększ wersję cache w `sw.js`.

## Weryfikacja

- `node --test tests/*.test.cjs` — generator, jednoznaczność, swobodna gra, podpowiedzi i punktacja.
- `tests/progression.sql` — test transakcyjny z ROLLBACK: progi 7/8 i 8/8, wszystkie poziomy, 32 rozwiązania, brak podwójnych punktów, rekordy/remisy i własność gier.
- `node tests/live-training.cjs` — opcjonalny test wdrożonego API z tymczasowym kontem `QA-sudoku-*`. Sprawdza logowanie, blokadę, błędy/podpowiedzi, ukończenie, ranking i ponowne logowanie. Po teście usuń wyłącznie to konto według nicku z `/tmp/sudoku-qa-nickname`.
