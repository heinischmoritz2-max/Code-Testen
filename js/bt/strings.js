// Bluetooth-Schicht: feste deutsche Texte (Status, Rollen, Funktionen, Meldungen).
//
// Die Statuswerte sind wörtlich vorgegeben und werden in Oberfläche und Tests genau so verwendet.

export const STATUS = Object.freeze({
  scanning: 'Suche nach Bluetooth-Geräten',
  found: 'Gerät gefunden',
  pairing: 'Kopplung erforderlich',
  connected: 'Verbunden',
  disconnected: 'Nicht verbunden',
  connecting: 'Verbindung wird hergestellt',
  lost: 'Verbindung verloren',
  unsupported: 'Nicht unterstützt',
  control: 'Kamerasteuerung verfügbar',
  videoSeparate: 'Videoverbindung separat erforderlich',
  noBattery: 'Batteriestand nicht verfügbar',
});

/** Verbindungszustände eines Geräts → Statustext */
export const CONN_TEXT = Object.freeze({
  found: STATUS.found,
  pairing: STATUS.pairing,
  connecting: STATUS.connecting,
  connected: STATUS.connected,
  disconnected: STATUS.disconnected,
  lost: STATUS.lost,
  unsupported: STATUS.unsupported,
});

/**
 * Rollen. „video“ ist nur wählbar, wenn ein Gerät nachweislich ein nutzbares Videobild über eine unterstützte
 * Verbindung liefert – Bluetooth selbst überträgt kein Video für die Dart-Erkennung.
 */
export const ROLES = Object.freeze({
  control: 'Kamerasteuerung',
  status: 'Kamerastatus',
  shutter: 'Fernauslöser / Aufnahme',
  button: 'Bluetooth-Taste / Fußpedal',
  sensor: 'Sensor / Metadaten',
  video: 'Videokamera',
});

/** Funktionen, die ein Gerät melden kann */
export const FEATURES = Object.freeze({
  shutter: 'Aufnahme starten/stoppen',
  highlight: 'Highlight setzen',
  sleep: 'Kamera schlafen legen',
  keepAlive: 'Verbindung wach halten',
  battery: 'Batteriestand',
  cameraStatus: 'Kamerastatus (Aufnahme, bereit)',
  deviceInfo: 'Modell und Firmware',
  keys: 'Tasten',
});

/** Aktionen, die Tasten/Fußpedale auslösen können */
export const PEDAL_ACTIONS = Object.freeze({
  next: 'Weiter (nächster Spieler)',
  undo: 'Rückgängig',
  commit: 'Aufnahme jetzt werten',
  recordToggle: 'Kamera-Aufnahme starten/stoppen',
  highlight: 'Highlight in der Kamera setzen',
});

export const MSG = Object.freeze({
  explainPermission: 'DartKamm fragt erst nach Bluetooth, wenn du ein Gerät suchst. Bluetooth steuert Kameras und Zubehör (Aufnahme, Status, Akku, Tasten) – das Videobild für die Dart-Erkennung kommt nie über Bluetooth, sondern über die Kamera dieses Geräts, eine Zusatzkamera, USB oder WLAN.',
  noWebBluetooth: 'Dieser Browser bietet kein Bluetooth für Webseiten an (Safari auf iPad und iPhone gehört dazu). Kameras über Bluetooth zu steuern ist hier nicht möglich. Bluetooth-Tasten und Fußpedale funktionieren trotzdem: in den iPad-Einstellungen unter „Bluetooth“ koppeln und unten zuordnen.',
  adapterOff: 'Bluetooth ist ausgeschaltet oder nicht vorhanden. Bitte in den Geräteeinstellungen einschalten.',
  cancelled: 'Suche abgebrochen – kein Gerät ausgewählt.',
  denied: 'Bluetooth-Zugriff wurde nicht erlaubt. Die Dart-Erkennung läuft unabhängig davon weiter.',
  pairingHintGoPro: 'Kopplung erforderlich: Die GoPro in den Kopplungsmodus bringen (je nach Modell z. B. „Einstellungen → Verbindungen → Gerät verbinden → GoPro Quik“) und danach erneut verbinden.',
  pairingHint: 'Kopplung erforderlich: Gerät in den Kopplungsmodus bringen und erneut verbinden.',
  notConnected: 'Nicht verbunden – Befehl wurde nicht gesendet.',
  lostDuring: 'Verbindung verloren – der Befehl ist unbestätigt und wird nicht automatisch wiederholt.',
  timeout: 'Keine Antwort vom Gerät – Befehl unbestätigt.',
  duplicate: 'Befehl wurde bereits ausgeführt (gleiche Befehls-ID).',
  videoRoleBlocked: 'Videokamera nur mit echter Videoverbindung: Dieses Gerät liefert über Bluetooth kein Videobild. Videoverbindung separat erforderlich.',
  hidPairing: 'Tasten und Fußpedale werden in den Systemeinstellungen (iPad: Einstellungen → Bluetooth) gekoppelt. Sie arbeiten dort wie eine Tastatur – die App sieht nur die Tastendrücke.',
});
