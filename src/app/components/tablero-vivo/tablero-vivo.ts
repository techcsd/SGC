import { ChangeDetectionStrategy, Component, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import {
  TableroVivoService, TableroVivo, ConduceAtrasado, UsoSinCerrar,
} from '../../../shared/services/tablero-vivo.service';
import { UserService } from '../../core/services/user.service';
import { CountUpDirective } from '../../../shared/motion/count-up.directive';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { etaMinutos } from '../../../shared/utils/geo.util';
import { formatearDuracion } from '../../../shared/utils/fecha.util';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { localeActual } from '../../../shared/i18n/locale.util';
import { DashboardSeccionesService } from '../../../shared/services/dashboard-secciones.service';
import { SeccionOcultar } from '../../../shared/ui/seccion-ocultar/seccion-ocultar';
import { FlotaMapa, PuntoFlota } from '../flota-mapa/flota-mapa';

/** DG3 — a partir de esta edad (min) la posición se pinta "sin señal" (mismo
 *  concepto que AV1 en Flota › Seguimiento, umbral propio de este tablero). */
const SIN_SENAL_MIN = 15;

/**
 * DB1 (Ronda DB) — «Hoy, en vivo» en el Inicio (mockup DB1): KPIs con count-up,
 * flujo de pedidos por etapa con feed de eventos que entra deslizándose, y la
 * flota sobre un mapa esquemático SVG propio (sin proveedor externo). Datos por
 * `tablero_vivo_resumen()` + Realtime (re-pide con debounce 2 s); si Realtime no
 * conecta, polling 30 s. Se suscribe SOLO con la pestaña visible, y con
 * `reduced-motion` todo aparece sin animar (CJ4, nivel mediano).
 */
@Component({
  selector: 'app-tablero-vivo',
  templateUrl: './tablero-vivo.html',
  styleUrl: './tablero-vivo.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, CountUpDirective, TranslatePipe, RouterLink, SeccionOcultar, FlotaMapa],
})
export class TableroVivoComponent implements OnDestroy {
  private service = inject(TableroVivoService);
  private user = inject(UserService);
  private i18n = inject(I18nService);
  secciones = inject(DashboardSeccionesService);

  datos = signal<TableroVivo | null>(null);
  error = signal('');
  enVivo = signal(false); // Realtime conectado (si no: polling 30 s)
  /** EC3 — hora de la última consulta (para los mensajes de «aún no hay movimiento» / «sin posición»). */
  private consultadoEn = signal<Date | null>(null);
  consultadoA = computed(() => this.formatoHora(this.consultadoEn()));
  /** EC3 — false si Google Maps no está disponible (sin key o el SDK falló): se muestra la retícula esquemática. */
  mapaDisponible = signal(true);
  private activo = false;

  // DG3 — detalle abrible (AT11) de "atrasados" y "usos sin cerrar".
  atrasadosAbierto = signal(false);
  atrasadosDetalle = signal<ConduceAtrasado[]>([]);
  cargandoAtrasados = signal(false);

  usosSinCerrarAbierto = signal(false);
  usosSinCerrarDetalle = signal<UsoSinCerrar[]>([]);
  cargandoUsosSinCerrar = signal(false);

  private debounceId: ReturnType<typeof setTimeout> | null = null;
  private pollId: ReturnType<typeof setInterval> | null = null;
  private visHandler = () => this.onVisibilidad();

  /** DB-14 — visible para inventario/flota/proyectos/direccion o admin. */
  puedeVer = computed(() =>
    this.user.hasRole('admin') || this.user.hasModulo('inventario') || this.user.hasModulo('flota')
    || this.user.hasModulo('proyectos') || this.user.hasModulo('direccion'));

  readonly ETAPAS: { key: keyof TableroVivo['flujo']; label: string }[] = [
    { key: 'solicitada', label: 'Solicitada' },
    { key: 'aprobada', label: 'Aprobada' },
    { key: 'despachada', label: 'Despachada' },
    { key: 'en_ruta', label: 'En ruta' },
    { key: 'entregada', label: 'Entregada' },
  ];

  /** DG3 — actividad de HOY únicamente. A propósito NO entran `flujo.en_ruta` ni
   *  `flujo.atrasados`: un conduce atascado de hace semanas no es "movimiento hoy"
   *  (por eso "atrasados" se muestra aparte, nunca mezclado con este mensaje). */
  hayMovimiento = computed(() => {
    const d = this.datos();
    if (!d) return false;
    const k = d.kpis;
    return (k.requisiciones_hoy + k.conduces_hoy + k.entregas_hoy + k.echadas_hoy
      + k.vehiculos_en_uso + k.bitacoras_hoy) > 0 || d.flota.length > 0;
  });

  /** Posiciones normalizadas al lienzo SVG (retícula esquemática de respaldo, sin proveedor). Una sola escala para ambos ejes
   *  (se conserva la forma); con 1 vehículo, o todos en el mismo punto, quedan centrados (antes se iban a la esquina). */
  flotaSvg = computed(() => {
    const flota = this.datos()?.flota ?? [];
    if (!flota.length) return [];
    const lats = flota.map((f) => f.lat);
    const lngs = flota.map((f) => f.lng);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
    const midLat = (minLat + maxLat) / 2, midLng = (minLng + maxLng) / 2;
    const escala = Math.max(maxLat - minLat, maxLng - minLng);
    return flota.map((f) => {
      const x = escala < 1e-5 ? 50 : 50 + ((f.lng - midLng) / escala) * 64;
      const y = escala < 1e-5 ? 35 : 35 - ((f.lat - midLat) / escala) * 40;
      return {
        ...f,
        x, y,
        // la etiqueta va hacia adentro: en la mitad derecha se escribe a la izquierda del punto (antes se cortaba en el borde)
        alaIzquierda: x > 56,
        etiqueta: f.alias || f.placa || '—',
        // DG3 — el backend ya solo manda posiciones de las últimas 12h; aquí solo
        // decidimos el estilo "sin señal" (>15 min), nunca un filtro adicional.
        sinSenal: f.edad_min > SIN_SENAL_MIN,
        etaMin: etaMinutos(
          { lat: f.lat, lng: f.lng },
          f.destino_lat != null && f.destino_lng != null ? { lat: f.destino_lat, lng: f.destino_lng } : null,
          f.velocidad_estim_kmh,
        ),
      };
    });
  });

  /** EC3 — puntos para el mapa real. */
  puntosMapa = computed<PuntoFlota[]>(() => this.flotaSvg().map((v) => ({
    id: v.vehiculo_id, etiqueta: v.etiqueta, lat: v.lat, lng: v.lng, sinSenal: v.sinSenal, edadMin: v.edad_min,
  })));

  /** EC3 — todos los vehículos con posición llevan más de 15 min sin reportar: se dice con minutos y hora. */
  todosSinSenal = computed(() => {
    const f = this.flotaSvg();
    return f.length > 0 && f.every((v) => v.sinSenal);
  });
  /** EJ1 — «5 h 33 min» en vez de «333 min». */
  duracion = formatearDuracion;
  minutosSinSenal = computed(() => Math.min(...this.flotaSvg().map((v) => v.edad_min)));
  ultimaPosicionA = computed(() => {
    const f = this.flotaSvg();
    if (!f.length) return '';
    const ultima = f.reduce((a, b) => (new Date(a.capturado_en) > new Date(b.capturado_en) ? a : b));
    return this.formatoHora(new Date(ultima.capturado_en));
  });

  constructor() {
    // EC2 — con «Hoy, en vivo» oculto NO corren Realtime, polling ni la carga del mapa (ahorro de red y de cuota de Google).
    effect(() => {
      const quiere = this.puedeVer() && this.secciones.esVisible('hoy_en_vivo');
      untracked(() => (quiere ? void this.activar() : this.desactivar()));
    });
  }

  private formatoHora(d: Date | null): string {
    if (!d || isNaN(d.getTime())) return '';
    try { return d.toLocaleTimeString(localeActual(this.i18n.idioma()), { hour: 'numeric', minute: '2-digit' }); } catch { return ''; }
  }

  private async activar() {
    if (this.activo) return;
    this.activo = true;
    await this.cargar();
    if (!this.activo) return; // se ocultó mientras cargaba
    document.addEventListener('visibilitychange', this.visHandler);
    this.conectar();
  }

  private desactivar() {
    if (!this.activo) return;
    this.activo = false;
    document.removeEventListener('visibilitychange', this.visHandler);
    this.desconectar();
  }

  ngOnDestroy() {
    this.desactivar();
  }

  private conectar() {
    if (document.hidden) return;
    this.service.suscribir(
      () => this.recargarConDebounce(),
      (conectado) => {
        this.enVivo.set(conectado);
        // Realtime caído → polling 30 s (y se apaga si conecta).
        if (!conectado && !this.pollId) {
          this.pollId = setInterval(() => { if (!document.hidden) void this.cargar(); }, 30_000);
        } else if (conectado && this.pollId) {
          clearInterval(this.pollId);
          this.pollId = null;
        }
      },
    );
  }

  private desconectar() {
    void this.service.desuscribir();
    this.enVivo.set(false);
    if (this.debounceId) { clearTimeout(this.debounceId); this.debounceId = null; }
    if (this.pollId) { clearInterval(this.pollId); this.pollId = null; }
  }

  /** La pestaña oculta no mantiene canal ni polling (ahorro real de Realtime). */
  private onVisibilidad() {
    if (document.hidden) this.desconectar();
    else { void this.cargar(); this.conectar(); }
  }

  private recargarConDebounce() {
    if (this.debounceId) clearTimeout(this.debounceId);
    this.debounceId = setTimeout(() => void this.cargar(), 2000);
  }

  private async cargar() {
    try {
      this.datos.set(await this.service.resumen());
      this.consultadoEn.set(new Date());
      this.error.set('');
    } catch (e: unknown) {
      // El tablero nunca rompe el Inicio: error corto y sin jerga (regla 16).
      if (!this.datos()) this.error.set(e instanceof Error ? 'No se pudo cargar el tablero en vivo.' : '');
    }
  }

  /** DG3 — abre/cierra la lista de conduces atrasados (AT11). */
  async toggleAtrasados() {
    if (this.atrasadosAbierto()) {
      this.atrasadosAbierto.set(false);
      return;
    }
    this.atrasadosAbierto.set(true);
    this.usosSinCerrarAbierto.set(false);
    this.cargandoAtrasados.set(true);
    try {
      this.atrasadosDetalle.set(await this.service.atrasadosDetalle());
    } catch {
      this.atrasadosDetalle.set([]);
    } finally {
      this.cargandoAtrasados.set(false);
    }
  }

  /** DG3 — abre/cierra la lista de usos de vehículo sin cerrar (AT11). */
  async toggleUsosSinCerrar() {
    if (this.usosSinCerrarAbierto()) {
      this.usosSinCerrarAbierto.set(false);
      return;
    }
    this.usosSinCerrarAbierto.set(true);
    this.atrasadosAbierto.set(false);
    this.cargandoUsosSinCerrar.set(true);
    try {
      this.usosSinCerrarDetalle.set(await this.service.usosSinCerrarDetalle());
    } catch {
      this.usosSinCerrarDetalle.set([]);
    } finally {
      this.cargandoUsosSinCerrar.set(false);
    }
  }

  hora(at: string): string {
    try {
      return new Date(at).toLocaleTimeString(localeActual(this.i18n.idioma()), { hour: '2-digit', minute: '2-digit' });
    } catch { return ''; }
  }

  iconoEvento(tipo: string): string {
    return {
      requisicion: 'M9 13h6m-6 4h4M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z',
      conduce: 'M3 7h11v8H3zM14 10h4l3 3v2h-7zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm10 0a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
      entrega: 'M20 6 9 17l-5-5',
      combustible: 'M5 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M5 21h10M15 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V9l-3-3',
      uso: 'M8 5v14l11-7z',
      bitacora: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20M4 19.5A2.5 2.5 0 0 0 6.5 22H20V2H6.5A2.5 2.5 0 0 0 4 4.5z',
    }[tipo] ?? 'M12 8v4l3 3';
  }
}
