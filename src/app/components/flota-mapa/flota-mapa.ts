import {
  AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnDestroy, effect, inject, input, output, signal, viewChild,
} from '@angular/core';
import { GoogleMapsLoader } from '../../../shared/context/google-maps-loader.service';
import { pinIcon } from '../../../shared/context/google-maps-marker.util';
import { formatearDuracion } from '../../../shared/utils/fecha.util';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';

export interface PuntoFlota {
  id: string;
  etiqueta: string;
  lat: number;
  lng: number;
  /** Última posición con más de 15 min: se pinta gris. */
  sinSenal: boolean;
  edadMin: number;
}

/** Espera a que la pestaña esté visible (no se carga el SDK de Google Maps en una pestaña de fondo: ahorra cuota y red). */
function esperarVisible(): Promise<void> {
  if (!document.hidden) return Promise.resolve();
  return new Promise((resolve) => {
    const f = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', f); resolve(); } };
    document.addEventListener('visibilitychange', f);
  });
}

const COLOR_ACTIVO_RESPALDO = '#ff5f00';
const COLOR_SIN_SENAL = '#9ca3af';

/**
 * EC3 — mapa real (Google Maps) de «Flota en vivo» en el Dashboard. Un marcador por vehículo: color de marca si reportó hace
 * menos de 15 min, gris si no. Reutiliza `GoogleMapsLoader` (la key sale de la RPC `maps_api_key`). Si no hay key o el SDK
 * falla, emite `noDisponible` y el padre muestra la retícula esquemática: nunca deja una pantalla rota.
 */
@Component({
  selector: 'app-flota-mapa',
  imports: [TranslatePipe],
  templateUrl: './flota-mapa.html',
  styleUrl: './flota-mapa.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FlotaMapa implements AfterViewInit, OnDestroy {
  private loader = inject(GoogleMapsLoader);

  puntos = input.required<PuntoFlota[]>();
  noDisponible = output<void>();

  cargando = signal(true);

  private mapEl = viewChild<ElementRef<HTMLDivElement>>('map');
  private map: google.maps.Map | null = null;
  private marcadores = new Map<string, google.maps.Marker>();
  private idsPintados = '';
  private destruido = false;

  constructor() {
    effect(() => {
      const p = this.puntos();
      if (this.map) this.pintar(p);
    });
  }

  async ngAfterViewInit() {
    await esperarVisible();
    if (this.destruido) return;
    // Google NO lanza error si la key no sirve para este dominio (referrer) o está mal: llama a este callback global y deja un mapa
    // en blanco. Se trata igual que «no disponible» → el padre muestra la retícula.
    (window as Window & { gm_authFailure?: () => void }).gm_authFailure = () => { if (!this.destruido) this.noDisponible.emit(); };
    try {
      await this.loader.load();
    } catch {
      this.noDisponible.emit();
      return;
    }
    const el = this.mapEl();
    if (this.destruido || !el) return;
    this.map = new google.maps.Map(el.nativeElement, {
      center: { lat: 18.9, lng: -70.2 }, // República Dominicana; el ajuste a los vehículos va enseguida
      zoom: 8,
      disableDefaultUI: true,
      zoomControl: true,
      gestureHandling: 'cooperative', // la rueda no secuestra el scroll del Dashboard
      clickableIcons: false,
    });
    this.cargando.set(false);
    this.pintar(this.puntos());
  }

  private color(sinSenal: boolean): string {
    if (sinSenal) return COLOR_SIN_SENAL;
    const css = getComputedStyle(document.documentElement).getPropertyValue('--brand').trim();
    return css || COLOR_ACTIVO_RESPALDO;
  }

  private pintar(puntos: PuntoFlota[]) {
    const map = this.map;
    if (!map) return;
    const vigentes = new Set(puntos.map((p) => p.id));
    for (const [id, m] of this.marcadores) {
      if (!vigentes.has(id)) { m.setMap(null); this.marcadores.delete(id); }
    }
    for (const p of puntos) {
      const posicion = { lat: p.lat, lng: p.lng };
      const titulo = `${p.etiqueta} · ${p.sinSenal ? '⚠ ' : ''}${formatearDuracion(p.edadMin)}`;
      const icono = pinIcon(this.color(p.sinSenal), 30);
      const m = this.marcadores.get(p.id);
      if (m) { m.setPosition(posicion); m.setIcon(icono); m.setTitle(titulo); }
      else this.marcadores.set(p.id, new google.maps.Marker({ position: posicion, map, icon: icono, title: titulo }));
    }
    // Reencuadrar solo cuando cambia el conjunto de vehículos (no en cada refresco de 30 s: no se debe mover el mapa del usuario).
    const huella = [...vigentes].sort().join('|');
    if (huella === this.idsPintados || !puntos.length) return;
    this.idsPintados = huella;
    if (puntos.length === 1) {
      map.setCenter({ lat: puntos[0].lat, lng: puntos[0].lng });
      map.setZoom(15);
      return;
    }
    const b = new google.maps.LatLngBounds();
    for (const p of puntos) b.extend({ lat: p.lat, lng: p.lng });
    map.fitBounds(b, 40);
  }

  ngOnDestroy() {
    this.destruido = true;
    for (const m of this.marcadores.values()) m.setMap(null);
    this.marcadores.clear();
    this.map = null;
  }
}
