# SpokojnePrawko — frontend

Interfejs działa po polsku, ukraińsku i angielsku. Strona główna zaczyna się od prawdziwego pytania z filmem i prowadzi do trzech osobnych stron:

- `/practice` — spokojna praktyka: wybór części egzaminu i tematu, potem zestaw do 10 pytań na pełnym ekranie, bez limitu czasu, z poprawną odpowiedzią po każdym pytaniu i podsumowaniem błędów. Adres `/practice?topic=overtaking` od razu otwiera zestaw z tematu.
- `/exam` — symulacja WORD w dwóch częściach: podstawowa (20 pytań Tak/Nie), potem specjalistyczna (12 pytań A/B/C). 25 minut, wynik osobno dla każdej części i przegląd odpowiedzi po zakończeniu.
- `/car` — model 3D samochodu (three.js, zbudowany w kodzie, bez pobranych plików): komora silnika, światła z polskimi nazwami, kabina z animacją włączania krok po kroku i losowanie zadania. Lista 13 punktów pochodzi z rozporządzenia (Dz.U. 2023 poz. 2659, załącznik nr 1, tabela 3). Kształt auta i lampy: `app/car/exterior.ts`, kabina: `app/car/cabin.ts`, kamera i kliknięcia: `app/car/scene.ts`.

Angielskie pytania są dostępne dla wszystkich kategorii, ukraińskie dla kategorii B. Oba tłumaczenia pochodzą z oficjalnego katalogu. Język można zmienić przed rozpoczęciem ćwiczeń lub egzaminu.

W praktyce SpokojnePrawko pokazuje krótką wskazówkę do powtórki po co najmniej trzech błędach w ostatnich pięciu pytaniach z rozpoznanego obszaru. Tematy są szacowane po treści pytań, a nie są oficjalną klasyfikacją WORD. Historia z maksymalnie 5000 odpowiedzi pozostaje lokalnie w przeglądarce; nie jest wysyłana na serwer i można ją usunąć z poziomu praktyki. To nie jest jeszcze asystent AI ani RAG.

Po błędnej odpowiedzi praktyka pokazuje wyjaśnienie i oficjalne źródło, jeśli dokładne pytanie ma sprawdzony wpis redakcyjny. W symulacji WORD takie wyjaśnienie jest widoczne dopiero w przeglądzie po zakończeniu egzaminu. Pokrycie katalogu jest na razie celowo niewielkie; brak wyjaśnienia jest wyświetlany jawnie.

## Uruchomienie lokalne

Uruchom backend w pierwszym oknie terminala, z katalogu głównego projektu:

```sh
source .venv/bin/activate
python -m uvicorn backend.main:app --reload --port 8000
```

W drugim oknie terminala uruchom frontend:

```sh
cd frontend
npm install
npm run dev
```

Otwórz [http://localhost:3000](http://localhost:3000). Backend musi działać, aby pobierać pytania i rozpoczynać egzamin. Informacje o imporcie katalogu i materiałów są w [`backend/README.md`](../backend/README.md).
