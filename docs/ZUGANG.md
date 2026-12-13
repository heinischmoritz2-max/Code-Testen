# Zugangsschutz: DartKamm nur für freigegebene Geräte

Die veröffentlichte App (dartkamm.netlify.app) ist **privat**. Wer nur die Adresse kennt, sieht eine Sperrseite.
Hinein kommt nur ein Gerät, das einen **Freigabe-Link** vom Besitzer geöffnet hat.

## So funktioniert es

1. Du (Verwalter) erstellst in der App einen Freigabe-Link: **Einstellungen (⚙︎) → 🔒 Zugang & Freigaben**.
2. Du schickst den Link an das Gerät, z. B. per Nachricht, AirDrop oder als QR-Code.
3. Wer den Link öffnet, bekommt ein Zugangs-Cookie für **dieses eine Gerät**. Ab dann öffnet sich die App ganz normal.
   - Die Freigabe verlängert sich bei jeder Benutzung (ohne Benutzung endet sie nach 400 Tagen).
4. Jede Anfrage wird bei Netlify geprüft, bevor etwas ausgeliefert wird: die Seite und jede Programmdatei.
   - Das übernimmt die Edge Function `netlify/edge-functions/zugang.js` mit der Logik aus `netlify/zugang/core.js`.
   - Ohne Freigabe kommt kein Code der App auf das Gerät.

## Arten von Freigaben

| Art | Link gilt | Zugang danach | Darf |
|---|---|---|---|
| **Gerät** | **einmal**, 7 Tage lang einlösbar | dauerhaft (verlängert sich) | die App benutzen |
| **Zuschauer** | mehrfach, 24 Stunden | bis der Link abläuft | nur die Zuschaueransicht (`?watch=…`) |
| **Verwalter** | einmal, 7 Tage lang einlösbar | dauerhaft | zusätzlich Geräte freigeben und sperren |
| **Hauptschlüssel** | mehrfach, ohne Ablauf | dauerhaft | wie Verwalter |

- **Geräte-Links gelten einmal.** Leitet jemand deinen Link weiter, nützt er nichts mehr, wenn er schon benutzt wurde.
  Der Zweite sieht „Freigabe-Link schon benutzt“.
- **Hauptschlüssel:** Den ersten Verwalter-Link bekommst du einmalig von der Einrichtung.
  - Er ist dein Ersatzschlüssel, falls du dich aussperrst. Bewahre ihn privat auf, z. B. in deinem Passwort-Manager.
  - Gib ihn nie weiter.

## Praktische Abläufe

- **iPhone als Zusatzkamera:** In der Spielansicht unter „Zusatzkamera koppeln“ auf **„iPhone noch nicht freigegeben? Freigabe-QR zeigen“** tippen.
  - Der QR-Code enthält dann die Freigabe und den Kopplungscode zugleich.
  - Einmal scannen genügt: Das iPhone ist freigegeben und koppelt sich.
- **Zuschauer:** Im Online-Bereich „Zuschauer-Link erstellen“. Auf dem Verwalter-Gerät enthält der Link die Zuschauer-Freigabe schon (24 Stunden, mehrfach).
- **Gerät sperren:** Zugang & Freigaben → Freigegebene Geräte → **Sperren**.
  - Beim nächsten Öffnen sieht das Gerät „Freigabe widerrufen“.
  - Der Service Worker löscht dabei die gespeicherte Offline-Kopie der App auf dem Gerät.
- **Gerät abmelden:** Zugang & Freigaben → „Dieses Gerät abmelden“.
- **Alle auf einmal aussperren** (z. B. wenn der Hauptschlüssel in falsche Hände geraten ist):
  1. Bei Netlify unter *Project configuration → Environment variables* den Wert von `DARTKAMM_ZUGANG_SECRET` durch einen neuen, langen Zufallswert ersetzen.
  2. Neu veröffentlichen.
  3. Danach ist jede Freigabe ungültig, auch deine. Einen neuen Hauptschlüssel-Link erzeugst du lokal:
     ```bash
     DARTKAMM_ZUGANG_SECRET='…neuer Wert…' node -e "import('./netlify/zugang/core.js').then(async (z) => { const { token } = await z.makeInvite({ role: 'admin', name: 'Verwalter (Hauptschlüssel)', multi: true }, process.env.DARTKAMM_ZUGANG_SECRET); console.log('https://dartkamm.netlify.app/?freigabe=' + token); })"
     ```

## Wenn sich eine Seite „nicht freigegeben“ zeigt, obwohl das Gerät freigegeben ist

- **Home-Bildschirm-App auf iPhone/iPad:** iOS kann der Home-Bildschirm-App einen **eigenen Cookie-Speicher** geben, getrennt von Safari.
  - Dann ist das Gerät in Safari freigegeben, in der Home-Bildschirm-App aber nicht.
  - Abhilfe: In der Home-Bildschirm-App den Freigabe-Link in das Feld der Sperrseite einfügen und „Freigeben“ tippen.
  - Für einen einmaligen Geräte-Link geht das nur, solange er noch nicht benutzt ist. Sonst einen neuen Link erstellen.
- **Website-Daten gelöscht / privates Surfen:** Das Cookie ist dann weg. Es braucht einen neuen Freigabe-Link.

## Technik und Grenzen

- Links und Cookies sind mit **HMAC-SHA256** signiert. Der Schlüssel liegt nur als Umgebungsvariable `DARTKAMM_ZUGANG_SECRET` bei Netlify. Empfehlung: Sie unter *Project configuration → Environment variables* als „Contains secret values“ markieren.
  - Ohne ihn lassen sich keine gültigen Links oder Cookies bauen. Das ist geprüft in `test/zugang.test.js`.
- Cookie `__Host-dk_zugang`: `HttpOnly`, `Secure`, `SameSite=Lax`, nur für diese Seite. JavaScript der App kann es nicht lesen.
- Eingelöste Links und freigegebene Geräte stehen in **Netlify Blobs**, im Speicher `dartkamm-zugang`.
  - Daher weiß der Server, ob ein Einmal-Link schon benutzt wurde und welche Geräte gesperrt sind.
  - Gespeichert werden nur der Name, die Rolle, die Zeit und die Browserkennung.
- Gesperrte Geräte werden **beim Öffnen einer Seite** geprüft, nicht bei jeder einzelnen Datei.
  - Eine schon offene App läuft bis zum nächsten Neuladen weiter.
- Ohne Schlüssel (Variable fehlt) liefert die Seite **nichts** aus („Zugang nicht eingerichtet“). Bei einem Fehler bleibt also alles zu, statt offen.
- **Offen bleiben absichtlich:**
  - App-Symbol und `manifest.webmanifest`, damit „Zum Home-Bildschirm“ Name und Symbol zeigt.
  - `robots.txt`: Suchmaschinen sollen nichts aufnehmen.
  - `/bridge/*`: das Userscript für andere Seiten, ohne App-Inhalt.
- Wer die App einmal hatte, behält nach dem Sperren nur dann eine Offline-Kopie, wenn das Gerät nie wieder online geht.
- Die Online-Verbindungen zwischen Geräten (PeerJS) laufen über einen öffentlichen Vermittlungsserver. Der Zugangsschutz betrifft die **App selbst**, nicht diesen Server.
- Lokale Versionen (`npm start`, Tests) haben keinen Zugangsschutz. „Zugang & Freigaben“ zeigt dort „nicht aktiv“.

## Tests

- `test/zugang.test.js` (Unit-Tests) prüft die Logik:
  - Signatur und Fälschung, Ablauf, Einmal-Link, Zuschauer-Grenze
  - Verwaltung: Rechte, Herkunfts-Prüfung, Sperren, Abmelden
  - gleitende Verlängerung, offene Weiterleitung, fehlender Schlüssel
- `test/e2e/zugang.cjs` prüft den ganzen Ablauf im Browser:
  - mit mehreren getrennten Browser-Profilen als „Geräte“
  - gegen einen lokalen Nachbau des Netlify-Rands (`test/e2e/zugang-server.mjs`)
- **Nicht** mit echten iPhones/iPads getestet. Das gilt besonders für das Cookie-Verhalten der Home-Bildschirm-App.
