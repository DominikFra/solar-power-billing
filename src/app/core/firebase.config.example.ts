/**
 * Vorlage für die Firebase-Konfiguration.
 *
 * Diese Datei nach `firebase.config.ts` kopieren und mit den echten Werten
 * aus der Firebase-Konsole füllen. `firebase.config.ts` ist gitignored,
 * damit Projekt-Daten nicht im (öffentlichen) Repo landen.
 *
 * Hinweis: apiKey & Co. sind keine Geheimnisse im engeren Sinn (sie stecken
 * ohnehin im ausgelieferten JS-Bundle) – der Zugriffsschutz passiert über
 * die Firestore Security Rules (firestore.rules). Dort lebt auch die
 * Admin-Allowlist; im Client stehen bewusst keine E-Mail-Adressen.
 */
export const firebaseConfig = {
  apiKey: 'AIza...',
  authDomain: '<projekt-id>.firebaseapp.com',
  projectId: '<projekt-id>',
  storageBucket: '<projekt-id>.firebasestorage.app',
  messagingSenderId: '...',
  appId: '1:...:web:...',
};

/**
 * reCAPTCHA-v3-Site-Key für Firebase App Check (schützt das
 * Gemini-Kontingent der AI Logic API vor fremder Nutzung).
 * Leer lassen, bis App Check in der Firebase-Konsole eingerichtet ist –
 * dann wird App Check im Client übersprungen. Einrichtung: siehe README.
 */
export const recaptchaSiteKey = '';
