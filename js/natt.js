// STEG 2: Nattpasset. Kopplar ihop mikrofonen, nattvakten och lagret, och håller skärmen vaken.

import { Mikrofon } from './mikrofon.js';
import { Nattvakt } from './nattvakt.js';
import { packa } from './ljudkod.js';

const LAS = 'nattprat-natt';     // en "nyckelring" som bara en flik i taget kan hålla i
const MINUT = 60_000;

// Lyssnar appen redan i en annan flik?
export async function annanFlikLyssnar() {
  try {
    return (await navigator.locks.query()).held.some((l) => l.name === LAS);
  } catch {
    return false;
  }
}

// Provar om skärmen går att hålla vaken, utan att behålla låset. Svarar ja, nej eller okant.
// iPhone säger alltid nej om du inte nyss har tryckt på sidan. Då vet vi först vid start.
export async function kanHallaVaken() {
  if (!navigator.wakeLock) return 'nej';
  const nyssTryckt = navigator.userActivation?.isActive;
  try {
    const las = await navigator.wakeLock.request('screen');
    await las.release();
    return 'ja';
  } catch {
    return nyssTryckt ? 'nej' : 'okant';
  }
}

export class Nattpass {
  constructor({ lager, rost, kanslighet, kalibreraSek, paAndring }) {
    this.lager = lager;
    this.paAndring = paAndring;
    this.ko = Promise.resolve();
    this.avbrott = null;
    this.vaken = false;
    this.antalKlipp = 0;

    this.vakt = new Nattvakt({
      kanslighet,
      kalibreraSek,
      rost,
      paStart: (klipp) => this.#kladd(klipp),
      paBit: (klipp, nr, prover) => {
        // Packa direkt, men skriv i tur och ordning.
        const byte = packa(prover);
        this.#iKo(() => this.lager.sparaBit(this.#kladd(klipp), nr, byte));
      },
      paSlut: (klipp, bitar) => {
        this.antalKlipp++;
        this.#iKo(() => this.lager.avslutaKlipp(this.#kladd(klipp), bitar));
      },
    });

    this.mikrofon = new Mikrofon({
      paRuta: (ruta, nu) => this.#taEmot(ruta, nu),
      paBruten: (nar) => this.#brots(nar),
      paTillbaka: (nu) => this.#tillbaka(nu),
    });
  }

  #kladd(klipp) {
    return { ...klipp, natt: this.natt.id };
  }

  async starta(gammalNatt) {
    this.natt = gammalNatt ?? {
      id: crypto.randomUUID(), start: Date.now(), slut: null, hjartslag: Date.now(),
      avbrott: [], landskap: [], lagringsfel: null,
    };
    // Båda måste begäras direkt efter din tryckning, annars säger iPhone nej.
    this.igang = true;
    this.hallVaken();
    try {
      await this.mikrofon.starta();
    } catch (fel) {
      this.igang = false;
      this.vakenLas?.release().catch(() => {});
      throw fel;
    }

    if (gammalNatt) {
      this.natt.slut = null;
      const sista = this.natt.avbrott.at(-1);
      if (sista && sista.till === null) sista.till = Date.now();
    }
    this.#hallLas();
    this.vidSynlighet = () => this.#synlighet();
    document.addEventListener('visibilitychange', this.vidSynlighet);
    this.#sparaNatt();
    navigator.storage?.persist?.().catch(() => {});
  }

  #hallLas() {
    navigator.locks?.request(LAS, { ifAvailable: true }, () =>
      new Promise((slapp) => { this.slappLas = slapp; })).catch(() => {});
  }

  // Screen Wake Lock: ber telefonen att inte släcka skärmen, oavsett dess egen inställning.
  // Telefonen kan släppa låset (t.ex. i energisparläge). Då försöker vi igen.
  async hallVaken() {
    if (!this.igang || this.vaken || this.fragar || document.visibilityState !== 'visible') return;
    clearTimeout(this.vakenTimer);
    this.fragar = true;
    try {
      const las = await navigator.wakeLock.request('screen');
      this.vakenLas = las;
      this.vaken = true;
      las.addEventListener('release', () => {
        if (this.vakenLas !== las) return;
        this.vaken = false;
        this.paAndring();
        if (this.igang) this.vakenTimer = setTimeout(() => this.hallVaken(), 3_000);
      });
      if (!this.igang) las.release();     // natten hann stoppas medan vi väntade på svar
    } catch {
      this.vaken = false;
      if (this.igang) this.vakenTimer = setTimeout(() => this.hallVaken(), 30_000);
    }
    this.fragar = false;
    this.paAndring();
  }

  #synlighet() {
    if (document.visibilityState === 'visible') {
      this.hallVaken();
      this.mikrofon.forsokNu();
    } else {
      this.doldes = Date.now();
    }
  }

  #taEmot(ruta, nu) {
    this.vakt.taEmot(ruta, nu);

    // Nattens landskap: den starkaste ljudnivån varje minut. Bara siffror, inget ljud.
    const minut = Math.floor((nu - this.natt.start) / MINUT);
    const l = this.natt.landskap;
    while (l.length <= minut) l.push(null);
    const niva = Math.round(this.vakt.niva);
    if (l[minut] === null || niva > l[minut]) l[minut] = niva;

    // Hjärtslag: "jag lever fortfarande". Efter en krasch visar det när natten bröts.
    if (nu - this.natt.hjartslag > 30_000) {
      this.natt.hjartslag = nu;
      this.#sparaNatt();
    }
  }

  #brots(nar) {
    this.vakt.avbryt(true);
    const dold = document.visibilityState !== 'visible' || (this.doldes && this.doldes > nar - 10_000);
    this.avbrott = { fran: nar, till: null, orsak: dold ? 'dold' : 'mikrofon' };
    this.natt.avbrott.push(this.avbrott);
    this.#sparaNatt();
    this.paAndring();
  }

  #tillbaka(nu) {
    if (this.avbrott) this.avbrott.till = nu;
    this.avbrott = null;
    this.#sparaNatt();
    this.paAndring();
  }

  // Kön ser till att skrivningarna görs en i taget och i rätt ordning.
  #iKo(arbete) {
    this.ko = this.ko.then(arbete).catch((fel) => {
      if (!this.natt.lagringsfel) {
        this.natt.lagringsfel = { tid: Date.now(), fullt: fel?.name === 'QuotaExceededError' };
        this.paAndring();
      }
    });
    return this.ko;
  }

  #sparaNatt() {
    const kopia = structuredClone(this.natt);
    return this.#iKo(() => this.lager.sparaNatt(kopia));
  }

  async stoppa() {
    this.igang = false;
    this.mikrofon.stang();
    document.removeEventListener('visibilitychange', this.vidSynlighet);
    this.vakenLas?.release().catch(() => {});
    this.vakt.avbryt(false);
    const nu = Date.now();
    if (this.avbrott) this.avbrott.till = nu;
    this.natt.slut = nu;
    this.natt.hjartslag = nu;
    await this.#sparaNatt();
    this.slappLas?.();
  }
}

// Körs när appen öppnas. Hittar nätter och klipp som aldrig avslutades (krasch, urladdat
// batteri) och stänger dem snyggt. Svarar med natten om den bröts nyss, så att den kan fortsätta.
export async function raddaEfterKrasch(lager, nu = Date.now()) {
  for (const k of await lager.hamtaKlipp()) {
    if (!k.klar) await lager.sparaKlipp({ ...k, klar: true, avbruten: true });
  }
  let nyss = null;
  for (const n of await lager.hamtaNatter()) {
    if (n.slut !== null) continue;
    if (n.avbrott.at(-1)?.till !== null || !n.avbrott.length) {
      n.avbrott.push({ fran: n.hjartslag, till: null, orsak: 'stangdes' });
    }
    n.slut = n.hjartslag;
    await lager.sparaNatt(n);
    if (nu - n.hjartslag < 3 * 60 * MINUT) nyss = n;
  }
  return nyss;
}
