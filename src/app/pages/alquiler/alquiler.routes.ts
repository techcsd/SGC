import { Routes } from '@angular/router';

export const alquilerRoutes: Routes = [
  { path: '', loadComponent: () => import('./alquiler').then((m) => m.Alquiler) },
];
