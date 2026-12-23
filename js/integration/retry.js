// Wartezeiten mit Verdopplung („exponential backoff“) und Obergrenze – für das Wiederverbinden und das erneute Senden.

export class RetryPolicy {
  /** retries: höchstens so viele Wiederholungen (Infinity = unbegrenzt); jitter: zufällige Streuung, z. B. 0.2 = ±20 % */
  constructor({ baseMs = 2000, factor = 2, maxMs = 30000, retries = Infinity, jitter = 0, random = Math.random } = {}) {
    Object.assign(this, { baseMs, factor, maxMs, retries, jitter, random });
  }

  /** Wartezeit nach dem n-ten Versuch (n ab 1). */
  delay(n) {
    const ms = Math.min(this.maxMs, this.baseMs * this.factor ** Math.max(0, n - 1));
    return Math.round(ms * (1 + this.jitter * (this.random() * 2 - 1)));
  }

  /** Nach „attempts“ Versuchen (der erste zählt mit) ist Schluss. */
  exhausted(attempts) { return attempts > this.retries; }
}
