// Sprachansagen auf Deutsch oder Englisch. Nur Ausgabe – hat keinen Einfluss auf die Wertung.

export const LANGS = { de: 'de-DE', en: 'en-GB' };

export const PHRASES = {
  de: {
    notIdentified: 'Punkte nicht erkannt',
    noScore: 'Keine Punkte',
    bust: 'Überworfen',
    gameShot: 'Leg gewonnen',
    matchShot: 'Spiel gewonnen',
    enterDart: 'Bitte Dart eingeben',
    cameraMoved: 'Kamera bewegt. Bitte neu kalibrieren.',
    connected: (name) => `Verbunden mit ${name}`,
    starts: (name) => `${name} beginnt`,
    throwAgain: 'Zu knapp. Bitte neu werfen.',
    bullDistance: (name, mm) => `${name}: ${mm} Millimeter`,
    bullMiss: (name) => `${name}: daneben`,
    botTurn: (name) => `${name} wirft`,
    average: (name, v) => `${name}, Schnitt ${v}`,
    legAverage: (name, v) => `${name}, Leg-Schnitt ${v}`,
    atcTarget: (t) => `Nächstes Ziel ${t === 'Bull' ? 'Bull' : t.replace(/^D/, 'Doppel ').replace(/^T/, 'Triple ')}`,
    hitRate: (name, v) => `${name}, Trefferquote ${v} Prozent`,
    cricketMarks: (n) => (n === 0 ? 'Keine Marks' : n === 1 ? '1 Mark' : `${n} Marks`),
    mpr: (name, v) => `${name}, ${v} Marks pro Aufnahme`,
  },
  en: {
    notIdentified: 'Score not identified',
    noScore: 'No score',
    bust: 'Bust',
    gameShot: 'Game shot',
    matchShot: 'Game shot, and the match',
    enterDart: 'Please enter the dart',
    cameraMoved: 'Camera moved. Please recalibrate.',
    connected: (name) => `Connected to ${name}`,
    starts: (name) => `${name} to throw first`,
    throwAgain: 'Too close to call. Throw again.',
    bullDistance: (name, mm) => `${name}: ${mm} millimetres`,
    bullMiss: (name) => `${name}: missed`,
    botTurn: (name) => `${name} to throw`,
    average: (name, v) => `${name}, average ${v}`,
    legAverage: (name, v) => `${name}, leg average ${v}`,
    atcTarget: (t) => `Next target ${t === 'Bull' ? 'bull' : t.replace(/^D/, 'double ').replace(/^T/, 'treble ')}`,
    hitRate: (name, v) => `${name}, hit rate ${v} percent`,
    cricketMarks: (n) => (n === 0 ? 'No marks' : n === 1 ? '1 mark' : `${n} marks`),
    mpr: (name, v) => `${name}, ${v} marks per round`,
  },
};

export function phrase(lang, key, ...args) {
  const p = (PHRASES[lang] || PHRASES.de)[key];
  return typeof p === 'function' ? p(...args) : p;
}

/** Ansage für einen einzelnen Dart, z. B. „Triple 20“ / „Doppel 16“ / „Bull“. */
export function dartPhrase(lang, d) {
  const en = lang === 'en';
  if (!d || d.unknown) return phrase(lang, 'notIdentified');
  if (!d.score) return en ? 'Miss' : 'Daneben';
  if (d.number === 25) return d.multiplier === 2 ? (en ? 'Bullseye' : 'Bull') : '25';
  if (d.multiplier === 3) return `Triple ${d.number}`;
  if (d.multiplier === 2) return `${en ? 'Double' : 'Doppel'} ${d.number}`;
  return String(d.number);
}

/** Ansage für eine abgeschlossene Aufnahme. */
export function turnPhrase(lang, turn, finished = false) {
  if (turn.checkout) return phrase(lang, finished ? 'matchShot' : 'gameShot');
  if (turn.bust) return phrase(lang, 'bust');
  return turn.score ? String(turn.score) : phrase(lang, 'noScore');
}

export class Speaker {
  constructor(getSettings) {
    this.getSettings = getSettings;
  }

  get available() { return typeof window !== 'undefined' && 'speechSynthesis' in window; }

  /** @param {{after?:boolean}} opts after: an die laufende Ansage anhängen (Schnitt nach den Punkten), statt sie abzuschneiden */
  say(text, { after = false } = {}) {
    const s = this.getSettings();
    if (!s.speech || !this.available || !text) return;
    try {
      // Rückstau vermeiden: höchstens zwei Ansagen in der Warteschlange
      if (!after && speechSynthesis.pending && speechSynthesis.speaking) speechSynthesis.cancel();
      const lang = LANGS[s.speechLang] || LANGS.de;
      const u = new SpeechSynthesisUtterance(String(text));
      u.lang = lang;
      const voice = speechSynthesis.getVoices().find((v) => v.lang === lang)
        || speechSynthesis.getVoices().find((v) => v.lang?.startsWith(lang.slice(0, 2)));
      if (voice) u.voice = voice;
      u.rate = 1.05;
      speechSynthesis.speak(u);
    } catch { /* Sprachausgabe nicht verfügbar */ }
  }

  /**
   * iOS/Safari: Sprachausgabe erst nach einer Ansage aus einer Berührung heraus möglich.
   * Beim ersten Antippen eine stumme Ansage starten. @returns {boolean} erledigt
   */
  unlock() {
    if (this.unlocked) return true;
    if (!this.available) return true;
    try {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
      this.unlocked = true;
    } catch { /* nicht verfügbar */ }
    return true;
  }

  phrase(key, ...args) { this.say(phrase(this.getSettings().speechLang, key, ...args)); }
  dart(d) { this.say(dartPhrase(this.getSettings().speechLang, d)); }
  turn(t, finished) { this.say(turnPhrase(this.getSettings().speechLang, t, finished)); }
}
