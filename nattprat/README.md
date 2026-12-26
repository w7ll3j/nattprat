# Nattprat

Webbapp som spelar in när du pratar i sömnen och sparar klippen krypterat på telefonen.

## Installation

Mikrofonen fungerar bara på en säker adress (`https://`). GitHub Pages ger en gratis.

1. Skapa ett publikt repo som heter `nattprat` på GitHub.
2. Välj **Add file → Upload files**. Dra in allt som ligger i den här mappen, även undermapparna, och tryck **Commit changes**.
3. Gå till **Settings → Pages**. Välj **Deploy from a branch**, `main` och `/ (root)`, och tryck **Save**.
4. Vänta någon minut och öppna `https://DITT-NAMN.github.io/nattprat/` i Safari på iPhone.
5. Tryck **Dela → Lägg till på hemskärmen**. Slå på **Öppna som webbapp** och tryck **Lägg till**.
6. Öppna Nattprat från hemskärmen och gör klart första starten där, inte i Safari.

Repot innehåller bara appens kod. Inspelningarna hamnar aldrig där.

Prova på datorn först (`localhost` räknas som säker):

```bash
uv run python -m http.server 8000
# öppna sedan http://localhost:8000/#test
```

## Usage

1. Sätt i laddaren, dra ner ljusstyrkan och slå på Stör ej.
2. Öppna Nattprat och tryck **Starta natten**. Lås inte telefonen.
3. Håll in **Stoppa** på morgonen. Nattens klipp visas direkt.

Lägg till `#test` sist i adressen för att mäta bakgrundsljudet i 5 sekunder i stället för 60.

Har du ändrat i koden? Höj siffran i `VERSION` i `sw.js`, annars visar telefonen den gamla versionen.

Hur koden fungerar och hur du testar varje steg står i [GUIDE.md](GUIDE.md).

## Antaganden

- Telefonen ligger med skärmen på hela natten. En webbsida får inte lita på att mikrofonen fungerar när skärmen är låst.
- Vaken skärm kräver iOS 18.4 eller senare när appen startas från hemskärmen. I Safari räcker 16.4.
- Safari raderar sidors lagring efter sju dagar utan besök. Appar på hemskärmen är undantagna.
- Appen på hemskärmen och sidan i Safari har var sin lagring. Klipp och kod delas inte.
- Gamla klipp raderas när appen öppnas, inte av sig själva i bakgrunden.
- Alla sidor under samma `DITT-NAMN.github.io` delar lagring i webbläsaren. Lägg inte upp främmande kod på en annan sida där.
- Rensar du webbläsarens data försvinner klippen. Det finns ingen säkerhetskopia.

## License

MIT. Röstmodellen Silero VAD är också MIT (`LICENS-SILERO.txt`). Typsnittet Familjen Grotesk har SIL Open Font License (`typsnitt/LICENS-OFL.txt`).
