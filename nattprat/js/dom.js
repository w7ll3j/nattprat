// Små hjälpfunktioner för sidan.

export const $ = (id) => document.getElementById(id);

// Skapar ett element. All text läggs in som ren text, aldrig som HTML.
export function el(namn, egenskaper = {}, ...barn) {
  const e = namn === 'svg' || namn === 'use' || namn === 'rect' || namn === 'path' || namn === 'text' || namn === 'line'
    ? document.createElementNS('http://www.w3.org/2000/svg', namn)
    : document.createElement(namn);
  for (const [k, v] of Object.entries(egenskaper)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...barn.filter((b) => b !== null && b !== undefined));
  return e;
}

export const ikon = (namn, klass = '') =>
  el('svg', { class: klass, 'aria-hidden': 'true' }, el('use', { href: `#i-${namn}` }));

export const klocka = (tid) =>
  new Date(tid).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });

export function langd(sek) {
  const s = Math.max(0, Math.round(sek));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

// Frågar i en ruta på sidan. Svarar true om du trycker på ja-knappen.
export function fraga({ rubrik, punkter = [], ja, nej }) {
  const d = $('dialog');
  $('dialog-rubrik').textContent = rubrik;
  $('dialog-lista').replaceChildren(...punkter.map((p) => el('li', {}, p)));
  $('dialog-ja').textContent = ja;
  $('dialog-nej').textContent = nej ?? '';
  $('dialog-nej').hidden = !nej;
  return new Promise((svara) => {
    let svar = false;
    $('dialog-ja').onclick = () => { svar = true; d.close(); };
    $('dialog-nej').onclick = () => d.close();
    d.onclose = () => svara(svar);
    d.showModal();
  });
}
