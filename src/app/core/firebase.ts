import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { firebaseConfig, recaptchaSiteKey } from './firebase.config';

export const firebaseApp = initializeApp(firebaseConfig);

// App Check schützt vor allem das Gemini-Kontingent (AI Logic): die
// Firebase-APIs akzeptieren dann nur Aufrufe echter Browser mit gültigem
// reCAPTCHA-Token, nicht jeden, der die (öffentliche) Config kennt.
// Lokal (ng serve) läuft stattdessen ein Debug-Token: beim ersten Start
// steht es in der Browser-Konsole und muss einmalig in der Firebase-Konsole
// unter App Check → Apps → Debug-Tokens freigeschaltet werden.
if (recaptchaSiteKey) {
  if (location.hostname === 'localhost') {
    (self as { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  }
  initializeAppCheck(firebaseApp, {
    provider: new ReCaptchaV3Provider(recaptchaSiteKey),
    isTokenAutoRefreshEnabled: true,
  });
}

export const auth = getAuth(firebaseApp);
export const db = getFirestore(firebaseApp);
