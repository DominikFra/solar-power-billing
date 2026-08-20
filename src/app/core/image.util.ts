/**
 * Komprimiert ein Foto clientseitig, damit es als Data-URL in ein
 * Firestore-Dokument passt (Limit 1 MB). Skaliert auf max. 1600 px
 * Kantenlänge und reduziert die JPEG-Qualität, bis die Zielgröße
 * erreicht ist.
 */
export async function compressImage(file: File, maxBytes = 750_000): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const maxEdge = 1600;
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  for (const quality of [0.8, 0.65, 0.5, 0.35, 0.25]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= maxBytes) return dataUrl;
  }
  throw new Error('Bild konnte nicht ausreichend komprimiert werden.');
}

/** Base64-Teil einer Data-URL (für die Gemini-API). */
export function dataUrlToBase64(dataUrl: string): { mimeType: string; data: string } {
  const [header, data] = dataUrl.split(',');
  const mimeType = header.match(/data:(.*?);/)?.[1] ?? 'image/jpeg';
  return { mimeType, data };
}
