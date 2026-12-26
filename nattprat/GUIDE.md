# Guide till Nattprat

Så fungerar koden, och så testar du varje steg på en riktig telefon. Gör testerna i ordning och gå inte vidare förrän ett steg fungerar.

## Steg 0: vad är en webbapp?

En webbapp är en vanlig webbsida som beter sig som en app. Tre sorters filer bygger upp den:

- **HTML** (`index.html`) är stommen: rubriker, knappar och listor.
- **CSS** (`stil.css`) är utseendet: färger, storlekar och avstånd.
- **JavaScript** (mappen `js`) är det som händer: lyssna, spara och spela upp.

Tänk på ett hotell. HTML är byggnaden, CSS är inredningen och JavaScript är personalen.

`index.html` startar `js/app.js`, som sedan hämtar de andra filerna med ordet `import`. Varje fil har ett eget ansvar.

| Fil | Ansvar |
|---|---|
| `app.js` | Knappar och byte mellan vyer |
| `mikrofon.js` | Öppnar mikrofonen och märker avbrott |
| `ljudarbetare.js` | Räknar om ljudet till rätt takt |
| `nattvakt.js` | Bestämmer när ett klipp börjar och slutar |
| `ljudkod.js` | Packar och packar upp ljudet |
| `lager.js` | Krypterar och sparar |
| `natt.js` | Håller skärmen vaken och kopplar ihop allt under natten |
| `morgon.js` | Morgonvyn |
| `rost.js` | Skiljer tal från annat ljud |
| `rost-vikter.js` | Röstmodellens siffror |

## Innan du testar: ställ in din iPhone

1. **Versionen.** Gå till **Inställningar → Allmänt → Om**. Du behöver iOS 18.4 eller senare.
2. **Hemskärmen.** Öppna adressen i Safari, tryck **Dela → Lägg till på hemskärmen**, slå på **Öppna som webbapp** och tryck **Lägg till**. Öppna sedan alltid Nattprat därifrån.
3. **Strömsparläget av.** Gå till **Inställningar → Batteri**. På iPhone 15 och senare ligger det under **Strömläge**. Läget kan göra att skärmen släcks.
4. **Ljusstyrkan ner.** Dra ner reglaget i Kontrollcenter.
5. **Stör ej på.** Annars kan ett samtal bryta lyssnandet.
6. **Bluetooth-hörlurar från.** Är hörlurar anslutna kan telefonen lyssna med deras mikrofon.

Testläget (`#test`) följer inte med till hemskärmen. Kör därför de snabba testerna i Safari, och test 1 och 2 i steg 2 från hemskärmen.

## Steg 1: lyssna och spela in

**Filer:** `mikrofon.js`, `ljudarbetare.js`, `nattvakt.js`, `ljudkod.js`

### Så fungerar det

Ljudet kommer i **rutor** (frames) på 32 millisekunder. `nattvakt.js` räknar ut hur stark varje ruta är i **decibel** (dB). Noll är det starkaste mikrofonen klarar och tystare ljud är negativa tal. Därför är −30 dB starkare än −60 dB.

**Tröskeln** (threshold). Den första minuten samlar appen in ljudnivåer och räknar ut hur ditt rum låter. Tröskeln läggs en bit över det. Med mellankänslighet är det 11 dB. Bakgrunden räknas om var 30:e sekund, så att regn eller en fläkt inte spelas in hela natten.

**Ringbufferten** (ring buffer). De senaste 3 sekunderna ligger alltid i arbetsminnet. Tänk på en övervakningskamera som spelar över sitt eget band: det gamla försvinner hela tiden. Först när något hörs sparas bandet. Därför kommer början av meningen med.

**Slutet.** När det har varit tyst i 10 sekunder avslutas klippet. Det mesta av tystnaden klipps bort. Ljud som håller på längre än 10 minuter delas i flera klipp.

**Packningen** (kompression). `ljudkod.js` sparar skillnaden mellan ljudproverna i stället för hela värdet. En timmes inspelat ljud blir ungefär 29 MB i stället för 115 MB.

### Testa på telefonen

1. Öppna din adress med `#test` på slutet, till exempel `https://DITT-NAMN.github.io/nattprat/#test`.
2. Tryck **Starta natten** och tillåt mikrofonen. Var tyst i 5 sekunder.
3. Säg "ett två tre fyra fem" i normal ton. Texten ska byta till **Lyssnar och spelar in**.
4. Var tyst i 10 sekunder. Texten ska gå tillbaka till **Lyssnar**.
5. Håll in **Stoppa** och spela upp klippet.

**Rätt:** du hör ordet "ett" från början.
**Inget klipp?** Rör skärmen och titta på mätaren. Stapeln måste gå förbi strecket. Höj annars känsligheten.

## Steg 2: hela natten

**Filer:** `natt.js`, `mikrofon.js`, `lager.js`

### Så fungerar det

**Vakenlåset** (Screen Wake Lock) är en fråga till telefonen: "släck inte skärmen så länge jag är framme". Det gäller före telefonens egen inställning. Telefonen får säga nej, till exempel i energisparläge. Då varnar appen och försöker igen.

**Vakthunden** (watchdog). Varannan sekund kontrollerar `mikrofon.js` att det fortfarande kommer ljud. Har det varit slut i 6 sekunder räknas det som ett avbrott. Appen skriver upp tiden och försöker öppna mikrofonen igen.

**Hjärtslaget** (heartbeat). Var 30:e sekund sparar appen "jag lever fortfarande". Kraschar allt visar det senaste hjärtslaget ungefär när natten bröts.

**Kryptering** (encryption). Varje sekund ljud krypteras med **AES-256-GCM** och skrivs direkt till **IndexedDB**, webbläsarens databas på telefonen. Nyckeln är 256 slumpade bitar. Väljer du en kod låses nyckeln in med en andra nyckel, som räknas fram ur koden med **PBKDF2**. Den räkningen upprepas 600 000 gånger, så att det går långsamt att gissa koder.

### Testa på telefonen

1. **Vaken skärm:** gå till **Inställningar → Visning och ljusstyrka → Lås automatiskt** och välj 30 sekunder. Starta natten och rör inte telefonen på 5 minuter. Skärmen ska fortfarande vara tänd.
2. **Samtal:** ring telefonen från en annan telefon, svara och lägg på. Gå tillbaka till sidan. Den ska visa **Lyssnar** igen, och på morgonen står det om något bröts.
3. **Krasch:** börja prata och svep bort appen mitt i meningen, som när du stänger vilken app som helst. Öppna Nattprat igen. Du ska få frågan **Fortsätt natten**, och klippet ska finnas under Morgon.
4. **Låst skärm:** starta, lås telefonen med strömknappen, prata, lås upp och stoppa. Då vet du hur just din telefon beter sig. Räkna inte med att det fungerar.

5. **Väckarklockan:** ställ ett larm två minuter fram medan appen lyssnar. Kontrollera att det låter som vanligt innan du litar på det en vardag.

Kör sedan ett par timmar en kväll med laddaren i, innan du litar på appen en hel natt. Känn på telefonen: den ska vara ljummen, inte het.

## Steg 3: morgonvyn

**Filer:** `morgon.js`, `lager.js`

### Så fungerar det

Bilden överst är nattens landskap. Höjden är den starkaste ljudnivån varje minut. Det är bara siffror och inget ljud. Klipp med tal är laxrosa, övriga är blå, och en gul list visar när appen inte lyssnade.

När du trycker på play hämtas bitarna, dekrypteras och sätts ihop till en ljudfil i arbetsminnet. Svagt ljud förstärks. När klippet är slut slängs den olåsta kopian.

`rensaGamla` i `lager.js` tar bort klipp som är äldre än 14 dagar, utom favoriter. Det sker när du öppnar appen eller stoppar en natt.

### Testa på telefonen

1. Gör tre korta klipp i testläget.
2. Spela ett, dra i ljudkurvan och kontrollera att det hoppar.
3. Tryck på stjärnan på ett klipp och radera ett annat.
4. Slå på flygplansläge, stäng sidan och öppna den igen. Allt ska finnas kvar och gå att spela.

## Steg 4: tal eller övrigt ljud

**Filer:** `rost.js`, `rost-vikter.js`

### Så fungerar det

**Röstdetektering** (Voice Activity Detection, VAD) svarar på en enda fråga: låter det här som en människa som pratar? Den vet inte vem som pratar eller vad som sägs.

Appen använder Silero VAD, ett litet neuralt nätverk med öppen källkod. För varje ruta ger det ett tal mellan 0 och 1. Över 0,6 i minst 0,38 sekunder räknas som tal. Klippet märks då **Tal** och delen där någon pratar blir laxrosa i kurvan. Allt annat märks **Övrigt ljud** och sparas ändå.

Modellen gissar, och ibland gissar den fel. Så gick det med 40 inspelningar per ljudtyp ur den öppna testsamlingen ESC-50:

| Ljud | Märktes felaktigt som tal |
|---|---|
| Snarkning | 3 av 40 |
| Andning | 1 av 40 |
| Hosta | 2 av 40 |
| Nysning | 9 av 40 |
| Skratt | 13 av 40 |
| Regn, vind, motor, dammsugare, flygplan | 0 av 200 |

Tydligt mummel utan ord kan också hamna under Övrigt ljud. Lyssna därför även där.

### Testa på telefonen

1. Prata, låtsassnarka, hosta och skrapa med en stol. Vänta 10 sekunder mellan varje.
2. Stoppa och jämför etiketterna.

## Säkerhet: vad skyddar appen mot?

| Hot | Skydd |
|---|---|
| Någon lånar telefonen och öppnar appen | Bara om du har valt en kod |
| Någon kopierar databasen från telefonen | Kryptering. En lång kod skyddar bäst. Utan kod ligger nyckeln på samma telefon |
| Fel i koden skickar iväg ljud | **CSP** (Content Security Policy) i `index.html`: webbläsaren stoppar anslutningar till andra adresser |
| Någon tar över ditt GitHub-konto och byter ut koden | Inget skydd i appen. Ha tvåfaktorsinloggning på GitHub |
| Virus eller någon som redan styr telefonen | Inget skydd |

Antalet klipp och bitar går att se i databasen utan nyckel, men inte klockslag, typ eller ljud.

## Testa dig själv

1. Varför behövs ringbufferten? Vad skulle du höra i klippen utan den?
2. Varför räcker det inte att spara natten när du trycker på Stoppa?
3. En kompis säger: "Det är krypterat, så du behöver ingen kod." Vad svarar du?
4. Vad är skillnaden mellan tröskeln och röstdetekteringen?
