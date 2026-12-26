# Nattprat

Webbapp som spelar in när du pratar i sömnen och sparar klippen krypterat på telefonen.

## Installation

Mikrofonen fungerar bara på en säker adress (`https://`). GitHub Pages ger en gratis.

1. Skapa ett publikt repo som heter `nattprat` på GitHub.
2. Välj **Add file → Upload files**. Dra in allt som ligger i den här mappen, även undermapparna, och tryck **Commit changes**.
3. Gå till **Settings → Pages**. Välj **Deploy from a branch**, `main` och `/ (root)`, och tryck **Save**.
4. Öppna `https://DITT-NAMN.github.io/nattprat/` i telefonen efter någon minut.
5. Lägg till sidan på hemskärmen från webbläsarens meny.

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
- På iPhone krävs minst iOS 16.4, eller iOS 18.4 om appen startas från hemskärmen. Annars går skärmen inte att hålla vaken.
- Gamla klipp raderas när appen öppnas, inte av sig själva i bakgrunden.
- Alla sidor under samma `DITT-NAMN.github.io` delar lagring i webbläsaren. Lägg inte upp främmande kod på en annan sida där.
- Rensar du webbläsarens data försvinner klippen. Det finns ingen säkerhetskopia.

## License

MIT. Röstmodellen Silero VAD är också MIT (`LICENS-SILERO.txt`). Typsnittet Familjen Grotesk har SIL Open Font License (`typsnitt/LICENS-OFL.txt`).
