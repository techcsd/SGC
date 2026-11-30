import { ApplicationRef, ComponentRef, EnvironmentInjector, Injectable, createComponent, inject } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs';
import { SaludoAnimado } from '../ui/saludo-animado/saludo-animado';
import { esDashboard, varianteParaRuta } from '../motion/cabecera-animada';

const CLASE_H1 = 'con-cabecera-anim';
const MAX_ESPERA_H1_MS = 4000;

/**
 * EC5 — pone la animación del módulo junto al primer `<h1>` de la pantalla, sin editar ninguna de las ~200 plantillas.
 * Al terminar cada navegación resuelve la variante por ruta (`varianteParaRuta`, un solo mapa) y la inserta a la izquierda del
 * título (posicionada, sin alterar el flujo del `<h1>`). Si la pantalla cambia su título después (carga perezosa), un
 * MutationObserver la vuelve a colocar. El Dashboard tiene su propia grúa de 72 px (no se inserta aquí).
 */
@Injectable({ providedIn: 'root' })
export class CabeceraAnimadaService {
  private router = inject(Router);
  private appRef = inject(ApplicationRef);
  private injector = inject(EnvironmentInjector);

  private ref: ComponentRef<SaludoAnimado> | null = null;
  private host: HTMLElement | null = null;
  private h1: HTMLElement | null = null;
  private observer: MutationObserver | null = null;
  private limite: ReturnType<typeof setTimeout> | null = null;
  private pendiente = false;
  private iniciado = false;

  /** Engancha la navegación (el shell lo llama una vez). */
  iniciar(): void {
    if (this.iniciado) return;
    this.iniciado = true;
    this.router.events.pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd)).subscribe((e) => this.alNavegar(e.urlAfterRedirects));
    // El shell se monta DESPUÉS de la primera navegación (recarga o enlace directo): se coloca también para la ruta actual.
    this.alNavegar(this.router.url);
  }

  private alNavegar(url: string): void {
    this.quitar();
    if (esDashboard(url)) return;
    const variante = varianteParaRuta(url);
    const main = document.getElementById('main-content');
    if (!main) return;
    this.reubicar(main, variante);
    // La pantalla puede pintar su título más tarde (lazy, datos): se vigila el contenido un rato y se recoloca si el título se rehace.
    this.observer = new MutationObserver(() => {
      if (this.pendiente) return;
      this.pendiente = true;
      window.requestAnimationFrame(() => this.reubicar(main, variante));
    });
    this.observer.observe(main, { childList: true, subtree: true });
    this.limite = setTimeout(() => { if (this.host?.isConnected) this.observer?.disconnect(); }, MAX_ESPERA_H1_MS);
  }

  /** Coloca la animación junto al primer h1 si aún no está (o si el h1 se rehízo). */
  private reubicar(main: HTMLElement, variante: ReturnType<typeof varianteParaRuta>): void {
    this.pendiente = false;
    if (this.host?.isConnected) return;
    const h1 = main.querySelector<HTMLElement>('h1');
    if (h1) this.colocar(h1, variante);
  }

  private colocar(h1: HTMLElement, variante: ReturnType<typeof varianteParaRuta>): void {
    this.destruirRef();
    const host = document.createElement('span');
    host.className = 'cabecera-anim';
    h1.classList.add(CLASE_H1);
    h1.prepend(host);
    const ref = createComponent(SaludoAnimado, { environmentInjector: this.injector, hostElement: host });
    ref.setInput('variante', variante);
    ref.setInput('tamano', 40);
    this.appRef.attachView(ref.hostView);
    ref.changeDetectorRef.detectChanges();
    this.ref = ref;
    this.host = host;
    this.h1 = h1;
  }

  private destruirRef(): void {
    if (this.ref) { this.appRef.detachView(this.ref.hostView); this.ref.destroy(); this.ref = null; }
    this.host?.remove();
    this.h1?.classList.remove(CLASE_H1);
    this.host = null;
    this.h1 = null;
  }

  private quitar(): void {
    this.observer?.disconnect();
    this.observer = null;
    if (this.limite) { clearTimeout(this.limite); this.limite = null; }
    this.destruirRef();
  }
}
