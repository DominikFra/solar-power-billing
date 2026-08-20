# ☀️ Solarstrom-Abrechnung

Webanwendung zur Abrechnung von Mieterstrom in einem Mehrfamilienhaus mit
PV-Anlage: Zählerstände per Foto erfassen (automatische Erkennung von
Zählernummer und Zählerstand), Monatsverbräuche hochrechnen, Einnahmen aus
Mieterstrom und Einspeisung sowie Kosten des Netzbezugs auswerten,
Abschlagszahlungen und Salden je Mieter verfolgen.

**Stack:** Angular (TypeScript) · Firebase (Auth, Firestore, Hosting, AI Logic/Gemini) ·
läuft komplett im kostenlosen **Spark-Plan** (Fotos werden komprimiert in
Firestore gespeichert, kein Cloud Storage nötig).

Details zur Architektur: [ARCHITECTURE.md](ARCHITECTURE.md)

## Einrichtung (einmalig, ~15 Minuten)

### 1. Firebase-Projekt anlegen

1. [console.firebase.google.com](https://console.firebase.google.com) → **Projekt hinzufügen**
   (z. B. `solarstrom-abrechnung`). Google Analytics kann aus bleiben.
2. **Build → Authentication → Get started → Sign-in method → Google** aktivieren.
3. **Build → Firestore Database → Create database** (Standort `europe-west3` = Frankfurt),
   im **Production mode** starten.
4. **Build → Firebase AI Logic → Get started** und die **Gemini Developer API**
   aktivieren (kostenloses Kontingent, kein Blaze-Plan nötig).
5. Projektübersicht → **Web-App hinzufügen** (`</>`-Symbol). Die angezeigte
   `firebaseConfig` kopieren.

### 2. Konfiguration eintragen

Die echten Konfigurationsdateien sind gitignored; im Repo liegen nur Vorlagen.
Die Vorlagen kopieren und füllen:

- `src/app/core/firebase.config.example.ts` → `src/app/core/firebase.config.ts`:
  die kopierte `firebaseConfig` einfügen.
- `firestore.rules.example` → `firestore.rules`: deine private Google-Adresse
  in der Liste bei `isAdmin()` eintragen. Die Rules sind die **einzige**
  Stelle der Admin-Allowlist – der Client prüft den Zugriff zur Laufzeit per
  Probe-Lesezugriff, im JS-Bundle stehen keine Adressen.
- `.firebaserc.example` → `.firebaserc`: Projekt-ID eintragen.

### 3. Deployen

```bash
npm install
npm run build
npx firebase-tools login
npx firebase-tools deploy          # Hosting + Firestore-Rules
```

Die App ist danach unter `https://DEIN-PROJEKT.web.app` erreichbar –
auf dem Handy „Zum Startbildschirm hinzufügen“, dann fühlt sie sich wie eine App an.

### 4. App Check einrichten (empfohlen)

Die Firebase-Config im JS-Bundle ist öffentlich – ohne App Check könnte jeder
damit das kostenlose Gemini-Kontingent (AI Logic) des Projekts verbrauchen.
App Check lässt nur Aufrufe echter Browser mit gültigem reCAPTCHA-Token zu:

1. Auf [google.com/recaptcha/admin](https://www.google.com/recaptcha/admin)
   einen **reCAPTCHA v3**-Schlüssel für die Hosting-Domains anlegen
   (`DEIN-PROJEKT.web.app`, `DEIN-PROJEKT.firebaseapp.com`).
2. Firebase-Konsole → **App Check** → Web-App registrieren, Provider
   „reCAPTCHA v3“, dort den **Geheimschlüssel** eintragen.
3. Den **Websiteschlüssel** (Site Key) in `src/app/core/firebase.config.ts`
   bei `recaptchaSiteKey` eintragen, neu bauen und deployen.
4. Lokal testen: `ng serve` nutzt automatisch ein Debug-Token – es steht beim
   ersten Start in der Browser-Konsole und wird in der Firebase-Konsole unter
   **App Check → Apps → Debug-Tokens** freigeschaltet.
5. Erst wenn 3.–4. funktionieren: in der Firebase-Konsole unter App Check die
   **Erzwingung** (Enforcement) für **AI Logic** aktivieren — optional auch
   für Firestore und Authentication.

### 5. Erste Schritte in der App

1. Mit Google anmelden.
2. **Einstellungen → Stammdaten jetzt anlegen** – legt die 6 Kellerzähler, den
   Summenzähler (Bezug 1.8.0 / Einspeisung 2.8.0) und die Mieterstromverträge an.
3. Bei jedem Zähler einmal die **Zählernummer** eintragen (Zähler → Bearbeiten) –
   danach ordnet die Foto-Erkennung neue Ablesungen automatisch zu.
4. Bei den Mietern die **Abschläge** (€/Monat) hinterlegen.
5. Erste **Ablesung** aller Zähler erfassen. Ab der zweiten Ablesung gibt es
   Monatsverbräuche und Hochrechnungen.

## Entwicklung

```bash
npm start          # Dev-Server auf http://localhost:4200
npm test           # Unit-Tests (Abrechnungslogik)
npm run build      # Produktions-Build
```

## Wie gerechnet wird

- Zählerstände werden **linear interpoliert**: Der Stand am Monatsersten wird aus
  den umliegenden Ablesungen berechnet, daraus ergibt sich der Monatsverbrauch.
- Liegt ein Monatsende außerhalb des abgelesenen Zeitraums, wird mit der letzten
  bekannten Steigung **hochgerechnet** – solche Werte sind mit ≈ markiert und
  präzisieren sich automatisch mit der nächsten Ablesung.
- Mieterstrom: Grundgebühr + Verbrauch × Arbeitspreis, ab Vertragsbeginn
  (bei Vertragsbeginn mitten im Monat anteilig nach Tagen).
- Saldo je Mieter: erfasste Zahlungen − Forderungen. Positiv = Guthaben des
  Mieters (Rückzahlung), negativ = Nachforderung.
