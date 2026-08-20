import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { StoreService } from './store.service';

export const adminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const store = inject(StoreService);
  const router = inject(Router);

  await auth.ready();
  if (auth.user() && (await auth.hasAccess())) {
    store.start();
    return true;
  }
  return router.createUrlTree(['/login']);
};
