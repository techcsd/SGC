import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { UserService } from '../services/user.service';

/**
 * ED F9 — oficina de agentes de Inventario: solo roles elevados de inventario (espejo de
 * `sgc.es_inventario_elevado()`, que es la fuente de verdad en RLS). Defensa en profundidad.
 */
export const inventarioElevadoGuard: CanActivateFn = () => {
  const userService = inject(UserService);
  const router = inject(Router);
  return userService.esInventarioElevado() ? true : router.createUrlTree(['/403']);
};
