# Zugangsschutz: DartKamm nur für freigegebene Geräte

Die veröffentlichte App (dartkamm-app.netlify.app) ist **privat**.
- Wer nur die Adresse kennt oder sie in Google eingibt, sieht nur **„Seite nicht gefunden“** (Status 404).
  - Kein App-Name, kein Schloss, kein sichtbares Eingabefeld.
  - Auch jede Programmdatei und die Verwaltung (`/_zugang/…`) antworten mit 404.
  - Suchmaschinen nehmen nichts auf (`robots.txt: Disallow: /`, `x-robots-tag: noindex`).
- Hinein kommt nur ein Gerät, auf dem ein **Freigabe-Passwort** eingegeben oder ein **Freigabe-Link** geöffnet wurde.
- Passwörter werden unter `dartkamm-app.netlify.app/freigabe` eingegeben. Diese Seite nennt den App-Namen nicht.

## Hauptgeräte: Freigaben in der App erstellen (seit v44, 24.12.2026)

Ein **Hauptgerät** darf in der App andere Geräte freigeben und sperren. Es wird mit einem **Hauptlink** eingerichtet.

So gibst du ein weiteres Gerät frei:
1. Auf dem Hauptgerät: *Einstellungen → 🔒 Zugang & Freigaben*, Namen eintippen, **„Freigabe-Passwort erstellen“**.
2. Auf dem anderen Gerät `dartkamm-app.netlify.app/freigabe` öffnen und das Passwort eintippen. Fertig.

Zum Passwort:
- Es sieht aus wie `K7MX4-TQ9HP`. Groß oder klein, mit oder ohne Strich ist egal. I, L, O, 0 und 1 kommen nicht vor.
- Es gilt **einmal**, für **ein** Gerät, und ist 7 Tage lang einlösbar. Danach bleibt das Gerät freigegeben, bis du es sperrst.
- Es wird nur beim Erstellen angezeigt. Verlegt? Einfach ein neues erstellen.
- „Teilen“ verschickt Adresse und Passwort zusammen. Die ganze Nachricht darf auch so in das Eingabefeld eingefügt werden.
- Unter „Art der Freigabe“ lässt sich auch ein weiteres **Hauptgerät** freigeben. Das darf dann alles, was dein Gerät darf.
- Zuschauer bekommen weiterhin einen Link (mehrere Leute, führt direkt zum Spiel).

Ein Hauptgerät bleibt eines: Öffnest du darauf einen Geräte- oder Zuschauer-Link, wird es nicht herabgestuft, und der Link wird nicht verbraucht.
Öffnet ein schon freigegebenes Gerät einen Hauptlink, wird es aufgestuft und steht weiter nur einmal in der Liste.

## Ohne Hauptgerät: mit dem Zugangsschlüssel

Wer den Zugangsschlüssel hat, kann dasselbe von außen, auch wenn kein Hauptgerät mehr da ist.
Im Alltag läuft das über Claude: „Gib mir einen Hauptlink fürs iPad“, „Welche Geräte sind freigegeben?“, „Sperr das Tablet“.

Dafür gibt es das Skript `scripts/zugang.mjs`:

```bash
# Schlüssel aus der Umgebung (DARTKAMM_ZUGANG_SECRET) oder aus einer Datei: --schluessel-datei <pfad>
node scripts/zugang.mjs link --name "iPad"                                     # Geräte-Link: einmal, 7 Tage einlösbar
node scripts/zugang.mjs link --name "iPhone-Kamera" --tage 2
node scripts/zugang.mjs link --rolle hauptgeraet --name "iPad" --max 3          # Hauptlink: für bis zu 3 Browser desselben Geräts
node scripts/zugang.mjs link --rolle zuschauer --name "Opa" --ziel "/?watch=RAUMCODE"   # 24 h, mehrfach
NODE_USE_ENV_PROXY=1 node scripts/zugang.mjs passwort --name "Tablet"   # Freigabe-Passwort (auch --rolle hauptgeraet)
NODE_USE_ENV_PROXY=1 node scripts/zugang.mjs geraete            # freigegebene Geräte (mit --alle auch gesperrte)
NODE_USE_ENV_PROXY=1 node scripts/zugang.mjs sperren <kennung>  # oder: sperren --alle
NODE_USE_ENV_PROXY=1 node scripts/zugang.mjs umbenennen <kennung> --name "iPhone"   # Namen ändern, Zugang bleibt
```

- `link` rechnet nur lokal (signierter Link), es fragt die Seite nicht.
- `passwort`, `geraete`, `sperren` und `umbenennen` fragen die Live-Seite mit einem selbst signierten Hauptgerät-Zugang, der 10 Minuten gilt.
  Kein Gerät wird dabei registriert.
- Der Schlüssel liegt als Umgebungsvariable `DARTKAMM_ZUGANG_SECRET` bei Netlify.
  - Er ist dort **nicht** als „secret“ markiert, damit Claude ihn über die Netlify-Verbindung lesen kann.
  - Wer Zugriff auf das Netlify-Konto hat, kann also Links erstellen. Das ist ohnehin so: er könnte die Seite auch ändern.

## So funktioniert es

1. Ein Freigabe-Passwort oder ein Freigabe-Link wird erstellt und weitergegeben, z. B. vorgelesen, per Nachricht oder als QR-Code.
2. Wer das Passwort eingibt oder den Link öffnet, bekommt ein Zugangs-Cookie für **dieses eine Gerät**. Ab dann öffnet sich die App ganz normal.
   - Die Freigabe verlängert sich bei jeder Benutzung (ohne Benutzung endet sie nach 400 Tagen).
3. Jede Anfrage wird bei Netlify geprüft, bevor etwas ausgeliefert wird: die Seite und jede Programmdatei.
   - Das übernimmt die Edge Function `netlify/edge-functions/zugang.js` mit der Logik aus `netlify/zugang/core.js`.
   - Ohne Freigabe kommt kein Code der App auf das Gerät.

## Arten von Freigaben

| Art | Passwort oder Link gilt | Zugang danach | Darf |
|---|---|---|---|
| **Gerät** | **einmal**, 7 Tage lang einlösbar | dauerhaft (verlängert sich) | die App benutzen |
| **Zuschauer** | nur Link: mehrfach, 24 Stunden | bis der Link abläuft | nur die Zuschaueransicht (`?watch=…`) |
| **Hauptgerät** | einmal, 7 Tage lang einlösbar (Links aus dem Skript mit `--max` auch bis zu 5-mal) | dauerhaft | zusätzlich in der App Geräte freigeben und sperren |

- **Geräte-Links gelten einmal.** Leitet jemand deinen Link weiter, nützt er nichts mehr, wenn er schon benutzt wurde.
  Der Zweite sieht „Freigabe-Link schon benutzt“.
- **Link-Vorschauen verbrauchen den Link nicht:** WhatsApp, iMessage, Telegram und andere Messenger rufen verschickte Links für ihre
  Vorschau selbst ab. Solche Abrufe, `HEAD`-Anfragen und das Vorabladen des Browsers bekommen nur „Seite nicht gefunden“;
  eingelöst wird der Link erst, wenn ihn jemand wirklich öffnet.
- Auf einem Hauptgerät gibt es außerdem den Knopf „Freigabe-QR zeigen“ bei der iPhone-Kopplung, und Zuschauer-Links enthalten die Freigabe schon.
  Auf anderen Geräten fehlt beides. iPhone-Kamera und Zuschauer brauchen dann je eine eigene Freigabe.

## Praktische Abläufe

- **iPhone als Zusatzkamera:**
  1. Freigabe-Passwort fürs iPhone erstellen und dort eingeben. Das iPhone ist dann dauerhaft freigegeben.
  2. Danach wie gewohnt den Kopplungs-QR in der Spielansicht scannen.
- **Zuschauer:** auf dem Hauptgerät im Online-Bereich „Zuschauer-Link erstellen“. Ohne Hauptgerät: Zuschauer-Link mit dem Raumcode holen (`--ziel "/?watch=RAUMCODE"`), 24 Stunden gültig, mehrfach nutzbar.
- **Gerät sperren:** auf dem Hauptgerät in der Geräteliste „Sperren“. Ohne Hauptgerät: Kennung aus `geraete` nehmen und `sperren <kennung>`.
  - Beim nächsten Öffnen sieht das Gerät nur „Seite nicht gefunden“, das Cookie wird gelöscht.
  - Der Service Worker löscht dabei die gespeicherte Offline-Kopie der App auf dem Gerät.
- **Gerät abmelden:** in der App unter Zugang & Freigaben → „Dieses Gerät abmelden“.
- **Alle auf einmal aussperren:**
  1. Bei Netlify unter *Project configuration → Environment variables* den Wert von `DARTKAMM_ZUGANG_SECRET` durch einen neuen, langen Zufallswert ersetzen (mindestens 32 Zeichen).
  2. Neu veröffentlichen.
  3. Danach ist jede Freigabe und jeder alte Link ungültig. Neue Links mit dem neuen Schlüssel erstellen.

## Home-Bildschirm-App: Passwort eingeben

iOS kann der Home-Bildschirm-App einen **eigenen Cookie-Speicher** geben, getrennt von Safari.
Dann ist das Gerät in Safari freigegeben, in der Home-Bildschirm-App aber nicht – sie zeigt „Seite nicht gefunden“.

Abhilfe:
1. In der Home-Bildschirm-App erscheint unter „Seite nicht gefunden“ gleich ein Eingabefeld.
   (Falls nicht: 5-mal auf „Seite nicht gefunden“ tippen. So geht es auch im normalen Browser.)
2. Ein **unbenutztes** Freigabe-Passwort eintippen oder einen unbenutzten Link einfügen und „Öffnen“ tippen.

Ein Passwort oder Geräte-Link, der schon in Safari eingelöst wurde, geht hier nicht mehr. Dann ein neues Passwort erstellen.
Nach gelöschten Website-Daten oder im privaten Surfen ist das Cookie ebenfalls weg und es braucht eine neue Freigabe.

## Technik und Grenzen

- Links und Cookies sind mit **HMAC-SHA256** signiert. Ohne den Schlüssel lassen sich keine gültigen Links oder Cookies bauen.
  Das ist geprüft in `test/zugang.test.js`.
- **Passwörter** sind 10 zufällige Zeichen aus 31 (rund 8 · 10^14 Möglichkeiten). Selbst 1000 Rateversuche je Sekunde über 7 Tage treffen
  ein bestimmtes Passwort mit weniger als 1 : 1 000 000. Eine Sperre nach Fehlversuchen gibt es deshalb nicht.
  - Im Speicher liegt nur ein Prüfwert (HMAC-SHA256) des Passworts, nicht das Passwort selbst. Abgelaufene werden beim nächsten Erstellen gelöscht.
  - Erstellen darf nur ein nicht gesperrtes Hauptgerät. Ein neuer Zugangsschlüssel macht alle Passwörter ungültig.
- Cookie `__Host-dk_zugang`: `HttpOnly`, `Secure`, `SameSite=Lax`, nur für diese Seite. JavaScript der App kann es nicht lesen.
- Eingelöste Links, offene Passwörter (als Prüfwert) und freigegebene Geräte stehen in **Netlify Blobs**, im Speicher `dartkamm-zugang`.
  - Daher weiß der Server, ob ein Einmal-Link schon benutzt wurde und welche Geräte gesperrt sind.
  - Einträge gesperrter Geräte nie von Hand löschen: Ohne den Eintrag wäre ihr Cookie wieder gültig.
  - Gespeichert werden nur der Name, die Rolle, die Zeit und die Browserkennung.
- Gesperrte Geräte werden **beim Öffnen einer Seite und bei jeder Anfrage an die Verwaltung** (`/_zugang/…`) geprüft,
  nicht bei jeder einzelnen Datei.
  - Eine schon offene App läuft bis zum nächsten Neuladen weiter.
  - Ein gesperrtes Hauptgerät kann also auch keine neuen Freigaben mehr erzeugen (seit 13.12.2026; vorher war das
    über die Verwaltung noch möglich).
  - Ein Abruf ohne Seitenaufruf (z. B. `curl` ohne `Accept: text/html`) bekommt nach dem Sperren weiter Dateien – das ist so gewollt,
    die App selbst öffnet sich nicht mehr.
- Nach dem Einlösen leitet die Seite nur auf eigene Pfade weiter (auch ein Aufruf wie `//andere-seite.de/?freigabe=…` bleibt auf DartKamm).
- Ohne Schlüssel (Variable fehlt) liefert die Seite **nichts** aus („Vorübergehend nicht verfügbar“, 503). Bei einem Fehler bleibt also alles zu.
- Wer einen echten, aber abgelaufenen oder schon benutzten Link öffnet, bekommt einen Hinweis („abgelaufen“, „schon benutzt“).
  Wer `/freigabe` aufruft oder dort ein falsches Passwort eingibt, sieht, dass es hier eine Freigabe gibt, aber weder Namen noch Inhalt.
- **Offen bleibt nur `robots.txt`** (verbietet Suchmaschinen alles; enthält keinen Namen).
  - Auch App-Symbole, `manifest.webmanifest`, `favicon.ico` und das Userscript (`/bridge/…`) gibt es nur mit Freigabe.
    Ohne Freigabe antworten sie mit 404, aber ohne Sperr-Kopfzeile: Browser holen manche dieser Dateien ohne Cookie,
    und das soll auf einem freigegebenen Gerät nicht die Offline-Kopie löschen.
  - Das Manifest wird mit `crossorigin="use-credentials"` geladen, damit der Browser dabei das Zugangs-Cookie mitschickt.
  - Nicht auf einem echten iPad geprüft: Falls iOS das Symbol ohne Cookie holt, zeigt der Home-Bildschirm statt des
    DartKamm-Symbols ein Ersatzbild (z. B. ein Bildschirmfoto). Die App selbst funktioniert trotzdem.
- Wer die App einmal hatte, behält nach dem Sperren nur dann eine Offline-Kopie, wenn das Gerät nie wieder online geht.
- Die Online-Verbindungen zwischen Geräten (PeerJS) laufen über einen öffentlichen Vermittlungsserver. Der Zugangsschutz betrifft die **App selbst**, nicht diesen Server.
- Lokale Versionen (`npm start`, Tests) haben keinen Zugangsschutz. „Zugang & Freigaben“ zeigt dort „nicht aktiv“.

## Tests

- `test/zugang.test.js` (Unit-Tests) prüft die Logik:
  - ohne Freigabe 404 ohne App-Namen; Signatur und Fälschung, Ablauf, Einmal-Link, Zuschauer-Grenze
  - Link-Vorschauen, `HEAD` und Vorabladen lösen nichts ein
  - Manifest, Symbole und Userscript ohne Freigabe 404 (ohne Sperr-Kopfzeile)
  - Verwaltung: Rechte, Herkunfts-Prüfung, Sperren, Abmelden
  - Passwörter: Verteilung der Zeichen, einmal gültig, falsch, abgelaufen, fremder Schlüssel, Speicher gestört, nur Hauptgeräte dürfen erstellen
  - Hauptgeräte: kein Herabstufen, Aufstufen ohne zweiten Eintrag, begrenzte Zahl von Geräten je Link
  - gleitende Verlängerung, offene Weiterleitung, fehlender Schlüssel
- `test/e2e/zugang.cjs` prüft den ganzen Ablauf im Browser:
  - mit mehreren getrennten Browser-Profilen als „Geräte“, einschließlich Passwort erstellen, eintippen und einfügen
  - gegen einen lokalen Nachbau des Netlify-Rands (`test/e2e/zugang-server.mjs`)
- `scripts/zugang.mjs` ist gegen denselben Nachbau von Hand geprüft (Link → einlösen → App → auflisten → sperren → 404).
- **Nicht** mit echten iPhones/iPads getestet. Das gilt besonders für das Cookie-Verhalten der Home-Bildschirm-App.
