import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth.service';

@Component({
  selector: 'app-login',
  template: `
    <div class="login-wrap">
      <div class="card login-card">
        <div class="sun">☀️</div>
        <h1>Solarstrom-Abrechnung</h1>
        <p class="muted">Mieterstrom, Netzbezug und Einspeisung im Blick.</p>

        @if (error()) {
          <div class="error-box">{{ error() }}</div>
        }

        <button class="btn" (click)="signIn()" [disabled]="busy()">
          Mit Google anmelden
        </button>
      </div>
    </div>
  `,
  styles: `
    .login-wrap {
      display: flex;
      justify-content: center;
      padding-top: 15vh;
    }
    .login-card {
      max-width: 360px;
      text-align: center;
      padding: 2rem;
    }
    .sun {
      font-size: 3rem;
    }
    .btn {
      margin-top: 1.5rem;
    }
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected async signIn(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.signInWithGoogle();
      if (await this.auth.hasAccess()) {
        this.router.navigate(['/']);
      } else {
        this.error.set(
          `${this.auth.user()?.email} ist nicht als Administrator freigeschaltet ` +
            '(Allowlist in firestore.rules).',
        );
        await this.auth.signOut();
      }
    } catch (e) {
      this.error.set(`Anmeldung fehlgeschlagen: ${(e as Error).message}`);
    } finally {
      this.busy.set(false);
    }
  }
}
