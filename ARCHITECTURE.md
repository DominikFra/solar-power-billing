# Architektur

## Überblick

Die App ist bewusst **serverlos und ohne eigenes Backend** gebaut: eine
Angular-Single-Page-App spricht direkt mit Firebase. Bei einem einzelnen
Administrator und einer Handvoll Ablesungen pro Monat wäre jede eigene
API-Schicht Overhead – der Zugriffsschutz liegt in den Firestore Security
Rules, die Abrechnungslogik als reine, getestete TypeScript-Funktionen im
Client.

```mermaid
flowchart LR
    subgraph Client["Angular SPA (Handy/Desktop)"]
        UI[Seiten] --> Store[StoreService<br/>Signals + onSnapshot]
        UI --> Billing[billing.ts<br/>reine Rechenlogik]
        UI --> OCR[OcrService]
        UI --> IMG[image.util<br/>Foto-Kompression]
    end

    Store <-->|Live-Sync| FS[(Cloud Firestore)]
    Auth[AuthService] <--> GAuth[Firebase Auth<br/>Google Sign-In]
    OCR --> AI[Firebase AI Logic<br/>Gemini Flash (Modell-ID in ocr.service.ts)]
    Hosting[Firebase Hosting] --> Client
```

## Warum diese Entscheidungen

| Entscheidung | Begründung |
| --- | --- |
| **Kein eigenes Backend** | 1 Nutzer, wenige Schreibvorgänge. Firestore Rules + Client-Logik reichen; nichts zu warten, nichts zu bezahlen. |
| **Fotos in Firestore statt Cloud Storage** | Cloud Storage erfordert für neue Projekte den Blaze-Plan (Kreditkarte). Komprimiert (≤ 750 KB, JPEG) passt jedes Foto in ein Firestore-Dokument (Limit 1 MB) → die App bleibt im kostenlosen Spark-Plan. Bei ~8 Fotos/Monat ≈ 30 MB/Jahr, weit unter dem 1-GB-Freikontingent. Umstieg auf Cloud Storage später jederzeit möglich (nur `saveReading`/`loadImage` betroffen). |
| **OCR clientseitig über Firebase AI Logic (Gemini)** | Kein Server, kein API-Key im Code (Firebase vermittelt), kostenloses Kontingent. Der erkannte Wert wird immer vom Nutzer bestätigt – OCR ist Komfort, nicht Wahrheit. |
| **Abrechnung als reine Funktionen (`billing.ts`)** | Interpolation, Hochrechnung, Tarife, Salden sind das fachliche Herz → ohne Angular/Firebase-Abhängigkeit, vollständig unit-getestet. |
| **Interpolation statt fester Ablesetermine** | Abgelesen wird „hin und wieder“. Monatswerte entstehen durch lineare Interpolation der Zählerstände auf Monatsgrenzen; außerhalb des Bereichs wird extrapoliert und als Hochrechnung (≈) markiert. |
| **Zweirichtungszähler als zwei Zähler** | Bezug (1.8.0) und Einspeisung (2.8.0) sind getrennte, monoton steigende Zählwerke – als zwei Meter-Dokumente bleibt die gesamte Logik einheitlich. Die Foto-Zuordnung unterscheidet per erkanntem OBIS-Register. |

## Datenmodell (Firestore)

```
meters/{id}         Zähler: name, meterNumber, kind, factor?, sortOrder, active
                    kind: landlord | common | tenant | grid_import | grid_export
                    factor = Wandlerfaktor (Summenzähler: 50, sonst 1)
tenants/{id}        Vertrag: unit, meterId, contractStart, contractEnd?
                    (letzter Vertragstag, fehlt bei laufenden), baseFeeMonthly,
                    pricePerKwh, monthlyAdvance. Gilt für alle Zähler-Arten:
                    Mieterstrom/Allgemeinstrom (Einnahme), Netzbezug auf
                    grid_import (Kosten-Vertrag: zahlt der Vermieter, im UI
                    deutlich markiert) und Einspeisevergütung auf grid_export.
                    Mieter-/Versorgerwechsel oder Preisänderung = alten Vertrag
                    beenden + Folgevertrag auf demselben Zähler; Monate werden
                    tagesgenau aufgeteilt. boni?: eingebettete Gutschriften
                    (Sofort-/Treue-Bonus: label, amount, dueDate?, paidDate?);
                    zählen ab Erfassung im Saldo, paidDate fehlt = "offen".
readings/{id}       Ablesung: meterId, date, value (kWh), displayedValue?, imageId?, note?
                    value ist IMMER der tatsächliche Stand (angezeigt × factor);
                    displayedValue dokumentiert den abgelesenen Anzeigewert
readingImages/{id}  Komprimiertes Foto als JPEG-Data-URL (eigene Collection,
                    damit Listen-Reads klein bleiben)
payments/{id}       Zahlung zu einem Vertrag: tenantId, date, amount
                    (bei Einnahme-Verträgen erhalten, bei Kosten-Verträgen gezahlt)
```

Zugriff: `firestore.rules` erlaubt Lesen/Schreiben nur für die eingetragenen
Admin-Google-Konten. Alle anderen (auch angemeldete Google-Nutzer) haben
keinerlei Zugriff.

## Ablauf „Ablesung per Foto“

1. Foto aufnehmen (`<input capture="environment">`).
2. Clientseitig auf ≤ 1600 px / ≤ 750 KB komprimieren (`image.util.ts`).
3. Gemini erkennt Zählernummer, Zählerstand und ggf. OBIS-Register
   (strukturierte JSON-Antwort per `responseSchema`).
4. Zähler wird über die Zählernummer vorausgewählt, Wert vorbefüllt,
   Plausibilitätsprüfung gegen die letzte Ablesung.
5. Nutzer bestätigt → Ablesung + Foto werden gespeichert.

## Projektstruktur

```
src/app/
  core/            Modelle, billing.ts (+ Tests), Firebase-Services, OCR, Seed
  pages/           login, dashboard, reading (Foto+OCR), meters,
                   meter-detail, tenants (= Seite „Verträge": Abrechnung,
                   Abschläge, Mieterwechsel), settings
firestore.rules    Zugriffsschutz (Admin-Allowlist; gitignored,
                   Vorlage: firestore.rules.example)
firebase.json      Hosting + Rules-Deploy
```
