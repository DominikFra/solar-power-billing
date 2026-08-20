import { Injectable, signal } from '@angular/core';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from './firebase';

@Injectable({ providedIn: 'root' })
export class AuthService {
  /** undefined = Auth-Status noch unbekannt (App startet gerade). */
  readonly user = signal<User | null | undefined>(undefined);

  /** Ergebnis des Zugriffs-Checks pro Nutzer gecacht (uid → Promise). */
  private accessCheck: { uid: string; result: Promise<boolean> } | null = null;

  constructor() {
    onAuthStateChanged(auth, (u) => this.user.set(u));
  }

  /**
   * Prüft per Probe-Lesezugriff, ob der angemeldete Nutzer laut
   * firestore.rules Admin ist. Die Allowlist lebt NUR in den Rules –
   * im Client-Bundle stehen bewusst keine E-Mail-Adressen. Das gelesene
   * Dokument muss nicht existieren; entscheidend ist nur, ob die Rules
   * den Lesezugriff erlauben (sonst permission-denied).
   */
  hasAccess(): Promise<boolean> {
    const uid = this.user()?.uid;
    if (!uid) return Promise.resolve(false);
    if (this.accessCheck?.uid !== uid) {
      this.accessCheck = {
        uid,
        result: getDoc(doc(db, 'meta', 'zugriffstest')).then(
          () => true,
          () => false,
        ),
      };
    }
    return this.accessCheck.result;
  }

  async signInWithGoogle(): Promise<void> {
    await signInWithPopup(auth, new GoogleAuthProvider());
  }

  async signOut(): Promise<void> {
    await signOut(auth);
  }

  /** Wartet, bis Firebase den initialen Auth-Status geliefert hat. */
  ready(): Promise<void> {
    return new Promise((resolve) => {
      if (this.user() !== undefined) return resolve();
      const unsub = onAuthStateChanged(auth, () => {
        unsub();
        resolve();
      });
    });
  }
}
