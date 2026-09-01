# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm start                                        # Dev-Server auf http://localhost:4200
npm run build                                    # Produktions-Build nach dist/solarstrom-abrechnung
npm test                                         # Alle Unit-Tests (Vitest via ng test; im TTY Watch-Mode)
npx ng test --include src/app/core/billing.spec.ts   # Einzelne Test-Datei
npx ng test --filter '^valueAt'                  # Tests per Namens-Regex
npx firebase-tools deploy                        # Hosting + Firestore-Rules deployen
```

Sprache im Projekt ist Deutsch (UI-Texte, Doku, Commit-Messages, Kommentare).

## Architektur

Mieterstrom-Abrechnungs-App: Angular 22 SPA, die **ohne eigenes Backend** direkt mit
Firebase spricht (Auth mit Google, Firestore, AI Logic/Gemini, Hosting). Bewusste
Entscheidungen — nicht "reparieren", sie sind in ARCHITECTURE.md begründet:

- **Kein Cloud Storage:** Fotos werden clientseitig komprimiert (`core/image.util.ts`,
  ≤ 750 KB) und als Data-URL in der Collection `readingImages` gespeichert, damit die
  App im kostenlosen Spark-Plan bleibt (Firestore-Dokumentlimit 1 MB beachten).
- **OCR clientseitig:** `core/ocr.service.ts` schickt das Foto an Gemini Flash (Modell-ID in ocr.service.ts)
  (Firebase AI Logic, `responseSchema` erzwingt JSON) und erkennt Zählernummer,
  Zählerstand und OBIS-Register. Der Nutzer bestätigt immer; OCR ist nur Vorbefüllung.
- **Zweirichtungszähler = zwei Meter-Dokumente** (`grid_import` 1.8.0 / `grid_export`
  2.8.0 mit derselben Zählernummer); die Foto-Zuordnung unterscheidet per Register.
  Zählernummer und Wandlerfaktor werden über `updateMeterSettings` für beide synchron
  gehalten.
- **Wandlerfaktor-Invariante:** `Reading.value` ist IMMER der tatsächliche Stand
  (angezeigter Wert × `meter.factor`, Summenzähler ×50). Eingegeben/per OCR erkannt
  wird der angezeigte Wert; die Umrechnung passiert einmalig beim Speichern
  (`reading.page.ts`), `displayedValue` dokumentiert den Anzeigewert. `billing.ts`
  kennt keine Faktoren.
- **PWA mit Offline-Ablese-Queue:** `@angular/service-worker` (`ngsw-config.json`,
  nur im Prod-Build aktiv) cacht die App-Shell, damit die App ohne Empfang startet.
  Zählerfotos landen in einer IndexedDB-Warteschlange
  (`core/reading-queue.service.ts`); die Gemini-Erkennung läuft im Hintergrund und
  startet nach Offline-Phasen automatisch. Nach einem Deploy bietet ein Banner in
  `app.ts` den Reload auf die neue Version an.

### Schichten

- `src/app/core/billing.ts` — das fachliche Herz: reine Funktionen ohne Angular/
  Firebase-Import (Interpolation der Zählerstände auf Monatsgrenzen, Hochrechnung
  außerhalb des Ablesebereichs mit `extrapolated`-Flag, Vertragsforderungen anteilig
  nach Tagen, Salden). Alle Preise kommen aus Verträgen (`tenants`-Collection) —
  auch Netzbezug (Kosten-Vertrag auf `grid_import`, zahlt der Vermieter, im UI rot
  markiert) und Einspeisevergütung (`grid_export`); es gibt keine festen Tarife
  in den Settings. Änderungen hier immer mit Tests in `billing.spec.ts` abdecken;
  Datumsrechnung läuft absichtlich über UTC-Tageszahlen und ISO-Strings (`YYYY-MM-DD`,
  Monate als `YYYY-MM`), nie über lokale `Date`-Arithmetik.
- `src/app/core/store.service.ts` — einziger Firestore-Zugang: hält alle Collections
  als Signals über `onSnapshot` live; Seiten lesen nur Signals und rufen die
  Schreibmethoden auf. Wird erst nach Login durch den `adminGuard` gestartet.
- `src/app/pages/*` — Standalone-Komponenten, lazy geladen über `app.routes.ts`;
  Route-Parameter kommen per `withComponentInputBinding()` als `input()` an.

### Sicherheit / Konfiguration

Zugriffsschutz liegt ausschließlich in `firestore.rules` (E-Mail-Allowlist).
Die Rules sind die **einzige** Stelle der Allowlist: der Client prüft den
Zugriff per Probe-Lesezugriff (`AuthService.hasAccess()`, `getDoc` auf
`meta/zugriffstest`) statt über eine E-Mail-Liste im Bundle — keine Adressen
ins Client-Bundle zurückbringen. Firebase App Check (reCAPTCHA v3, Site-Key
in `firebase.config.ts`, leer = deaktiviert) schützt das Gemini-Kontingent;
Einrichtung siehe README.

Das Repo ist öffentlich, daher sind `firebase.config.ts`, `firestore.rules`
und `.firebaserc` **gitignored** (echte Projekt-Daten, Admin-Adressen); im
Repo liegen nur die Vorlagen `firebase.config.example.ts`,
`firestore.rules.example` und `.firebaserc.example`. Beim Aufsetzen die
Vorlagen kopieren und füllen — ohne echte Config schlägt der Login zur
Laufzeit fehl, Tests laufen trotzdem (der Build braucht `firebase.config.ts`).
Echte Namen (Mieter, Versorger) und private Adressen gehören nirgendwo in
eingecheckte Dateien — auch nicht in Seed-Daten, Tests oder UI-Texte.
`app.spec.ts` wurde bewusst entfernt, weil das Bootstrapping der
App-Komponente Firebase initialisieren würde.
