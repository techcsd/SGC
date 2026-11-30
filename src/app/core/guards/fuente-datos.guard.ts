import { inject } from '@angular/core';
import { CanMatchFn } from '@angular/router';
import { DominioFuente, Fuente, FuenteDatosService } from '../../../shared/services/fuente-datos.service';

/**
 * Selector de pantalla por fuente: la ruta hermana cuyo `fuente` coincide con la del dominio es la
 * que se carga. Se declaran dos entradas con el mismo `path` (la de Odoo primero, la de SGC como
 * respaldo): cambiar de fuente es un UPDATE en sgc.odoo_fuente_dominio, sin tocar ninguna pantalla.
 */
export const fuenteMatch = (dominio: DominioFuente, fuente: Fuente): CanMatchFn => async () => {
  const svc = inject(FuenteDatosService);
  await svc.cargar();
  return svc.fuente(dominio) === fuente;
};
