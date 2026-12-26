// STEG 1 och 3: Lagret. Sparar allt krypterat på telefonen.
//
// IndexedDB är webbläsarens inbyggda databas. Den ligger på telefonen och kan bara läsas av
// den här sidan. Innan något skrivs dit krypteras det med AES-256-GCM. GCM gör två saker:
// den gömmer innehållet och den märker om någon har ändrat i det.
//
// Allt krypteras med EN slumpad huvudnyckel. Om du väljer en kod låses huvudnyckeln in med
// en andra nyckel som räknas fram ur koden (tänk: kassaskåpsnyckeln ligger i ett kodlås).

const NAMN = 'nattprat';
const VARV = 600_000;      // så många gånger koden körs genom SHA-256. Gör gissning långsam.
export const DAGAR = 14;

const text = new TextEncoder();
const tillText = new TextDecoder();

// IndexedDB svarar med händelser. Det här gör om svaret till ett löfte, så att await fungerar.
const lofte = (fraga) => new Promise((ja, nej) => {
  fraga.onsuccess = () => ja(fraga.result);
  fraga.onerror = () => nej(fraga.error);
});

export class Lager {
  #nyckel = null;     // # betyder att bara den här klassen kommer åt variabeln

  async oppna() {
    const fraga = indexedDB.open(NAMN, 1);
    fraga.onupgradeneeded = () => {
      const db = fraga.result;
      db.createObjectStore('nyckel', { keyPath: 'id' });
      db.createObjectStore('natter', { keyPath: 'id' });
      db.createObjectStore('klipp', { keyPath: 'id' });
      db.createObjectStore('bitar', { keyPath: ['klipp', 'nr'] });
    };
    this.db = await lofte(fraga);
    this.huvud = await lofte(this.#las('nyckel').get('huvud'));
  }

  #las(lada) {
    return this.db.transaction(lada).objectStore(lada);
  }

  // En transaktion: antingen skrivs allt i den, eller inget alls.
  // "strict" betyder: säg inte att det är klart förrän det verkligen ligger på lagringen.
  #skriv(lador, arbete) {
    return new Promise((ja, nej) => {
      const tr = this.db.transaction(lador, 'readwrite', { durability: 'strict' });
      tr.oncomplete = () => ja();
      tr.onabort = () => nej(tr.error);
      arbete(tr);
    });
  }

  // ---------- Nyckeln ----------

  get finns() { return Boolean(this.huvud); }
  get harKod() { return Boolean(this.huvud?.salt); }
  get upplast() { return this.#nyckel !== null; }

  async skapaNyckel(kod) {
    const ra = crypto.getRandomValues(new Uint8Array(32));     // 256 slumpade bitar
    this.#nyckel = await this.#importera(ra);
    if (kod) {
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const las = await this.#nyckelUrKod(kod, salt, VARV);
      const inlast = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, las, ra);
      this.huvud = { id: 'huvud', salt, iv, varv: VARV, inlast };
    } else {
      this.huvud = { id: 'huvud', nyckel: this.#nyckel };
    }
    ra.fill(0);
    await this.#skriv('nyckel', (tr) => tr.objectStore('nyckel').put(this.huvud));
  }

  // false betyder att nyckeln aldrig kan läsas ut igen, bara användas.
  #importera(ra) {
    return crypto.subtle.importKey('raw', ra, 'AES-GCM', false, ['encrypt', 'decrypt']);
  }

  // PBKDF2 gör en nyckel av en kod. Saltet är slump som gör att samma kod
  // ger olika nycklar på olika telefoner.
  async #nyckelUrKod(kod, salt, varv) {
    const bas = await crypto.subtle.importKey('raw', text.encode(kod), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: varv },
      bas, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
  }

  // Svarar true om koden var rätt. Fel kod ger fel nyckel, och då vägrar GCM att låsa upp.
  async lasUpp(kod) {
    if (!this.harKod) {
      this.#nyckel = this.huvud.nyckel;
      return true;
    }
    const { salt, iv, varv, inlast } = this.huvud;
    const las = await this.#nyckelUrKod(kod, salt, varv);
    try {
      const ra = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, las, inlast));
      this.#nyckel = await this.#importera(ra);
      ra.fill(0);
      return true;
    } catch {
      return false;
    }
  }

  las() { this.#nyckel = null; }

  // ---------- Kryptera och dekryptera ----------

  // iv är ett engångstal. Samma nyckel och samma iv får aldrig användas två gånger.
  // "plats" (t.ex. klippets id) är med i kontrollsumman, så att bitar inte kan byta plats.
  async #kryptera(byte, plats) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const additionalData = text.encode(plats);
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, this.#nyckel, byte);
    return { iv, data };
  }

  async #dekryptera({ iv, data }, plats) {
    const additionalData = text.encode(plats);
    return new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, this.#nyckel, data),
    );
  }

  async #slutaIn(lada, sak) {
    const last = await this.#kryptera(text.encode(JSON.stringify(sak)), `${lada}:${sak.id}`);
    return { id: sak.id, ...last };
  }

  async #hamtaAlla(lada) {
    const rader = await lofte(this.#las(lada).getAll());
    const saker = await Promise.all(rader.map(async (rad) => {
      try {
        return JSON.parse(tillText.decode(await this.#dekryptera(rad, `${lada}:${rad.id}`)));
      } catch {
        return null;     // skadad rad: hoppa över den i stället för att stoppa allt
      }
    }));
    return saker.filter(Boolean).sort((a, b) => a.start - b.start);
  }

  // ---------- Nätter och klipp ----------

  hamtaNatter() { return this.#hamtaAlla('natter'); }
  hamtaKlipp() { return this.#hamtaAlla('klipp'); }

  async sparaNatt(natt) {
    const rad = await this.#slutaIn('natter', natt);
    await this.#skriv('natter', (tr) => tr.objectStore('natter').put(rad));
  }

  async sparaKlipp(klipp) {
    const rad = await this.#slutaIn('klipp', klipp);
    await this.#skriv('klipp', (tr) => tr.objectStore('klipp').put(rad));
  }

  // En bit ljud och uppgifterna om klippet skrivs i samma transaktion.
  // Kraschar appen finns därför allt fram till den senaste sekunden kvar.
  async sparaBit(klipp, nr, byte) {
    const [rad, last] = await Promise.all([
      this.#slutaIn('klipp', klipp),
      this.#kryptera(byte, `bit:${klipp.id}:${nr}`),
    ]);
    await this.#skriv(['klipp', 'bitar'], (tr) => {
      tr.objectStore('klipp').put(rad);
      tr.objectStore('bitar').put({ klipp: klipp.id, nr, ...last });
    });
  }

  // Klippet är klart: spara slutlig längd och ta bort de tysta bitarna på slutet.
  async avslutaKlipp(klipp, antalBitar) {
    const rad = await this.#slutaIn('klipp', klipp);
    await this.#skriv(['klipp', 'bitar'], (tr) => {
      tr.objectStore('klipp').put(rad);
      tr.objectStore('bitar').delete(IDBKeyRange.bound([klipp.id, antalBitar], [klipp.id, Infinity]));
    });
  }

  async hamtaLjud(id) {
    const rader = await lofte(this.#las('bitar').getAll(IDBKeyRange.bound([id, 0], [id, Infinity])));
    return Promise.all(rader.map((r) => this.#dekryptera(r, `bit:${id}:${r.nr}`)));
  }

  raderaKlipp(idn) {
    return this.#skriv(['klipp', 'bitar'], (tr) => {
      for (const id of idn) {
        tr.objectStore('klipp').delete(id);
        tr.objectStore('bitar').delete(IDBKeyRange.bound([id, 0], [id, Infinity]));
      }
    });
  }

  // Ta bort klipp som är äldre än 14 dagar, utom favoriter. En natt försvinner
  // när den är för gammal och inte har något klipp kvar.
  async rensaGamla(nu = Date.now()) {
    const grans = nu - DAGAR * 24 * 60 * 60 * 1000;
    const klipp = await this.hamtaKlipp();
    const gamla = klipp.filter((k) => k.start < grans && !k.favorit).map((k) => k.id);
    if (gamla.length) await this.raderaKlipp(gamla);

    const anvanda = new Set(klipp.filter((k) => !gamla.includes(k.id)).map((k) => k.natt));
    const natter = (await this.hamtaNatter()).filter((n) => n.start < grans && !anvanda.has(n.id));
    if (natter.length) {
      await this.#skriv('natter', (tr) => natter.forEach((n) => tr.objectStore('natter').delete(n.id)));
    }
    return gamla.length;
  }

  // Tömmer allt, även nyckeln.
  async raderaAllt() {
    const lador = ['nyckel', 'natter', 'klipp', 'bitar'];
    await this.#skriv(lador, (tr) => lador.forEach((l) => tr.objectStore(l).clear()));
    this.huvud = undefined;
    this.#nyckel = null;
  }
}
