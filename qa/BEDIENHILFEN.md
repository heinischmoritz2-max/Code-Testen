# Bedienhilfen (Barrierefreiheit), geprüft am 24.12.2026

Maßstab: WCAG 2.1, Stufen A und AA. Geprüft mit `test/e2e/bedienhilfen.cjs` (axe-core 4.14) in 59 Ansichten und Dialogen, dazu
Tastatur, Fokus und Bildschirmvorleser-Texte. Eine automatische Prüfung findet nur einen Teil der Probleme.
**VoiceOver am echten iPad oder iPhone wurde nicht getestet.**

## Gefunden und behoben

| Nr | Fund | Lösung |
|---|---|---|
| A-01 | Vergrößern mit zwei Fingern war gesperrt | wieder erlaubt; Doppeltippen zoomt weiterhin nicht |
| A-02 | Graue Texte und grüne Knöpfe hatten zu wenig Kontrast | Farben angepasst (mindestens 4,5 : 1) |
| A-03 | iPhone zoomt beim Antippen kleiner Eingabefelder von selbst | Felder haben mindestens 16 px Schrift |
| A-04 | Meldungen am unteren Rand wurden nicht vorgelesen | als Statusmeldung gekennzeichnet |
| A-05 | Knöpfe wurden anders vorgelesen als beschriftet („50“, „0“, Modus-Knopf) | Beschriftung und Vorlesetext stimmen überein |
| A-06 | Tabellen ohne Überschrift bei leeren Spalten, Rollbereiche nicht mit der Tastatur erreichbar | ergänzt |
| A-07 | Startseite ohne gekennzeichneten Hauptbereich | ergänzt |

Lighthouse „Bedienhilfen“ auf der veröffentlichten Seite: vorher 84 von 100, nachher siehe [LEISTUNG.md](LEISTUNG.md).

## Bewusste Ausnahmen

| Stelle | Warum |
|---|---|
| Letzte zwei Runden neben dem Rest sind blass | ausdrücklich so gewünscht; die Werte stehen zusätzlich im Verlauf |
| Geschlossene Cricket-Felder sind gedimmt | zeigt „erledigt“; der Stand steht auch als Text dabei |

## Ergebnis

- 59 Ansichten ohne weiteren Verstoß.
- Tastatur: Tastenfeld, „Rückgängig“ und „Weiter“ erreichbar, Auswahl immer sichtbar umrandet, Dialoge halten den Fokus und
  schließen mit Escape.
- „Bewegung reduzieren“ wird beachtet.
- Offen: VoiceOver am Gerät, sehr große Systemschrift (Dynamic Type), Sprachsteuerung.
