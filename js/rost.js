// STEG 4: Röstdetektering (Voice Activity Detection, VAD).
//
// Modellen är ett litet neuralt nätverk. Den får 32 millisekunder ljud åt gången och svarar
// med ett tal mellan 0 och 1: hur säker den är på att någon pratar. Allt räknas ut här i
// telefonen. Inget ljud skickas någonstans.

import { LAGER, VIKTER } from './rost-vikter.js';

const RUTA = 512;     // 512 ljudprover = 32 ms vid 16 000 prover per sekund
const MINNE = 64;     // de sista 64 proverna från förra rutan följer med som sammanhang
const FFT = 256;      // hur många prover modellen analyserar åt gången
const HOPP = 128;     // hur långt den flyttar sig mellan analyserna
const TONER = 129;    // antal tonhöjder (frekvensband) den delar upp ljudet i
const CELLER = 128;   // storleken på modellens korttidsminne

const sigmoid = (x) => 1 / (1 + Math.exp(-x));   // trycker ihop vilket tal som helst till 0–1

export class Rostdetektor {
  constructor() {
    // atob gör om base64-text till rådata. Int16Array läser rådatan som heltal.
    const text = atob(VIKTER);
    const byte = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) byte[i] = text.charCodeAt(i);
    const heltal = new Int16Array(byte.buffer);

    this.vikt = {};
    for (const [namn, { start, antal, skala }] of Object.entries(LAGER)) {
      const v = new Float32Array(antal);
      for (let i = 0; i < antal; i++) v[i] = heltal[start + i] * skala;
      this.vikt[namn] = v;
    }
    this.nollstall();
  }

  // Glöm allt inför ett nytt klipp.
  nollstall() {
    this.sammanhang = new Float32Array(MINNE);
    this.h = new Float32Array(CELLER);
    this.c = new Float32Array(CELLER);
  }

  // Ett faltningslager (convolution): letar efter mönster i tre tidssteg åt gången.
  // "in" ligger som [kanal][tid]. Negativa resultat blir 0 (kallas ReLU).
  #falta(inn, inKanaler, inLangd, utKanaler, steg, namn) {
    const vikt = this.vikt[namn + '.weight'];
    const bias = this.vikt[namn + '.bias'];
    const utLangd = Math.floor((inLangd - 1) / steg) + 1;
    const ut = new Float32Array(utKanaler * utLangd);
    for (let k = 0; k < utKanaler; k++) {
      for (let t = 0; t < utLangd; t++) {
        let summa = bias[k];
        for (let j = 0; j < 3; j++) {
          const tid = t * steg + j - 1;
          if (tid < 0 || tid >= inLangd) continue;
          let v = k * inKanaler * 3 + j;
          let p = tid;
          for (let i = 0; i < inKanaler; i++, v += 3, p += inLangd) summa += vikt[v] * inn[p];
        }
        ut[k * utLangd + t] = summa > 0 ? summa : 0;
      }
    }
    return ut;
  }

  // Tar emot 512 prover och svarar med sannolikheten (0–1) för tal.
  sannolikhet(ruta) {
    // 1. Lägg ihop sammanhang + ny ruta, och spegla slutet så att sista analysen får plats.
    const x = new Float32Array(MINNE + RUTA + 64);
    x.set(this.sammanhang);
    x.set(ruta, MINNE);
    const slut = MINNE + RUTA;
    for (let i = 0; i < 64; i++) x[slut + i] = x[slut - 2 - i];
    this.sammanhang.set(x.subarray(slut - MINNE, slut));

    // 2. Dela upp ljudet i 129 tonhöjder vid 4 tidpunkter (ett spektrogram).
    const bas = this.vikt['stft_conv.weight'];
    const spektrum = new Float32Array(TONER * 4);
    for (let ton = 0; ton < TONER; ton++) {
      const a = ton * FFT, b = (ton + TONER) * FFT;
      for (let t = 0; t < 4; t++) {
        let re = 0, im = 0;
        const start = t * HOPP;
        for (let i = 0; i < FFT; i++) {
          const s = x[start + i];
          re += bas[a + i] * s;
          im += bas[b + i] * s;
        }
        spektrum[ton * 4 + t] = Math.sqrt(re * re + im * im);
      }
    }

    // 3. Fyra lager som letar efter allt större mönster.
    let y = this.#falta(spektrum, 129, 4, 128, 1, 'conv1');
    y = this.#falta(y, 128, 4, 64, 2, 'conv2');
    y = this.#falta(y, 64, 2, 64, 2, 'conv3');
    y = this.#falta(y, 64, 1, 128, 1, 'conv4');

    // 4. Korttidsminnet (LSTM) väger ihop det nya med det som hördes nyss.
    const vi = this.vikt['lstm_cell.weight_ih'], vh = this.vikt['lstm_cell.weight_hh'];
    const bi = this.vikt['lstm_cell.bias_ih'], bh = this.vikt['lstm_cell.bias_hh'];
    const grind = new Float32Array(CELLER * 4);
    for (let g = 0; g < CELLER * 4; g++) {
      let summa = bi[g] + bh[g];
      const rad = g * CELLER;
      for (let i = 0; i < CELLER; i++) summa += vi[rad + i] * y[i] + vh[rad + i] * this.h[i];
      grind[g] = summa;
    }
    let svar = this.vikt['final_conv.bias'][0];
    const slutvikt = this.vikt['final_conv.weight'];
    for (let i = 0; i < CELLER; i++) {
      const slappIn = sigmoid(grind[i]);
      const behall = sigmoid(grind[CELLER + i]);
      const nytt = Math.tanh(grind[2 * CELLER + i]);
      const slappUt = sigmoid(grind[3 * CELLER + i]);
      this.c[i] = behall * this.c[i] + slappIn * nytt;
      this.h[i] = slappUt * Math.tanh(this.c[i]);
      if (this.h[i] > 0) svar += slutvikt[i] * this.h[i];
    }
    return sigmoid(svar);
  }
}
