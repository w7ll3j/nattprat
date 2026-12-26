// STEG 1: Packa ljudet.
//
// Råljud tar 32 kB per sekund. ADPCM (en gammal, enkel metod) sparar bara skillnaden mellan
// varje prov och nästa, med 4 bitar i stället för 16. Ljudet tar då en fjärdedel så stor plats.
// Tänk på det som att skriva "+3, +1, -2" i stället för "1003, 1004, 1002".

import { TAKT } from './nattvakt.js';

const STEG = [
  7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80,
  88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598,
  658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327,
  3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487, 12635, 13899, 15289,
  16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767,
];
const FLYTT = [-1, -1, -1, -1, 2, 4, 6, 8];   // stora skillnader ger större steg nästa gång

const begransa = (v, lag, hog) => (v < lag ? lag : v > hog ? hog : v);

// Räknar fram nästa värde ur en 4-bitarskod. Packning och uppackning använder samma funktion,
// så att de aldrig hamnar i otakt.
function nasta(kod, lage) {
  const steg = STEG[lage.i];
  let d = steg >> 3;
  if (kod & 4) d += steg;
  if (kod & 2) d += steg >> 1;
  if (kod & 1) d += steg >> 2;
  lage.v = begransa(lage.v + (kod & 8 ? -d : d), -32768, 32767);
  lage.i = begransa(lage.i + FLYTT[kod & 7], 0, 88);
}

// Float32Array (−1 till 1) -> packade byte. De tre första byten är startläget, så att
// varje bit går att packa upp även om en annan bit skulle saknas.
export function packa(prover, startsteg = 0) {
  const ut = new Uint8Array(3 + Math.ceil(prover.length / 2));
  const lage = { v: begransa(Math.round(prover[0] * 32767), -32768, 32767), i: startsteg };
  new DataView(ut.buffer).setInt16(0, lage.v, true);
  ut[2] = lage.i;
  for (let n = 0; n < prover.length; n++) {
    const steg = STEG[lage.i];
    let d = Math.round(prover[n] * 32767) - lage.v;
    let kod = 0;
    if (d < 0) { kod = 8; d = -d; }
    if (d >= steg) { kod |= 4; d -= steg; }
    if (d >= steg >> 1) { kod |= 2; d -= steg >> 1; }
    if (d >= steg >> 2) kod |= 1;
    nasta(kod, lage);
    ut[3 + (n >> 1)] |= n & 1 ? kod << 4 : kod;
  }
  return ut;
}

export function packaUpp(byte) {
  const lage = { v: new DataView(byte.buffer, byte.byteOffset).getInt16(0, true), i: byte[2] };
  const ut = new Int16Array((byte.length - 3) * 2);
  for (let n = 0; n < ut.length; n++) {
    const par = byte[3 + (n >> 1)];
    nasta(n & 1 ? par >> 4 : par & 15, lage);
    ut[n] = lage.v;
  }
  return ut;
}

// Sätter ihop bitarna till en vanlig WAV-fil i arbetsminnet, så att telefonen kan spela den.
export function gorWav(bitar, sekunder) {
  const antal = Math.min(Math.round(sekunder * TAKT), bitar.reduce((s, b) => s + b.length, 0));
  const fil = new ArrayBuffer(44 + antal * 2);
  const ljud = new Int16Array(fil, 44, antal);
  let n = 0;
  for (const bit of bitar) {
    const del = bit.subarray(0, antal - n);
    ljud.set(del, n);
    n += del.length;
  }

  // Ljud från ett nattduksbord är svagt. Höj det tills topparna hörs bra, men högst 30 gånger.
  const prov = Float32Array.from({ length: Math.min(antal, 50_000) }, (_, i) =>
    Math.abs(ljud[Math.floor((i * antal) / Math.min(antal, 50_000))])).sort();
  const topp = prov[Math.floor(prov.length * 0.999)] || 1;
  const hoj = begransa(22_000 / topp, 1, 30);
  for (let i = 0; i < antal; i++) ljud[i] = begransa(ljud[i] * hoj, -32768, 32767);

  // Filhuvudet: 44 byte som berättar för spelaren hur ljudet är sparat.
  const h = new DataView(fil);
  const text = (plats, s) => [...s].forEach((c, i) => h.setUint8(plats + i, c.charCodeAt(0)));
  text(0, 'RIFF'); h.setUint32(4, 36 + antal * 2, true); text(8, 'WAVEfmt ');
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true);
  h.setUint32(24, TAKT, true); h.setUint32(28, TAKT * 2, true);
  h.setUint16(32, 2, true); h.setUint16(34, 16, true);
  text(36, 'data'); h.setUint32(40, antal * 2, true);
  return new Blob([fil], { type: 'audio/wav' });
}
