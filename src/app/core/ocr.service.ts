import { Injectable } from '@angular/core';
import { GoogleAIBackend, Schema, getAI, getGenerativeModel } from 'firebase/ai';
import { firebaseApp } from './firebase';
import { dataUrlToBase64 } from './image.util';

export interface OcrResult {
  meterNumber: string | null;
  /**
   * Zählerstand in kWh inklusive Nachkommastellen (oft rot oder umrandet).
   * Wichtig bei Wandlerzählern: eine Anzeige-Nachkommastelle entspricht dort
   * einem Vielfachen des Faktors (Summenzähler ×50 → 0,1 = 5 kWh).
   */
  value: number | null;
  /** Bei Zweirichtungszählern: angezeigtes OBIS-Register, z. B. "1.8.0". */
  register: string | null;
  confidence: 'high' | 'medium' | 'low';
}

/**
 * Zählerstand-Erkennung über Firebase AI Logic (Gemini).
 * Läuft komplett clientseitig gegen die Gemini Developer API –
 * im kostenlosen Kontingent enthalten, kein eigener Server nötig.
 */
@Injectable({ providedIn: 'root' })
export class OcrService {
  private readonly model = getGenerativeModel(getAI(firebaseApp, { backend: new GoogleAIBackend() }), {
    model: 'gemini-3.6-flash',
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: Schema.object({
        properties: {
          meterNumber: Schema.string({ nullable: true }),
          value: Schema.number({ nullable: true }),
          register: Schema.string({ nullable: true }),
          confidence: Schema.enumString({ enum: ['high', 'medium', 'low'] }),
        },
      }),
    },
  });

  async recognize(imageDataUrl: string): Promise<OcrResult> {
    const { mimeType, data } = dataUrlToBase64(imageDataUrl);
    const result = await this.model.generateContent([
      { inlineData: { mimeType, data } },
      {
        text: [
          'Auf dem Foto ist ein deutscher Stromzähler zu sehen.',
          'Lies ab und gib JSON zurück:',
          '- meterNumber: die aufgedruckte Zählernummer (Eigentums-/Gerätenummer, oft neben einem Barcode).',
          '- value: der Zählerstand in kWh als Dezimalzahl. Nachkommastellen (oft rot, umrandet oder hinter einem Komma/Punkt) mitlesen, z. B. "12345,6" als 12345.6.',
          '- register: falls ein OBIS-Kennzahl-Register angezeigt wird (z. B. "1.8.0" für Bezug, "2.8.0" für Einspeisung), sonst null.',
          '- confidence: wie sicher du bei value bist (high/medium/low).',
          'Wenn etwas nicht lesbar ist, setze das Feld auf null.',
        ].join('\n'),
      },
    ]);

    const parsed = JSON.parse(result.response.text()) as Partial<OcrResult>;
    return {
      meterNumber: parsed.meterNumber ?? null,
      value: typeof parsed.value === 'number' ? parsed.value : null,
      register: parsed.register ?? null,
      confidence: parsed.confidence ?? 'low',
    };
  }
}
