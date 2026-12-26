// STEG 3: Morgonvyn. Visar nattens landskap och klippen, och spelar upp dem.

import { $, el, ikon, klocka, langd, fraga } from './dom.js';
import { packaUpp, gorWav } from './ljudkod.js';
import { DAGAR } from './lager.js';

const DYGN = 24 * 60 * 60 * 1000;
const TIMME = 60 * 60 * 1000;

const ORSAK = {
  dold: 'Sidan doldes. Det händer vid samtal, låst skärm eller när en annan app öppnas.',
  mikrofon: 'Mikrofonen tystnade eller togs av en annan app.',
  stangdes: 'Appen eller webbläsaren stängdes.',
};

// En natt som börjar på kvällen heter efter dagen den slutar.
function nattnamn(natt) {
  const d = new Date(natt.start);
  if (d.getHours() >= 12) d.setDate(d.getDate() + 1);
  return `Natten mot ${d.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' })}`;
}

export class Morgonvy {
  constructor(lager) {
    this.lager = lager;
    this.filter = 'alla';
    this.valdNatt = null;
    this.ljud = new Audio();
    this.ljud.addEventListener('timeupdate', () => this.#visaTid());
    this.ljud.addEventListener('ended', () => this.#uppspelningSlut());
    this.ljud.addEventListener('pause', () => this.#visaSpelknapp());
    this.ljud.addEventListener('play', () => this.#visaSpelknapp());

    $('aldre').onclick = () => this.#bytNatt(-1);
    $('nyare').onclick = () => this.#bytNatt(1);
    $('radera-visade').onclick = () => this.#raderaVisade();
    new ResizeObserver(() => this.#ritaLandskap()).observe($('landskap'));
  }

  async uppdatera(nattId) {
    this.stoppaLjud();
    [this.natter, this.klipp] = await Promise.all([this.lager.hamtaNatter(), this.lager.hamtaKlipp()]);
    if (nattId) { this.valdNatt = nattId; this.filter = 'alla'; }
    if (!this.natter.some((n) => n.id === this.valdNatt)) this.valdNatt = this.natter.at(-1)?.id ?? null;
    this.#rita();
  }

  get natt() { return this.natter?.find((n) => n.id === this.valdNatt); }

  #synliga() {
    if (this.filter === 'favoriter') return this.klipp.filter((k) => k.favorit);
    const nattens = this.klipp.filter((k) => k.natt === this.valdNatt);
    return this.filter === 'alla' ? nattens : nattens.filter((k) => k.typ === this.filter);
  }

  #bytNatt(steg) {
    const i = this.natter.findIndex((n) => n.id === this.valdNatt) + steg;
    if (!this.natter[i]) return;
    this.valdNatt = this.natter[i].id;
    if (this.filter === 'favoriter') this.filter = 'alla';
    this.stoppaLjud();
    this.#rita();
  }

  // ---------- Rita ----------

  #rita() {
    const natt = this.natt;
    const favoriter = this.filter === 'favoriter';
    const i = this.natter.indexOf(natt);
    $('aldre').disabled = i <= 0;
    $('nyare').disabled = i < 0 || i === this.natter.length - 1;
    $('natt-namn').textContent = natt ? nattnamn(natt) : 'Ingen natt ännu';

    const nattens = this.klipp.filter((k) => k.natt === this.valdNatt);
    const tal = nattens.filter((k) => k.typ === 'tal').length;
    $('natt-summa').textContent = natt
      ? `${klocka(natt.start)} till ${klocka(natt.slut ?? natt.hjartslag)}. ${nattens.length} klipp, varav ${tal} med tal.`
      : 'Tryck på Starta natten under Kväll. Klippen dyker upp här när du stoppar.';

    $('landskap').hidden = !natt || favoriter;
    this.#ritaLandskap();
    this.#ritaHandelser(favoriter ? null : natt);
    this.#ritaFilter(nattens, tal);
    this.#ritaLista();
  }

  #ritaHandelser(natt) {
    const rader = [];
    for (const a of natt?.avbrott ?? []) {
      const nar = a.till ? `Lyssnade inte ${klocka(a.fran)} till ${klocka(a.till)}.` : `Slutade lyssna ${klocka(a.fran)}.`;
      rader.push(`${nar} ${ORSAK[a.orsak]}`);
    }
    if (natt?.lagringsfel) {
      rader.push(`Klipp gick inte att spara från ${klocka(natt.lagringsfel.tid)}. ${natt.lagringsfel.fullt
        ? 'Lagringen var full. Radera klipp eller frigör plats.' : 'Webbläsaren nekade skrivning.'}`);
    }
    $('handelser').replaceChildren(...rader.map((r) => el('li', {}, r)));
  }

  #ritaFilter(nattens, tal) {
    const val = [
      ['alla', 'Alla', nattens.length], ['tal', 'Tal', tal],
      ['ovrigt', 'Övrigt', nattens.length - tal], ['favoriter', 'Favoriter', this.klipp.filter((k) => k.favorit).length],
    ];
    $('filter').hidden = !this.klipp.length;
    $('filter').replaceChildren(...val.map(([id, namn, antal]) => el('button', {
      'aria-pressed': String(this.filter === id),
      onclick: () => { this.filter = id; this.stoppaLjud(); this.#rita(); },
    }, `${namn} ${antal}`)));
  }

  // Natten som ett landskap: höjden är den starkaste ljudnivån varje minut.
  #ritaLandskap() {
    const natt = this.natt;
    const plats = $('landskap');
    const bredd = plats.clientWidth;
    if (!natt || plats.hidden || !bredd) return;

    const hojd = 138;
    const slut = Math.max(natt.slut ?? natt.hjartslag, natt.start + 60_000);
    const x = (tid) => ((tid - natt.start) / (slut - natt.start)) * bredd;
    const varden = natt.landskap.filter((v) => v !== null);
    const lagst = Math.min(-60, ...varden) - 2;
    const hogst = Math.max(lagst + 35, ...varden) + 4;
    const y = (db) => hojd - 6 - ((db - lagst) / (hogst - lagst)) * (hojd - 14);

    const delar = [];
    let bana = `M0 ${hojd}`;
    natt.landskap.forEach((db, m) => {
      const a = x(natt.start + m * 60_000), b = Math.min(bredd, x(natt.start + (m + 1) * 60_000));
      const h = db === null ? hojd : y(db);
      bana += `L${a.toFixed(1)} ${h.toFixed(1)}L${b.toFixed(1)} ${h.toFixed(1)}`;
    });
    delar.push(el('path', { d: `${bana}L${bredd} ${hojd}Z`, fill: '#2b2132' }));

    // Avbrotten: en gul list längs marken där appen inte lyssnade.
    for (const a of natt.avbrott) {
      const fran = x(a.fran), till = Math.min(bredd, x(a.till ?? slut));
      delar.push(el('rect', { x: fran, y: hojd - 5, width: Math.max(3, till - fran), height: 5, fill: '#dcb465' }));
    }
    // Klippen: övrigt ljud först, tal ovanpå.
    const nattens = this.klipp.filter((k) => k.natt === natt.id);
    for (const typ of ['ovrigt', 'tal']) {
      for (const k of nattens.filter((n) => n.typ === typ)) {
        const topp = y(Math.min(hogst, Math.max(lagst + 6, ...k.kurva)));
        const w = Math.max(3, (k.langd * 1000 / (slut - natt.start)) * bredd);
        delar.push(el('rect', {
          x: Math.min(x(k.start), bredd - w), y: topp, width: w, height: hojd - topp, rx: 1.5,
          fill: typ === 'tal' ? '#ee9f86' : '#7f90b3',
        }));
      }
    }
    delar.push(el('line', { x1: 0, y1: hojd, x2: bredd, y2: hojd, stroke: '#33273b' }));

    // Klockslag under. Korta nätter får bara start och slut.
    const timmar = (slut - natt.start) / TIMME;
    const skriv = (px, text, ankare) => delar.push(el('text', { x: px, y: hojd + 22, 'text-anchor': ankare }, text));
    if (timmar < 2) {
      skriv(20, klocka(natt.start), 'start');
      skriv(bredd - 20, klocka(slut), 'end');
    } else {
      const steg = Math.max(1, Math.ceil(timmar / (bredd / 52)));
      const t = new Date(natt.start);
      t.setMinutes(0, 0, 0);
      for (t.setHours(t.getHours() + 1); t.getTime() < slut; t.setHours(t.getHours() + steg)) {
        const px = x(t.getTime());
        if (px > 24 && px < bredd - 24) skriv(px, klocka(t), 'middle');
      }
    }
    plats.replaceChildren(el('svg', { viewBox: `0 0 ${bredd} 168` }, ...delar));
  }

  #ritaLista() {
    const synliga = this.#synliga();
    const lista = $('klipplista');
    if (synliga.length) {
      lista.replaceChildren(...synliga.map((k) => this.#rad(k)));
    } else {
      const text = this.filter === 'favoriter' ? 'Inga favoriter ännu. Tryck på stjärnan vid ett klipp för att behålla det.'
        : this.klipp.some((k) => k.natt === this.valdNatt) ? 'Inga klipp av den här typen.'
          : 'Inget ljud gick över tröskeln. Hör du dig själv prata utan att det fastnar, höj känsligheten under Kväll.';
      lista.replaceChildren(...(this.natt ? [el('li', { class: 'tom' }, text)] : []));
    }
    const bort = synliga.filter((k) => !k.favorit);
    $('radera-visade').hidden = this.filter === 'favoriter' || bort.length < 2;
    $('radera-visade').textContent = `Radera ${bort.length} klipp`;
  }

  #rad(k) {
    const dagarKvar = Math.ceil((k.start + DAGAR * DYGN - Date.now()) / DYGN);
    const datum = this.filter === 'favoriter'
      ? new Date(k.start).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short' }) : null;
    const meta = [langd(k.langd)];
    if (datum) meta.unshift(datum);
    if (k.avbruten) meta.push('bröts');
    if (!k.favorit && dagarKvar <= 3) meta.push(dagarKvar <= 1 ? 'raderas inom ett dygn' : `raderas om ${dagarKvar} dagar`);

    const typ = k.typ === 'tal' ? 'Tal' : 'Övrigt ljud';
    const rad = el('li', { class: k.typ, 'data-id': k.id },
      el('button', { class: 'spela', 'aria-label': `Spela ${typ.toLowerCase()} ${klocka(k.start)}`, onclick: () => this.#spela(k) }, ikon('spela')),
      el('div', {},
        el('div', { class: 'klipp-topp' }, el('time', {}, klocka(k.start)), el('span', { class: 'typ' }, typ)),
        this.#vag(k),
        el('div', { class: 'klipp-meta' }, meta.join(', '))),
      el('div', { class: 'klipp-knappar' },
        el('button', { class: 'ikon fav', 'aria-pressed': String(k.favorit), 'aria-label': 'Favorit', onclick: () => this.#favorit(k) }, ikon('stjarna')),
        el('button', { class: 'ikon', 'aria-label': `Radera klippet ${klocka(k.start)}`, onclick: () => this.#fragaRadera(k, rad) }, ikon('papperskorg', 'streck'))));
    return rad;
  }

  // Ljudkurvan: högst 56 staplar. Staplar där någon pratar får talfärgen.
  #vag(k) {
    const n = Math.min(56, Math.max(8, k.kurva.length));
    const lag = Math.min(...k.kurva, -50), hog = Math.max(...k.kurva, lag + 12);
    const rutor = Array.from({ length: n }, (_, i) => {
      const a = Math.floor((i * k.kurva.length) / n), b = Math.max(a + 1, Math.floor(((i + 1) * k.kurva.length) / n));
      const db = Math.max(...k.kurva.slice(a, b), lag);
      const h = 3 + ((db - lag) / (hog - lag)) * 29;
      const fran = (i / n) * k.langd, till = ((i + 1) / n) * k.langd;
      const tal = k.tal.some(([s, e]) => s < till && e > fran);
      return el('rect', { class: tal ? 't' : null, x: i * 5 + 1, y: 17 - h / 2, width: 3, height: h, rx: 1.5 });
    });
    return el('div', { class: 'vag' },
      el('svg', { viewBox: `0 0 ${n * 5} 34`, preserveAspectRatio: 'none', 'aria-hidden': 'true' }, ...rutor),
      el('input', { type: 'range', min: 0, max: k.langd, step: 0.1, value: 0, 'aria-label': 'Plats i klippet', oninput: (h) => this.#spola(k, Number(h.target.value)) }));
  }

  // ---------- Spela upp ----------

  #radFor(id) { return document.querySelector(`#klipplista [data-id="${id}"]`); }

  async #spela(k, fran = 0) {
    if (this.spelas?.id === k.id && this.url) {
      if (this.ljud.paused) this.ljud.play(); else this.ljud.pause();
      return;
    }
    this.stoppaLjud();
    this.spelas = k;
    // iPhone släpper bara fram ljud efter en tryckning. load() körs därför direkt i tryckningen.
    // Då är spelaren upplåst och får starta strax efteråt, när klippet har dekrypterats.
    this.ljud.load();
    try {
      const bitar = (await this.lager.hamtaLjud(k.id)).map(packaUpp);
      if (this.spelas !== k) return;     // du hann trycka på ett annat klipp
      this.url = URL.createObjectURL(gorWav(bitar, k.langd));
      this.ljud.src = this.url;
      if (fran) {
        // Hoppa först när spelaren vet hur långt klippet är.
        this.ljud.addEventListener('loadedmetadata', () => {
          if (this.spelas === k) this.ljud.currentTime = fran;
        }, { once: true });
      }
      await this.ljud.play();
    } catch (fel) {
      if (this.spelas !== k || fel.name === 'AbortError') return;
      this.stoppaLjud();
      fraga({ rubrik: 'Klippet gick inte att spela', punkter: ['Filen är skadad eller tom.'], ja: 'Stäng' });
    }
  }

  #spola(k, till) {
    if (this.spelas?.id === k.id && this.url) this.ljud.currentTime = till;
    else this.#spela(k, till);
  }

  #visaTid() {
    if (!this.url) return;
    const rad = this.#radFor(this.spelas.id);
    if (!rad) return;
    const t = this.ljud.currentTime;
    rad.querySelector('input').value = t;
    const staplar = rad.querySelectorAll('rect');
    staplar.forEach((s, i) => s.classList.toggle('s', (i + 0.5) / staplar.length <= t / this.spelas.langd));
    rad.querySelector('.klipp-meta').textContent = `${langd(t)} av ${langd(this.spelas.langd)}`;
  }

  #visaSpelknapp() {
    if (!this.url) return;
    this.#radFor(this.spelas.id)?.querySelector('.spela use').setAttribute('href', this.ljud.paused ? '#i-spela' : '#i-paus');
  }

  #uppspelningSlut() {
    if (this.url) this.stoppaLjud();
  }

  stoppaLjud() {
    const k = this.spelas;
    const spelade = this.url;
    this.spelas = null;
    this.url = null;
    this.ljud.pause();
    if (spelade) {
      this.ljud.removeAttribute('src');
      URL.revokeObjectURL(spelade);     // släng det dekrypterade ljudet ur minnet
      const rad = this.#radFor(k.id);
      if (rad) rad.replaceWith(this.#rad(k));
    }
  }

  // ---------- Ändra ----------

  async #favorit(k) {
    k.favorit = !k.favorit;
    await this.lager.sparaKlipp(k);
    if (this.filter === 'favoriter') this.stoppaLjud();
    const knapp = this.#radFor(k.id)?.querySelector('.fav');
    knapp?.setAttribute('aria-pressed', String(k.favorit));
    const nattens = this.klipp.filter((n) => n.natt === this.valdNatt);
    this.#ritaFilter(nattens, nattens.filter((n) => n.typ === 'tal').length);
    if (this.filter === 'favoriter') this.#ritaLista();
  }

  #fragaRadera(k, rad) {
    if (rad.querySelector('.bekrafta')) return;
    const ja = el('button', { class: 'ja', onclick: () => this.#radera([k.id]) }, 'Radera');
    rad.append(el('div', { class: 'bekrafta' }, ja,
      el('button', { onclick: (h) => h.target.parentElement.remove() }, 'Behåll')));
    ja.focus();
  }

  async #raderaVisade() {
    const bort = this.#synliga().filter((k) => !k.favorit);
    const ja = await fraga({
      rubrik: `Radera ${bort.length} klipp?`, punkter: ['Favoriter behålls. Klippen går inte att få tillbaka.'],
      ja: 'Radera', nej: 'Behåll',
    });
    if (ja) this.#radera(bort.map((k) => k.id));
  }

  async #radera(idn) {
    this.stoppaLjud();
    await this.lager.raderaKlipp(idn);
    this.klipp = this.klipp.filter((k) => !idn.includes(k.id));
    this.#rita();
  }
}
