// STEG 1: Nattvakten bestämmer när något ska sparas.
//
// Den här filen vet inget om mikrofonen, skärmen eller lagringen. Den får ljudrutor, räknar,
// och ropar tillbaka "nu börjar ett klipp", "här är en bit", "nu är klippet slut".
// Tack vare det går den att testa med påhittade nätter i datorn.

export const TAKT = 16000;                    // ljudprover per sekund
export const RUTA = 512;                      // prover per ruta
export const RUTOR_PER_SEK = TAKT / RUTA;     // 31,25
export const RUTOR_PER_BIT = 32;              // en bit är drygt en sekund ljud

// Känslighet 1–5: hur många decibel över bakgrunden ett ljud måste vara.
const MARGINAL = { 1: 18, 2: 13, 3: 9, 4: 6, 5: 4 };

const FORBUFFERT = Math.ceil(3 * RUTOR_PER_SEK);        // de senaste 3 sekunderna
const EFTERKLANG = Math.ceil(2 * RUTOR_PER_SEK);        // spara 2 sekunder efter sista ljudet
const LANGSTA_KLIPP = Math.ceil(600 * RUTOR_PER_SEK);   // dela långa ljud var tionde minut
const BAKGRUNDSMINNE = Math.ceil(300 * RUTOR_PER_SEK);  // bakgrunden räknas på 5 minuter
const RUTOR_PER_STAPEL = 16;                            // ljudkurvan får en stapel per halv sekund

const LAGSTA_BAKGRUND = -115;   // lägre än så blir ingen riktig mikrofon
const MAL_BAKGRUND = -60;       // bakgrunden förstärks till ungefär den här nivån
const HOGSTA_FORSTARKNING = 55; // decibel

const TAL_PA = 0.6;      // modellen måste vara så här säker för att tal ska börja
const TAL_AV = 0.45;     // under det här räknas talet som slut
const TAL_PAUS = 4;      // men bara om det håller i sig fyra rutor
const TAL_MINST = 12;    // och talet måste vara minst 12 rutor (0,38 s) långt

export class Nattvakt {
  constructor({ kanslighet, kalibreraSek = 60, tystnadSek = 10, rost, paStart, paBit, paSlut }) {
    this.kanslighet = kanslighet;
    this.matning = Math.round(kalibreraSek * RUTOR_PER_SEK);
    this.rutor = 0;              // hur många rutor som har kommit sedan start
    this.tystnad = Math.round(tystnadSek * RUTOR_PER_SEK);
    this.rost = rost;            // Rostdetektor, eller null om modellen inte gick att ladda
    this.paStart = paStart;
    this.paBit = paBit;
    this.paSlut = paSlut;

    this.nivaer = [];            // ljudnivåer från de senaste fem minuterna
    this.forbuffert = [];        // de senaste tre sekunderna, bara i arbetsminnet
    this.nyligen = [];           // var de senaste åtta rutorna över tröskeln?
    this.talNyligen = [];        // lät de senaste tolv rutorna som tal?
    this.tal = 0;                // hur säker röstmodellen är just nu, 0–1
    this.forstarkning = 1;
    this.klipp = null;
    this.bakgrund = null;
    this.niva = -100;
    this.hp = [0, 0, 0, 0];      // minne för filtret i #mat
  }

  get lage() {
    if (this.klipp) return 'spelar in';
    return this.rutor < this.matning ? 'kalibrerar' : 'lyssnar';
  }

  get troskel() {
    return this.bakgrund === null ? null : this.bakgrund + MARGINAL[this.kanslighet];
  }

  taEmot(raRuta, nu) {
    this.rutor++;
    this.niva = this.#mat(raRuta);
    // Den allra första halva sekunden är mikrofonen på väg att vakna. Räkna inte med den,
    // och inte heller med helt tomma rutor.
    if (this.rutor > 16 && raRuta.some((v) => v !== 0)) this.nivaer.push(this.niva);
    if (this.nivaer.length > BAKGRUNDSMINNE) this.nivaer.shift();

    // Räkna om bakgrunden varje sekund under första minuten, och sedan var 30:e sekund.
    const ofta = this.rutor < this.matning ? 1 : 30;
    if (this.nivaer.length >= 32 && this.rutor % Math.round(ofta * RUTOR_PER_SEK) === 0) this.#matBakgrund();

    const ruta = this.#forstark(raRuta);
    this.tal = this.rost ? this.rost.sannolikhet(ruta) : 0;

    // Det finns två sätt att väcka inspelningen:
    // 1. Ljudet är starkt. Minst 3 av 8 rutor över tröskeln, så att ett enda knäpp inte räknas.
    // 2. Det låter som tal. Minst 8 av 12 rutor, oavsett hur svagt ljudet är.
    const minns = (lista, sant, antal) => {
      lista.push(sant);
      if (lista.length > antal) lista.shift();
      return lista.filter(Boolean).length;
    };
    const starkt = minns(this.nyligen, this.bakgrund !== null && this.niva > this.troskel, 8) >= 3;
    const prat = minns(this.talNyligen, this.tal >= TAL_PA, 12) >= 8;
    this.hors = starkt || prat;

    const del = { ruta, niva: this.niva, tal: this.tal };
    if (!this.klipp) {
      this.forbuffert.push(del);         // ringbufferten: ny ruta in, äldsta rutan ut
      if (this.forbuffert.length > FORBUFFERT) this.forbuffert.shift();
      if (this.hors) this.#borja(nu);
      // Röstmodellens korttidsminne töms ibland när det är tyst, så att det inte driver iväg.
      else if (this.rutor % (60 * 32) === 0 && this.tal < 0.2) this.rost?.nollstall();
      return;
    }

    this.#laggTill(del);
    const k = this.klipp;
    if (this.hors) k.sistLjud = k.rutor;
    if (k.rutor - k.sistLjud >= this.tystnad) this.#avsluta();
    else if (k.rutor >= LANGSTA_KLIPP) this.#dela(nu);
  }

  // Ljudnivå i decibel. 0 är det starkaste mikrofonen klarar, tystare ljud blir mer negativa.
  // Först filtreras djupt muller under cirka 100 Hz bort (trafik, vibrationer i nattduksbordet).
  #mat(ruta) {
    const a = 0.961;
    let [x1, y1, x2, y2] = this.hp;
    let summa = 0;
    for (const x of ruta) {
      y1 = a * (y1 + x - x1); x1 = x;
      y2 = a * (y2 + y1 - x2); x2 = y1;
      summa += y2 * y2;
    }
    this.hp = [x1, y1, x2, y2];
    return 10 * Math.log10(summa / ruta.length + 1e-12);
  }

  // Sortera nivåerna och ta värdet 10 % in i listan. Det är rummet när det är som tystast.
  // Pratar du eller bökar med täcket under mätningen påverkas svaret nästan inte,
  // för det finns alltid korta pauser. Ett medelvärde skulle ha blivit alldeles för högt.
  #matBakgrund() {
    const sorterad = Float32Array.from(this.nivaer).sort();
    this.bakgrund = Math.max(sorterad[Math.floor(sorterad.length * 0.1)], LAGSTA_BAKGRUND);

    // Mikrofonen i en iPhone är svag när Safaris egen förstärkning är avstängd.
    // Därför förstärker vi själva, lika mycket hela klippet så att volymen inte hoppar.
    if (!this.klipp) {
      const db = Math.min(HOGSTA_FORSTARKNING, Math.max(0, MAL_BAKGRUND - this.bakgrund));
      this.forstarkning = 10 ** (db / 20);
    }
  }

  // tanh böjer av toppar mjukt mot 1. Ett plötsligt skrik låter då dämpat i stället för sprucket.
  #forstark(ruta) {
    return ruta.map((x) => Math.tanh(x * this.forstarkning));
  }

  #nyttKlipp(start) {
    this.klipp = {
      id: crypto.randomUUID(), start, rutor: 0, sistLjud: 0, bitNr: 0,
      hink: [], staplar: [], stapel: -100, tal: [], talStart: null, talTyst: 0,
    };
  }

  #borja(nu) {
    this.#nyttKlipp(nu - (this.forbuffert.length / RUTOR_PER_SEK) * 1000);
    this.paStart(this.#beskriv(false));
    for (const del of this.forbuffert) this.#laggTill(del);
    this.klipp.sistLjud = this.klipp.rutor;
    this.forbuffert = [];
  }

  #laggTill({ ruta, niva, tal }) {
    const k = this.klipp;
    k.hink.push(ruta);
    k.rutor++;

    k.stapel = Math.max(k.stapel, niva);
    if (k.rutor % RUTOR_PER_STAPEL === 0) {
      k.staplar.push(Math.round(k.stapel));
      k.stapel = -100;
    }
    this.#kollaTal(tal);
    if (k.hink.length === RUTOR_PER_BIT) this.#skickaBit();
  }

  #kollaTal(p) {
    const k = this.klipp;
    if (k.talStart === null) {
      if (p >= TAL_PA) { k.talStart = k.rutor - 1; k.talTyst = 0; }
    } else if (p >= TAL_AV) {
      k.talTyst = 0;
    } else if (++k.talTyst >= TAL_PAUS) {
      const slut = k.rutor - k.talTyst;
      if (slut - k.talStart >= TAL_MINST) k.tal.push([k.talStart, slut]);
      k.talStart = null;
    }
  }

  #skickaBit() {
    const k = this.klipp;
    const prover = new Float32Array(k.hink.length * RUTA);
    k.hink.forEach((r, i) => prover.set(r, i * RUTA));
    k.hink = [];
    this.paBit(this.#beskriv(false), k.bitNr++, prover);
  }

  // Det som sparas om klippet, förutom själva ljudet.
  #beskriv(klar, rutor = this.klipp.rutor) {
    const k = this.klipp;
    const tal = [...k.tal];
    const pagar = k.talStart !== null ? k.rutor - k.talTyst - k.talStart : 0;
    if (pagar >= TAL_MINST) tal.push([k.talStart, k.rutor - k.talTyst]);
    return {
      id: k.id,
      start: Math.round(k.start),
      langd: rutor / RUTOR_PER_SEK,
      typ: tal.length ? 'tal' : 'ovrigt',
      tal: tal.map((t) => t.map((r) => Math.round((r / RUTOR_PER_SEK) * 100) / 100)),
      kurva: k.staplar.slice(0, Math.ceil(rutor / RUTOR_PER_STAPEL)),
      favorit: false,
      klar,
    };
  }

  // Klart: klipp bort det mesta av de 10 tysta sekunderna på slutet.
  #avsluta(rutor = Math.min(this.klipp.rutor, this.klipp.sistLjud + EFTERKLANG), avbruten = false) {
    const k = this.klipp;
    if (k.hink.length && k.bitNr * RUTOR_PER_BIT < rutor) this.#skickaBit();
    const beskrivning = this.#beskriv(true, rutor);
    if (avbruten) beskrivning.avbruten = true;
    this.paSlut(beskrivning, Math.ceil(rutor / RUTOR_PER_BIT));
    this.klipp = null;
    this.nyligen = [];
    this.talNyligen = [];
  }

  // Tio minuter i sträck: spara det vi har och fortsätt direkt i ett nytt klipp.
  #dela(nu) {
    const tystRedan = this.klipp.rutor - this.klipp.sistLjud;
    const nyligen = this.nyligen;
    this.#avsluta(this.klipp.rutor);
    this.nyligen = nyligen;
    this.#nyttKlipp(nu);
    this.klipp.sistLjud = -tystRedan;
    this.paStart(this.#beskriv(false));
  }

  // Natten stoppas eller mikrofonen försvinner mitt i ett klipp.
  avbryt(avbruten) {
    if (this.klipp) this.#avsluta(undefined, avbruten);
    this.forbuffert = [];
    this.nyligen = [];
    this.talNyligen = [];
  }
}
