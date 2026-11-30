import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, OnInit, inject, input, signal } from '@angular/core';
import { PreferenciasService } from '../../services/preferencias.service';
import { TamanoCabecera, VarianteCabecera } from '../../motion/cabecera-animada';

/**
 * EC5 — animación junto al saludo del Dashboard (grúa, 72 px) y al título de cada pantalla (variante del módulo, 40 px).
 * SVG inline portado del mock aprobado; solo transform/opacity. Queda quieta con «movimiento reducido» (SO o ajuste del
 * usuario), con la pestaña oculta y fuera de pantalla. Decorativa: `aria-hidden`, sin foco, sin texto alternativo.
 * Se apaga en Configuración › Apariencia › «Animaciones de cabecera».
 */
@Component({
  selector: 'app-saludo-animado',
  templateUrl: './saludo-animado.html',
  styleUrl: './saludo-animado.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    'aria-hidden': 'true',
    '[attr.data-variante]': 'variante()',
    '[class.sa--pausa]': 'pausada()',
    '[style.--sa-tam]': "tamano() + 'px'",
    '[hidden]': '!activa()',
  },
})
export class SaludoAnimado implements OnInit {
  private el = inject(ElementRef<HTMLElement>);
  private destroyRef = inject(DestroyRef);
  private prefs = inject(PreferenciasService);

  variante = input<VarianteCabecera>('grua');
  tamano = input<TamanoCabecera>(72);

  private pestanaOculta = signal(typeof document !== 'undefined' && document.hidden);
  private enPantalla = signal(true);
  pausada = () => this.pestanaOculta() || !this.enPantalla();
  /** Preferencia de la persona (por defecto encendida; mientras cargan las preferencias se muestra). */
  activa = () => this.prefs.prefs()?.animaciones_cabecera !== false;

  ngOnInit() {
    const vis = () => this.pestanaOculta.set(document.hidden);
    document.addEventListener('visibilitychange', vis);
    this.destroyRef.onDestroy(() => document.removeEventListener('visibilitychange', vis));
    if (typeof IntersectionObserver !== 'undefined') {
      const io = new IntersectionObserver((es) => this.enPantalla.set(es.some((e) => e.isIntersecting)));
      io.observe(this.el.nativeElement);
      this.destroyRef.onDestroy(() => io.disconnect());
    }
  }
}
