import test from 'node:test';
import assert from 'node:assert/strict';
import { dartPhrase, turnPhrase, phrase } from '../js/speech.js';
import { parseSegment } from '../js/board.js';

test('Ansagen Deutsch und Englisch', () => {
  assert.equal(dartPhrase('de', parseSegment('T20')), 'Triple 20');
  assert.equal(dartPhrase('de', parseSegment('D16')), 'Doppel 16');
  assert.equal(dartPhrase('en', parseSegment('D16')), 'Double 16');
  assert.equal(dartPhrase('en', parseSegment('Bull')), 'Bullseye');
  assert.equal(dartPhrase('de', parseSegment('Miss')), 'Daneben');
  assert.equal(dartPhrase('en', { unknown: true }), 'Score not identified');
  assert.equal(dartPhrase('de', { unknown: true }), 'Punkte nicht erkannt');
  assert.equal(turnPhrase('de', { score: 180 }), '180');
  assert.equal(turnPhrase('en', { score: 0 }), 'No score');
  assert.equal(turnPhrase('en', { bust: true }), 'Bust');
  assert.equal(turnPhrase('de', { checkout: true }, true), 'Spiel gewonnen');
  assert.equal(phrase('en', 'connected', 'Ben'), 'Connected to Ben');
});

test('Ansagen beim Ausbullen', () => {
  assert.equal(phrase('de', 'starts', 'Anna'), 'Anna beginnt');
  assert.equal(phrase('en', 'starts', 'Anna'), 'Anna to throw first');
  assert.equal(phrase('de', 'bullDistance', 'Ben', 12), 'Ben: 12 Millimeter');
});

test('Ansage Schnitt', () => {
  assert.equal(phrase('de', 'average', 'Anna', '54,3'), 'Anna, Schnitt 54,3');
  assert.equal(phrase('en', 'legAverage', 'Anna', '62.1'), 'Anna, leg average 62.1');
});

test('Ansagen Around the Clock', () => {
  assert.equal(phrase('de', 'atcTarget', '7'), 'Nächstes Ziel 7');
  assert.equal(phrase('de', 'atcTarget', 'D12'), 'Nächstes Ziel Doppel 12');
  assert.equal(phrase('en', 'atcTarget', 'Bull'), 'Next target bull');
  assert.equal(phrase('en', 'atcTarget', 'T5'), 'Next target treble 5');
});

test('Sprachausgabe: Schalter, Stimme, Rückstau und Freischalten durch Berührung', async () => {
  const { Speaker } = await import('../js/speech.js');
  const alt = { window: globalThis.window, synth: globalThis.speechSynthesis, ut: globalThis.SpeechSynthesisUtterance };
  const log = [];
  const synth = { pending: false, speaking: false, getVoices: () => [{ lang: 'fr-FR' }, { lang: 'de-AT' }, { lang: 'en-GB' }], speak: (u) => log.push(u), cancel: () => log.push('cancel') };
  try {
    globalThis.window = { speechSynthesis: synth }; globalThis.speechSynthesis = synth;
    globalThis.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
    const s = { speech: true, speechLang: 'en' }; const sp = new Speaker(() => s);
    sp.say('180'); assert.deepEqual([log[0].text, log[0].lang, log[0].voice.lang], ['180', 'en-GB', 'en-GB']);
    s.speechLang = 'de'; sp.say('60'); assert.equal(log[1].voice.lang, 'de-AT', 'ähnliche Stimme, wenn die genaue fehlt');
    s.speechLang = 'xx'; sp.say('1'); assert.equal(log[2].lang, 'de-DE', 'unbekannte Sprache → Deutsch');
    sp.say(''); assert.equal(log.length, 3, 'leerer Text bleibt still');
    s.speech = false; sp.say('26'); assert.equal(log.length, 3, 'ausgeschaltet bleibt still');
    s.speech = true; synth.pending = synth.speaking = true; sp.say('45'); assert.equal(log[3], 'cancel'); assert.equal(log[4].text, '45');
    sp.say('Schnitt 60', { after: true }); assert.equal(log[5].text, 'Schnitt 60', 'angehängt, nichts abgeschnitten'); log.pop();
    assert.equal(sp.unlock(), true); assert.equal(log[5].volume, 0); assert.equal(sp.unlock(), true); assert.equal(log.length, 6, 'nur einmal freischalten');
    globalThis.window = {}; const ohne = new Speaker(() => s); ohne.say('1'); assert.equal(ohne.unlock(), true); assert.equal(log.length, 6, 'Gerät ohne Sprachausgabe');
  } finally {
    for (const [k, v] of [['window', alt.window], ['speechSynthesis', alt.synth], ['SpeechSynthesisUtterance', alt.ut]]) if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
  }
});

test('Cricket-Ansage: keine, eine, mehrere Marks', async () => {
  const { phrase } = await import('../js/speech.js');
  assert.deepEqual([0, 1, 5].map((n) => phrase('de', 'cricketMarks', n)), ['Keine Marks', '1 Mark', '5 Marks']);
  assert.deepEqual([0, 1, 5].map((n) => phrase('en', 'cricketMarks', n)), ['No marks', '1 mark', '5 marks']);
});
