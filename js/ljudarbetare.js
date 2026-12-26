// STEG 1: Ljudarbetaren (AudioWorklet).
//
// Webbläsaren kör den här filen i en egen tråd, alltså vid sidan av resten av sidan.
// Då hackar inte ljudet även om sidan är upptagen med något annat.
//
// Telefonens mikrofon ger oftast 48 000 ljudprover per sekund. Röstmodellen vill ha 16 000.
// Arbetaren räknar därför om ljudet och skickar iväg det i rutor om 512 prover (32 ms).

const MALTAKT = 16000;
const RUTA = 512;
const BREDD = 64;   // hur många mikrofonprover som vägs ihop till ett nytt prov

const storstaGemensamma = (a, b) => (b ? storstaGemensamma(b, a % b) : a);

class Ljudarbetare extends AudioWorkletProcessor {
  constructor() {
    super();
    // sampleRate är en färdig variabel här inne: mikrofonens takt, t.ex. 48000.
    const g = storstaGemensamma(MALTAKT, sampleRate);
    this.upp = MALTAKT / g;      // 48000 -> 16000 blir 1 / 3
    this.ner = sampleRate / g;
    this.filter = this.byggFilter();
    this.historik = new Float32Array(BREDD);
    this.plats = 0;              // var i historiken nästa prov ska skrivas
    this.fas = 0;
    this.ruta = new Float32Array(RUTA);
    this.fyllt = 0;
  }

  // Ett lågpassfilter tar bort toner som är för höga för 16 000 prover per sekund.
  // Utan filtret skulle de vikas ner och låta som falska toner (aliasing).
  byggFilter() {
    const grans = (0.45 * Math.min(MALTAKT, sampleRate)) / sampleRate;
    const filter = [];
    for (let f = 0; f < this.upp; f++) {
      const rad = new Float32Array(BREDD);
      let summa = 0;
      for (let i = 0; i < BREDD; i++) {
        const x = i - BREDD / 2 + f / this.upp;
        const sinc = x === 0 ? 2 * grans : Math.sin(2 * Math.PI * grans * x) / (Math.PI * x);
        const fonster = 0.5 + 0.5 * Math.cos((2 * Math.PI * x) / (BREDD + 1));
        rad[i] = sinc * fonster;
        summa += rad[i];
      }
      for (let i = 0; i < BREDD; i++) rad[i] /= summa;
      filter.push(rad);
    }
    return filter;
  }

  // Webbläsaren anropar process ungefär 375 gånger per sekund med 128 nya prover.
  process(ingangar) {
    const kanaler = ingangar[0];
    if (!kanaler.length) return true;     // mikrofonen ger inget just nu, men håll arbetaren vid liv

    for (let n = 0; n < kanaler[0].length; n++) {
      // iPhone kan ge två kanaler med ljud i bara den ena. Därför läggs de ihop.
      let prov = 0;
      for (const kanal of kanaler) prov += kanal[n];
      this.historik[this.plats] = prov;
      this.plats = (this.plats + 1) % BREDD;
      this.fas += this.upp;
      while (this.fas >= this.ner) {
        this.fas -= this.ner;
        const rad = this.filter[Math.min(this.fas, this.upp - 1)];
        let v = 0;
        for (let i = 0; i < BREDD; i++) v += rad[i] * this.historik[(this.plats + i) % BREDD];
        this.ruta[this.fyllt++] = v;
        if (this.fyllt === RUTA) {
          // Skicka rutan till mikrofon.js. Listan i slutet betyder "flytta, kopiera inte".
          this.port.postMessage(this.ruta, [this.ruta.buffer]);
          this.ruta = new Float32Array(RUTA);
          this.fyllt = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor('ljudarbetare', Ljudarbetare);
