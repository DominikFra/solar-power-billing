import { Routes } from '@angular/router';
import { adminGuard } from './core/auth.guard';

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login.page').then((m) => m.LoginPage),
  },
  {
    path: '',
    canActivate: [adminGuard],
    children: [
      {
        path: '',
        loadComponent: () => import('./pages/dashboard/dashboard.page').then((m) => m.DashboardPage),
      },
      {
        path: 'ablesung',
        loadComponent: () => import('./pages/reading/reading.page').then((m) => m.ReadingPage),
      },
      {
        path: 'zaehler',
        loadComponent: () => import('./pages/meters/meters.page').then((m) => m.MetersPage),
      },
      {
        path: 'zaehler/:id',
        loadComponent: () =>
          import('./pages/meter-detail/meter-detail.page').then((m) => m.MeterDetailPage),
      },
      {
        path: 'vertraege',
        loadComponent: () => import('./pages/tenants/tenants.page').then((m) => m.TenantsPage),
      },
      {
        path: 'einstellungen',
        loadComponent: () => import('./pages/settings/settings.page').then((m) => m.SettingsPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
