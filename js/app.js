// Startfilen. Kopplar knapparna på sidan till resten av koden.

import { $, el, fraga, klocka } from './dom.js';
import { Lager, DAGAR } from './lager.js';
import { Nattpass, raddaEfterKrasch, annanFlikLyssnar, kanHallaVaken } from './natt.js';
import { Morgonvy } from './morgon.js';

const KANSLIGHET = {
  1: 'Lägst. Bara höga ljud nära telefonen.',
  2: 'Låg. Tydligt prat, färre störningar.',
  3: 'Mellan. Vanligt prat i sängen.',
  4: 'Hög. Även mummel, fler övriga ljud.',
  5: 'Högst. Även viskningar, många övriga ljud.',
};
const GB = 1024 ** 3;
const LITE_PLATS = 0.5 * GB;
// Finns bara på Apples enheter. false betyder: öppnad i Safari och inte från hemskärmen.
const I_SAFARI = navigator.standalone === false;
const TESTLAGE = location.hash === '#test';   // mäter bakgrunden i 5 sekunder i stället för 60

const lager = new Lager();
let morgon, rost, pass = null, nyssBruten = null, kontroller = [];

// localStorage är webbläsarens minne för småsaker. Här ligger bara känsligheten.
const installning = {
  get kanslighet() {
    try { return Number(localStorage.getItem('kanslighet')) || 3; } catch { return 3; }
  },
  set kanslighet(v) {
    try { localStorage.setItem('kanslighet', v); } catch { /* då gäller standardvärdet nästa gång */ }
  },
};

// ---------- Byta vy ----------

function visa(vy) {
  for (const v of ['forst', 'kod', 'kvall', 'natt', 'morgon']) $(`vy-${v}`).hidden = v !== vy;
  $('flikar').hidden = !['kvall', 'morgon'].includes(vy);
  document.querySelectorAll('#flikar button').forEach((k) => {
    if (k.dataset.vy === vy) k.setAttribute('aria-current', 'page'); else k.removeAttribute('aria-current');
  });
  scrollTo(0, 0);
}

async function visaKvall() {
  visa('kvall');
  morgon.stoppaLjud();
  $('fortsatt').hidden = !nyssBruten;
  if (nyssBruten) $('fortsatt-text').textContent = `Natten bröts ${klocka(nyssBruten.hjartslag)}. Vill du fortsätta på samma natt?`;
  $('kod-text').textContent = lager.harKod
    ? 'Klippen är låsta med din kod. Du byter kod genom att radera allt och börja om.'
    : 'Klippen är krypterade men saknar kod. Den som kan låsa upp telefonen kan lyssna.';
  await visaKontroller();
}

async function visaMorgon(nattId) {
  visa('morgon');
  await morgon.uppdatera(nattId);
}

// ---------- Kontroller före start ----------

async function kontrollera() {
  const rader = [];
  const lagg = (namn, lage, text) => rader.push({ namn, lage, text });

  lagg('Skärm', ...{
    ja: ['ok', 'Hålls vaken av appen, oavsett telefonens inställning.'],
    nej: ['varna', 'Webbläsaren vägrar hålla skärmen vaken. Stäng av energisparläge, eller sätt telefonens skärmsläckare på Aldrig.'],
    okant: ['okant', 'Prövas när du trycker på Starta natten.'],
  }[await kanHallaVaken()]);

  if (I_SAFARI) {
    lagg('Hemskärm', 'varna', 'Appen är öppen i Safari. Lägg till den på hemskärmen och öppna den därifrån. Annars kan Safari radera klippen efter sju dagar.');
  }

  // Batteriet går bara att läsa i Chrome, Edge och Samsung Internet.
  const batteri = await navigator.getBattery?.().catch(() => null);
  if (batteri) {
    const procent = Math.round(batteri.level * 100);
    lagg('Laddare', ...(batteri.charging ? ['ok', 'Inkopplad.'] : ['varna', 'Inte inkopplad. Skärmen är på hela natten, så sätt i den.']));
    lagg('Batteri', procent < 30 ? 'varna' : 'ok', procent < 30 ? `${procent} %. Lågt.` : `${procent} %.`);
    batteri.onchargingchange = batteri.onlevelchange = () => { if (!$('vy-kvall').hidden) visaKontroller(); };
  } else {
    lagg('Laddare', 'okant', 'Den här webbläsaren kan inte se laddaren. Kontrollera själv att den är inkopplad.');
  }

  const plats = await navigator.storage?.estimate?.().catch(() => null);
  if (plats?.quota) {
    const kvar = plats.quota - plats.usage;
    lagg('Lagring', kvar < LITE_PLATS ? 'varna' : 'ok', kvar < LITE_PLATS
      ? `Bara ${Math.round(kvar / 1024 ** 2)} MB kvar. Radera klipp eller frigör plats.`
      : `Appen får använda ${Math.floor(kvar / GB) || '0,5'} GB till. Den verkliga platsen kan vara mindre.`);
  } else {
    lagg('Lagring', 'okant', 'Går inte att läsa av. Kontrollera själv att telefonen har minst 1 GB ledigt.');
  }

  if (!rost) lagg('Röst', 'varna', 'Röstmodellen laddades inte. Alla klipp märks Övrigt ljud.');
  if (TESTLAGE) lagg('Testläge', 'okant', 'Bakgrunden mäts i 5 sekunder i stället för en minut.');
  return rader;
}

async function visaKontroller() {
  kontroller = await kontrollera();
  $('kontroller').replaceChildren(...kontroller.map((k) =>
    el('li', { class: k.lage }, el('b', {}, k.namn), el('span', {}, k.text))));

  const fast = await navigator.storage?.persisted?.().catch(() => false);
  const version = (await self.caches?.keys().catch(() => []))?.find((n) => n.startsWith('nattprat-'));
  $('lagring-text').textContent = `${version ? `Version ${version.slice(9)}. ` : ''}Klipp raderas efter ${DAGAR} dagar när du öppnar appen. Favoriter ligger kvar. ${fast
    ? 'Webbläsaren har lovat att inte rensa dem på egen hand.'
    : 'Webbläsaren kan rensa klipp om platsen tar slut eller om sidan inte används på länge. Lägg till sidan på hemskärmen för att minska risken.'}`;
}

// ---------- Natten ----------

async function starta(gammalNatt) {
  if (await annanFlikLyssnar()) {
    await fraga({ rubrik: 'Appen lyssnar redan', punkter: ['Den är öppen i en annan flik. Stoppa där först.'], ja: 'Stäng' });
    return;
  }
  const varningar = kontroller.filter((k) => k.lage === 'varna');
  if (varningar.length) {
    const vidare = await fraga({
      rubrik: 'Något kan störa natten', punkter: varningar.map((v) => `${v.namn}: ${v.text}`),
      ja: 'Starta ändå', nej: 'Tillbaka',
    });
    if (!vidare) return;
  }

  $('starta').disabled = true;
  pass = new Nattpass({
    lager, rost, kanslighet: installning.kanslighet, kalibreraSek: TESTLAGE ? 5 : 60, paAndring: visaNatt,
  });
  try {
    await pass.starta(gammalNatt);
  } catch (fel) {
    pass = null;
    await fraga({ rubrik: 'Mikrofonen gick inte att öppna', punkter: mikrofonhjalp(fel), ja: 'Stäng' });
    return;
  } finally {
    $('starta').disabled = false;
  }
  nyssBruten = null;
  document.title = '● Lyssnar – Nattprat';
  visa('natt');
  vack();
  visaNatt();
  pass.klocka = setInterval(visaNatt, 500);
}

function mikrofonhjalp(fel) {
  if (fel.name === 'NotAllowedError') {
    return ['Sidan har inte fått använda mikrofonen. Öppna webbplatsens inställningar i webbläsaren (vid adressfältet), tillåt mikrofonen och försök igen.'];
  }
  if (fel.name === 'NotFoundError') return ['Ingen mikrofon hittades.'];
  if (fel.name === 'NotReadableError') return ['En annan app använder mikrofonen. Stäng den och försök igen.'];
  return [`Webbläsaren svarade: ${fel.message || fel.name}`];
}

const LAGE = { kalibrerar: 'Lyssnar och mäter bakgrundsljudet', lyssnar: 'Lyssnar', 'spelar in': 'Lyssnar och spelar in' };

// Ritar nattskärmen. Ändrar bara det som faktiskt är nytt, för att spara batteri.
function visaNatt() {
  if (!pass) return;
  const { vakt, avbrott, natt } = pass;
  const satt = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };

  satt('natt-klocka', klocka(Date.now()));
  satt('natt-lage', avbrott ? `Lyssnar inte sedan ${klocka(avbrott.fran)}` : LAGE[vakt.lage]);
  $('natt-lage').className = avbrott ? 'bruten' : vakt.lage === 'spelar in' ? 'spelar' : '';
  satt('natt-fel', [
    avbrott && 'Tryck på skärmen för att försöka igen.',
    !pass.vaken && 'Skärmen kan slockna. Stäng av energisparläge.',
    natt.lagringsfel && 'Klipp går inte att spara. Lagringen kan vara full.',
  ].filter(Boolean).join(' '));

  // Flytta klockan lite varje minut, så att samma punkter inte lyser hela natten.
  const m = new Date().getMinutes();
  if (pass.minut !== m) {
    pass.minut = m;
    $('natt-mitt').style.transform = `translate(${((m * 7) % 25) - 12}px, ${((m * 13) % 61) - 30}px)`;
  }

  if ($('vy-natt').classList.contains('vilar')) return;
  // Mätaren börjar strax under rummets bakgrundsljud. Då syns utslagen även om mikrofonen är svag.
  const botten = (vakt.bakgrund ?? -95) - 5;
  const plats = (db) => Math.min(1, Math.max(0, (db - botten) / 50));
  $('matare-niva').style.transform = `scaleX(${plats(vakt.niva)})`;
  $('matare-troskel').style.left = `${plats(vakt.troskel ?? 0) * 100}%`;
  const antal = pass.antalKlipp === 1 ? '1 klipp' : `${pass.antalKlipp} klipp`;
  const db = (v) => `${Math.round(v)} dB`.replace('-', '−');
  satt('matare-text', vakt.troskel === null ? 'Mikrofonen startar.'
    : `Ljudnivå ${db(vakt.niva)}, spelar in över ${db(vakt.troskel)}. ${vakt.tal >= 0.6 ? 'Hör tal.' : `${antal}.`}`);
}

// Tänder kontrollerna i 15 sekunder när du rör skärmen.
function vack() {
  $('vy-natt').classList.remove('vilar');
  clearTimeout(vack.timer);
  vack.timer = setTimeout(() => $('vy-natt').classList.add('vilar'), 15_000);
}

async function stoppa() {
  if (!pass || pass.stoppas) return;
  pass.stoppas = true;
  clearInterval(pass.klocka);
  const id = pass.natt.id;
  await pass.stoppa();
  pass = null;
  document.title = 'Nattprat';
  await lager.rensaGamla();
  if (lager.harKod) lasAppen(id); else await visaMorgon(id);
}

// Knappen måste hållas in, så att en hand i sömnen inte stoppar natten.
function kopplaStoppknapp() {
  const knapp = $('stoppa');
  let timer;
  const borja = () => {
    if (knapp.classList.contains('haller')) return;
    knapp.classList.add('haller');
    timer = setTimeout(() => { slapp(); stoppa(); }, 1_200);
  };
  const slapp = () => { knapp.classList.remove('haller'); clearTimeout(timer); };
  knapp.addEventListener('pointerdown', borja);
  for (const h of ['pointerup', 'pointercancel', 'pointerleave', 'blur']) knapp.addEventListener(h, slapp);
  knapp.addEventListener('keydown', (h) => { if (h.key === 'Enter' || h.key === ' ') { h.preventDefault(); borja(); } });
  knapp.addEventListener('keyup', slapp);
  knapp.addEventListener('contextmenu', (h) => h.preventDefault());
  // Skärmläsare skickar ett klick utan att hålla in något (detail är då 0).
  knapp.addEventListener('click', (h) => { if (h.detail === 0 && h.pointerType === '') stoppa(); });
}

// ---------- Kod och första start ----------

function lasAppen(visaNattId = null) {
  morgon.stoppaLjud();
  $('klipplista').replaceChildren();
  lager.las();
  lasAppen.sedan = visaNattId;
  visa('kod');
}

async function skapa(kod) {
  if (!$('har-berattat').checked) {
    $('skapa-fel').textContent = 'Kryssa först i att du har berättat för andra i rummet.';
    $('har-berattat').focus();
    return;
  }
  if (kod !== null && kod.length < 6) {
    $('skapa-fel').textContent = 'Koden måste ha minst 6 tecken.';
    return;
  }
  await lager.skapaNyckel(kod);
  $('ny-kod').value = '';
  $('skapa-fel').textContent = '';
  await visaKvall();
}

// Körs när lagret är upplåst.
async function oppna() {
  if (!(await annanFlikLyssnar())) nyssBruten = await raddaEfterKrasch(lager);
  await lager.rensaGamla();
  if (lasAppen.sedan) await visaMorgon(lasAppen.sedan); else await visaKvall();
  lasAppen.sedan = null;
}

function kopplaKnappar() {
  $('skapa-form').onsubmit = (h) => { h.preventDefault(); skapa($('ny-kod').value); };
  $('utan-kod').onclick = () => skapa(null);
  $('las-form').onsubmit = async (h) => {
    h.preventDefault();
    const knapp = h.target.querySelector('button');
    knapp.disabled = true;
    const ratt = await lager.lasUpp($('kod').value);
    knapp.disabled = false;
    $('kod').value = '';
    $('las-fel').textContent = ratt ? '' : 'Fel kod. Försök igen.';
    if (ratt) await oppna();
  };

  $('kanslighet').value = installning.kanslighet;
  const visaKanslighet = () => {
    installning.kanslighet = Number($('kanslighet').value);
    $('kanslighet-text').textContent = KANSLIGHET[installning.kanslighet];
    $('kanslighet').setAttribute('aria-valuetext', KANSLIGHET[installning.kanslighet]);
  };
  $('kanslighet').oninput = visaKanslighet;
  visaKanslighet();

  $('starta').onclick = () => starta();
  $('fortsatt-knapp').onclick = () => starta(nyssBruten);
  $('vy-natt').addEventListener('pointerdown', () => {
    vack();
    pass?.hallVaken();
    if (pass?.avbrott) pass.mikrofon.forsokNu();
  });
  addEventListener('keydown', () => { if (pass) vack(); });
  kopplaStoppknapp();

  document.querySelectorAll('#flikar button').forEach((k) => {
    k.onclick = () => (k.dataset.vy === 'kvall' ? visaKvall() : visaMorgon());
  });
  $('radera-allt').onclick = async () => {
    const ja = await fraga({
      rubrik: 'Radera allt?', punkter: ['Alla nätter, klipp, favoriter och koden försvinner. Det går inte att ångra.'],
      ja: 'Radera allt', nej: 'Behåll',
    });
    if (!ja) return;
    await lager.raderaAllt();
    location.reload();
  };

  // Lås igen om sidan har legat i bakgrunden i mer än en minut (inte under natten).
  let doldes = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') doldes = Date.now();
    else if (!pass && lager.harKod && lager.upplast && Date.now() - doldes > 60_000) lasAppen();
    else if (!$('vy-kvall').hidden) visaKontroller();
  });
  // Fråga innan sidan stängs mitt i natten.
  addEventListener('beforeunload', (h) => { if (pass) h.preventDefault(); });
}

async function borja() {
  kopplaKnappar();
  try {
    await lager.oppna();
  } catch {
    await fraga({ rubrik: 'Appen kan inte spara något här', punkter: ['Webbläsaren blockerar lagring. Stäng privat surfning och öppna sidan i ett vanligt fönster.'], ja: 'Stäng' });
    return;
  }
  morgon = new Morgonvy(lager);
  try {
    const { Rostdetektor } = await import('./rost.js');
    rost = new Rostdetektor();
  } catch {
    rost = null;
  }
  $('forst-hemskarm').hidden = !I_SAFARI;
  if (!lager.finns) visa('forst');
  else if (lager.harKod) visa('kod');
  else { await lager.lasUpp(); await oppna(); }

  // Service worker: sparar appens filer på telefonen så att den öppnas utan internet.
  // Finns en nyare version laddas sidan om av sig själv, men aldrig mitt i natten.
  const sw = navigator.serviceWorker;
  if (sw?.controller) sw.addEventListener('controllerchange', () => { if (!pass) location.reload(); });
  sw?.register('sw.js').then((r) => r.update()).catch(() => {});
}

borja();
