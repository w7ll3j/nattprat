// STEG 1 och 2: Mikrofonen.
//
// Öppnar mikrofonen, skickar vidare ljudet i rutor om 32 ms och håller vakt:
// slutar det komma ljud (samtal, låst skärm) säger den till och försöker öppna på nytt.

const TYST_GRANS = 6_000;       // så länge utan rutor räknas som avbrott (millisekunder)
const NOLL_GRANS = 60_000;      // så länge med helt tomt ljud räknas som avbrott
const FORSTA_FORSOK = 5_000;    // vänta så länge före andra försöket, sedan dubbelt så länge
const LANGSTA_VANTAN = 120_000;

export class Mikrofon {
  // paRuta(ruta, tid) får allt ljud. paBruten(tid) och paTillbaka(tid) anropas vid avbrott.
  constructor({ paRuta, paBruten, paTillbaka }) {
    this.paRuta = paRuta;
    this.paBruten = paBruten;
    this.paTillbaka = paTillbaka;
    this.bruten = false;
    this.igang = false;
  }

  async starta() {
    await this.#oppna();
    this.igang = true;
    this.vakt = setInterval(() => this.#kontrollera(), 2_000);
  }

  async #oppna() {
    // iPhone: tala om att sidan både ska spela in och spela upp.
    if (navigator.audioSession) navigator.audioSession.type = 'play-and-record';

    const kontext = new AudioContext({ latencyHint: 'playback' });
    this.kontext = kontext;
    try {
      // Webbläsarens egen brusreducering stängs av. Den är gjord för samtal och
      // skulle ändra ljudnivån hela tiden, så att tröskeln slutade stämma.
      this.strom = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
      });
      this.spar = this.strom.getAudioTracks()[0];
      await kontext.audioWorklet.addModule(new URL('./ljudarbetare.js', import.meta.url));

      const kalla = kontext.createMediaStreamSource(this.strom);
      const arbetare = new AudioWorkletNode(kontext, 'ljudarbetare');
      const stum = kontext.createGain();
      stum.gain.value = 0;     // kedjan måste sluta i högtalaren, men med volymen noll
      kalla.connect(arbetare).connect(stum).connect(kontext.destination);

      this.sistaRuta = Date.now();
      this.sistaLjud = Date.now();
      arbetare.port.onmessage = (h) => this.#taEmot(h.data);
      // Vänta inte på svaret: efter ett avbrott kan iPhone kräva en tryckning först.
      if (kontext.state !== 'running') kontext.resume().catch(() => {});
    } catch (fel) {
      this.#stangLjud();
      throw fel;
    }
  }

  #taEmot(ruta) {
    if (!this.igang) return;
    const nu = Date.now();
    this.sistaRuta = nu;
    if (ruta.some((v) => v !== 0)) this.sistaLjud = nu;

    // Ett avstängt mikrofonspår ger bara nollor. De ska inte räknas som en tyst natt.
    if (this.spar.muted || this.spar.readyState === 'ended' || nu - this.sistaLjud > NOLL_GRANS) return;
    if (this.bruten) {
      if (this.sistaLjud !== nu) return;
      this.bruten = false;
      this.vantan = 0;
      this.paTillbaka(nu);
    }
    this.sistaBra = nu;
    this.paRuta(ruta, nu);
  }

  async #kontrollera() {
    const nu = Date.now();
    const senast = this.sistaBra ?? this.sistaRuta;
    if (nu - senast < TYST_GRANS) return;

    if (!this.bruten) {
      this.bruten = true;
      this.vantan = 0;
      this.nastaForsok = nu;
      this.paBruten(senast);
    }
    if (document.visibilityState !== 'visible' || nu < this.nastaForsok || this.forsoker) return;

    this.forsoker = true;
    this.vantan = Math.min(this.vantan ? this.vantan * 2 : FORSTA_FORSOK, LANGSTA_VANTAN);
    this.nastaForsok = nu + this.vantan;
    this.#stangLjud();
    try {
      await this.#oppna();
      if (!this.igang) this.#stangLjud();   // natten stoppades medan vi försökte
    } catch {
      // Mikrofonen är fortfarande upptagen. Nästa försök kommer av sig själv.
    }
    this.forsoker = false;
  }

  // Anropas när sidan syns igen, så att vi slipper vänta på nästa kontroll.
  forsokNu() {
    this.nastaForsok = 0;
    if (this.kontext && this.kontext.state !== 'running') this.kontext.resume().catch(() => {});
    if (this.igang) this.#kontrollera();
  }

  #stangLjud() {
    this.strom?.getTracks().forEach((s) => s.stop());   // släcker telefonens mikrofonlampa
    this.kontext?.close().catch(() => {});
    this.strom = null;
    this.kontext = null;
  }

  stang() {
    this.igang = false;
    clearInterval(this.vakt);
    this.#stangLjud();
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
  }
}
