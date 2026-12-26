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
export const MARGINAL = { 1: 20, 2: 15, 3: 11, 4: 8, 5: 5 };

const FORBUFFERT = Math.ceil(3 * RUTOR_PER_SEK);        // de senaste 3 sekunderna
const EFTERKLANG = Math.ceil(2 * RUTOR_PER_SEK);        // spara 2 sekunder efter sista ljudet
const LANGSTA_KLIPP = Math.ceil(600 * RUTOR_PER_SEK);   // dela långa ljud var tionde minut
const BAKGRUNDSMINNE = Math.ceil(300 * RUTOR_PER_SEK);  // bakgrunden räknas på 5 minuter
const RUTOR_PER_STAPEL = 16;                            // ljudkurvan får en stapel per halv sekund

const TAL_PA = 0.6;      // modellen måste vara så här säker för att tal ska börja
const TAL_AV = 0.45;     // under det här räknas talet som slut
const TAL_PAUS = 4;      // men bara om det håller i sig fyra rutor
const TAL_MINST = 12;    // och talet måste vara minst 12 rutor (0,38 s) långt

export class Nattvakt {
  constructor({ kanslighet, kalibreraSek = 60, tystnadSek = 10, rost, paStart, paBit, paSlut }) {
    this.marginal = MARGINAL[kanslighet];
    this.kvarAttKalibrera = Math.round(kalibreraSek * RUTOR_PER_SEK);
    this.tystnad = Math.round(tystnadSek * RUTOR_PER_SEK);
    this.rost = rost;            // Rostdetektor, eller null om modellen inte gick att ladda
    this.paStart = paStart;
    this.paBit = paBit;
    this.paSlut = paSlut;

    this.nivaer = [];            // ljudnivåer från de senaste fem minuterna
    this.forbuffert = [];        // de senaste tre sekunderna, bara i arbetsminnet
    this.nyligen = [];           // var de senaste åtta rutorna över tröskeln?
    this.klipp = null;
    this.bakgrund = null;
    this.troskel = null;
    this.niva = -100;
    this.hp = [0, 0, 0, 0];      // minne för filtret i #mat
    this.rutorSedanMatning = 0;
  }

  get lage() {
    if (this.kvarAttKalibrera > 0) return 'kalibrerar';
    return this.klipp ? 'spelar in' : 'lyssnar';
  }

  taEmot(ruta, nu) {
    this.niva = this.#mat(ruta);
    this.nivaer.push(this.niva);
    if (this.nivaer.length > BAKGRUNDSMINNE) this.nivaer.shift();

    if (this.kvarAttKalibrera > 0) {
      this.#minns(ruta);
      if (--this.kvarAttKalibrera === 0) this.#raknaTroskel();
      return;
    }
    // Bakgrunden kan ändras under natten (regn, fläkt), så räkna om var 30:e sekund.
    if (++this.rutorSedanMatning > 30 * RUTOR_PER_SEK) this.#raknaTroskel();

    // Minst 3 av de 8 senaste rutorna måste vara över tröskeln. Då räknas inte ett enda knäpp.
    this.nyligen.push(this.niva > this.troskel);
    if (this.nyligen.length > 8) this.nyligen.shift();
    const hors = this.nyligen.filter(Boolean).length >= 3;

    if (!this.klipp) {
      this.#minns(ruta);
      if (hors) this.#borja(nu);
      return;
    }

    this.#laggTill(ruta, this.niva);
    const k = this.klipp;
    if (hors) k.sistLjud = k.rutor;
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
    return 10 * Math.log10(summa / ruta.length + 1e-10);
  }

  // Sortera nivåerna och ta värdet 30 % in i listan. Då påverkas svaret inte av att
  // du bökar till täcket under den första minuten, som ett medelvärde skulle göra.
  #raknaTroskel() {
    this.rutorSedanMatning = 0;
    const sorterad = Float32Array.from(this.nivaer).sort();
    this.bakgrund = Math.max(sorterad[Math.floor(sorterad.length * 0.3)], -78);
    this.troskel = this.bakgrund + this.marginal;
  }

  // Ringbufferten: ny ruta in, äldsta rutan ut. Det som faller ut är borta för alltid.
  #minns(ruta) {
    this.forbuffert.push(ruta);
    if (this.forbuffert.length > FORBUFFERT) this.forbuffert.shift();
  }

  #nyttKlipp(start) {
    this.klipp = {
      id: crypto.randomUUID(), start, rutor: 0, sistLjud: 0, bitNr: 0,
      hink: [], staplar: [], stapel: -100, tal: [], talStart: null, talTyst: 0,
    };
  }

  #borja(nu) {
    this.#nyttKlipp(nu - (this.forbuffert.length / RUTOR_PER_SEK) * 1000);
    this.rost?.nollstall();
    this.paStart(this.#beskriv(false));
    for (const ruta of this.forbuffert) this.#laggTill(ruta, null);
    this.klipp.sistLjud = this.klipp.rutor;
    this.forbuffert = [];
  }

  #laggTill(ruta, niva) {
    const k = this.klipp;
    k.hink.push(ruta);
    k.rutor++;

    k.stapel = Math.max(k.stapel, niva ?? rutniva(ruta));
    if (k.rutor % RUTOR_PER_STAPEL === 0) {
      k.staplar.push(Math.round(k.stapel));
      k.stapel = -100;
    }
    if (this.rost) this.#kollaTal(this.rost.sannolikhet(ruta));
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
  }
}

const rutniva = (ruta) => {
  let summa = 0;
  for (const x of ruta) summa += x * x;
  return 10 * Math.log10(summa / ruta.length + 1e-10);
};
