import { Component, ChangeDetectionStrategy, inject, signal, computed, effect, viewChild, ElementRef, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { CalendarioService } from '../../../shared/services/calendario.service';
import { ToastService } from '../../../shared/services/toast.service';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { localeActual } from '../../../shared/i18n/locale.util';
import { Icon } from '../../../shared/ui/icon/icon';
import { ErrorState } from '../../../shared/ui/error-state/error-state';
import {
  CalendarioCapa, CalendarioEstadoModel, CalendarioEventoModel, CalendarioSubtipo, CalendarioVista,
} from '../../../shared/models/calendario.model';
import {
  rangoVista, navegar, hoyLocal, minutoLocal, listaDias, matrizMes, eventosDelDia, layoutDia, esEntrega, MIN_DURACION_DOS_LINEAS, filtrarPorCapas,
  etiquetaFecha, spanDeEvento, formatoHora, horaDeEvento, rangoHorasDeEvento, textoHace, rutaRegistro, MIN_DIA,
} from '../../../shared/utils/calendario.util';

const CAPAS: CalendarioCapa[] = ['google', 'sgc', 'agente'];
const MAX_POR_CELDA = 3;

const SUBTIPO_LABEL: Record<CalendarioSubtipo, string> = {
  reunion: 'Reunión', tarea: 'Tarea', mantenimiento: 'Mantenimiento', doc_flota: 'Documento de flota',
  poliza: 'Póliza', recordatorio: 'Recordatorio', entregable: 'Entregable', evento: 'Evento',
};

@Component({
  selector: 'app-calendario',
  imports: [RouterLink, NgTemplateOutlet, TranslatePipe, Icon, ErrorState],
  templateUrl: './calendario.html',
  styleUrl: './calendario.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'cerrarPanel()' },
})
export class Calendario implements OnInit {
  private service = inject(CalendarioService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);

  readonly capas = CAPAS;
  readonly horas = Array.from({ length: 24 }, (_, h) => formatoHora(h * 60));
  readonly vistas: { id: CalendarioVista; label: string }[] = [
    { id: 'dia', label: 'Día' }, { id: 'semana', label: 'Semana' }, { id: 'mes', label: 'Mes' }, { id: 'agenda', label: 'Agenda' },
  ];

  vista = signal<CalendarioVista>(this.vistaInicial());
  ancla = signal(hoyLocal());
  capasActivas = signal<ReadonlySet<CalendarioCapa>>(new Set(CAPAS));

  estado = signal<CalendarioEstadoModel | null>(null);
  eventos = signal<CalendarioEventoModel[]>([]);
  cargando = signal(true);
  error = signal<unknown>(null);
  sincronizando = signal(false);
  seleccionado = signal<CalendarioEventoModel | null>(null);
  /** Instante de referencia para «hoy» y la línea de la hora actual (se refresca en cada carga). */
  private ahoraMs = signal(Date.now());
  private peticion = 0;
  private gridDesplazada: HTMLElement | null = null;

  private panel = viewChild<ElementRef<HTMLElement>>('panel');
  private scrollGrid = viewChild<ElementRef<HTMLElement>>('scrollGrid');

  constructor() {
    // Lleva el foco al panel de detalle al abrirlo (teclado / lector de pantalla).
    effect(() => {
      const p = this.panel();
      if (p && this.seleccionado()) queueMicrotask(() => p.nativeElement.focus());
    });
    // Al entrar a Día/Semana, deja visible la jornada (≈ 7 a. m.) en lugar de la madrugada.
    effect(() => {
      const g = this.scrollGrid();
      if (g && g.nativeElement !== this.gridDesplazada) {
        this.gridDesplazada = g.nativeElement;
        queueMicrotask(() => { g.nativeElement.scrollTop = g.nativeElement.scrollHeight * (7 / 24); });
      }
    });
  }

  ngOnInit() {
    void this.cargar();
  }

  private vistaInicial(): CalendarioVista {
    try {
      return typeof window !== 'undefined' && window.innerWidth <= 768 ? 'agenda' : 'semana';
    } catch {
      return 'semana';
    }
  }

  // ── Datos ──────────────────────────────────────────────────────────────────
  rango = computed(() => rangoVista(this.vista(), this.ancla()));
  hoy = computed(() => hoyLocal(this.ahoraMs()));
  visibles = computed(() => filtrarPorCapas(this.eventos(), this.capasActivas()));

  async cargar() {
    const id = ++this.peticion;
    this.cargando.set(true);
    this.error.set(null);
    try {
      const r = this.rango();
      // El estado y los eventos son independientes: sin Google igual se ve lo del SGC y el agente.
      const [estado, eventos] = await Promise.all([this.service.miEstado(), this.service.misEventos(r.desde, r.hasta)]);
      if (id !== this.peticion) return; // llegó tarde: ya se pidió otro rango
      this.estado.set(estado);
      this.eventos.set(eventos);
      this.ahoraMs.set(Date.now());
    } catch (e) {
      if (id !== this.peticion) return;
      this.error.set(e);
    } finally {
      if (id === this.peticion) this.cargando.set(false);
    }
  }

  async sincronizarAhora() {
    if (this.sincronizando()) return;
    this.sincronizando.set(true);
    try {
      await this.service.sincronizarAhora();
      await this.cargar();
      this.toast.success(this.i18n.t('Calendario sincronizado'));
    } catch (e) {
      // invokeEdge ya entrega un mensaje humano (nunca el texto técnico de transporte).
      this.toast.error(this.i18n.t('No se pudo sincronizar'), e instanceof Error ? e.message : undefined);
      await this.cargar();
    } finally {
      this.sincronizando.set(false);
    }
  }

  // ── Navegación ─────────────────────────────────────────────────────────────
  cambiarVista(v: CalendarioVista) {
    if (v === this.vista()) return;
    this.vista.set(v);
    this.seleccionado.set(null);
    void this.cargar();
  }

  mover(dir: -1 | 1) {
    this.ancla.set(navegar(this.vista(), this.ancla(), dir));
    this.seleccionado.set(null);
    void this.cargar();
  }

  irAHoy() {
    this.ancla.set(hoyLocal());
    this.seleccionado.set(null);
    void this.cargar();
  }

  irADia(fecha: string) {
    this.ancla.set(fecha);
    this.vista.set('dia');
    this.seleccionado.set(null);
    void this.cargar();
  }

  toggleCapa(c: CalendarioCapa) {
    const n = new Set(this.capasActivas());
    if (n.has(c)) n.delete(c); else n.add(c);
    this.capasActivas.set(n);
  }

  capaActiva(c: CalendarioCapa): boolean {
    return this.capasActivas().has(c);
  }

  // ── Presentación ───────────────────────────────────────────────────────────
  private locale = computed(() => localeActual(this.i18n.idioma()));

  tituloRango = computed(() => {
    const l = this.locale();
    const r = this.rango();
    switch (this.vista()) {
      case 'dia': return etiquetaFecha(r.diaDesde, l, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      case 'mes': return etiquetaFecha(this.ancla(), l, { month: 'long', year: 'numeric' });
      default:
        return `${etiquetaFecha(r.diaDesde, l, { day: 'numeric', month: 'short' })} – ${etiquetaFecha(r.diaHasta, l, { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
  });

  etiquetaDiaCorta(f: string): string {
    return etiquetaFecha(f, this.locale(), { weekday: 'short', day: 'numeric' });
  }
  etiquetaDiaLarga(f: string): string {
    return etiquetaFecha(f, this.locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  }
  nombreDiaSemana(f: string): string {
    return etiquetaFecha(f, this.locale(), { weekday: 'short' });
  }
  numeroDia(f: string): number {
    return Number(f.slice(8, 10));
  }

  /** «Ocupado» para eventos privados: nunca se muestra su título ni detalles. */
  titulo(ev: CalendarioEventoModel): string {
    return ev.privado ? this.i18n.t('Ocupado') : ev.titulo;
  }
  hora(ev: CalendarioEventoModel): string {
    return horaDeEvento(ev);
  }
  /** EM8 — «Vence 4:00 PM» para entregas del agente en la franja de arriba. */
  textoFranja(ev: CalendarioEventoModel): string {
    const t = this.titulo(ev);
    return esEntrega(ev) ? `${this.i18n.t('Vence')} ${horaDeEvento(ev)} · ${t}` : t;
  }
  esCorto(ini: number, fin: number): boolean {
    return fin - ini < MIN_DURACION_DOS_LINEAS;
  }
  horario(ev: CalendarioEventoModel): string {
    return ev.todo_el_dia ? this.i18n.t('Todo el día') : rangoHorasDeEvento(ev);
  }
  /** «viernes 18 de diciembre · 10:00 AM – 11:00 AM» (el día de inicio; los de varios días indican el rango). */
  cuando(ev: CalendarioEventoModel): string {
    const s = spanDeEvento(ev);
    const dia = s.hasta > s.desde
      ? `${this.etiquetaDiaLarga(s.desde)} – ${this.etiquetaDiaLarga(s.hasta)}`
      : this.etiquetaDiaLarga(s.desde);
    const h = this.horario(ev);
    return h ? `${dia} · ${h}` : dia;
  }
  subtipoLabel(ev: CalendarioEventoModel): string {
    return ev.subtipo ? SUBTIPO_LABEL[ev.subtipo] ?? 'Evento' : 'Evento';
  }
  capaLabel(c: CalendarioCapa): string {
    return c === 'google' ? 'Google' : c === 'sgc' ? 'SGC' : 'Mi agente';
  }
  ariaEvento(ev: CalendarioEventoModel): string {
    return `${this.titulo(ev)}, ${this.horario(ev)}`.trim();
  }

  // ── Vistas derivadas ───────────────────────────────────────────────────────
  columnas = computed(() => {
    const v = this.vista();
    if (v !== 'dia' && v !== 'semana') return [];
    const r = this.rango();
    const ev = this.visibles();
    const hoy = this.hoy();
    const min = minutoLocal(this.ahoraMs());
    return listaDias(r.diaDesde, r.diaHasta).map((fecha) => ({
      fecha,
      esHoy: fecha === hoy,
      lineaAhora: fecha === hoy ? (min / MIN_DIA) * 100 : null,
      todoElDia: eventosDelDia(ev, fecha).filter((e) => e.todo_el_dia || esEntrega(e)),
      conHora: layoutDia(ev, fecha),
    }));
  });

  mes = computed(() => {
    if (this.vista() !== 'mes') return [];
    const ev = this.visibles();
    const hoy = this.hoy();
    return matrizMes(this.ancla()).map((fila) =>
      fila.map((c) => {
        const todos = eventosDelDia(ev, c.fecha);
        return { ...c, esHoy: c.fecha === hoy, eventos: todos.slice(0, MAX_POR_CELDA), mas: Math.max(0, todos.length - MAX_POR_CELDA) };
      }),
    );
  });

  encabezadoMes = computed(() => {
    const m = matrizMes(this.ancla())[0];
    return m.map((c) => c.fecha);
  });

  agenda = computed(() => {
    if (this.vista() !== 'agenda') return [];
    const r = this.rango();
    const ev = this.visibles();
    const hoy = this.hoy();
    return listaDias(r.diaDesde, r.diaHasta)
      .map((fecha) => ({ fecha, esHoy: fecha === hoy, eventos: eventosDelDia(ev, fecha) }))
      .filter((d) => d.eventos.length > 0);
  });

  hayEventosVisibles = computed(() => {
    const r = this.rango();
    return this.visibles().some((e) => listaDias(r.diaDesde, r.diaHasta).some((f) => eventosDelDia([e], f).length > 0));
  });

  // ── Estado de Google ───────────────────────────────────────────────────────
  textoSync = computed(() => {
    const h = textoHace(this.estado()?.minutos_desde_sync);
    return this.i18n.t(h.clave, h.n != null ? { n: h.n } : undefined);
  });

  /** Aviso (nunca texto técnico): el mensaje del servidor ya viene amigable; si falta, uno genérico. */
  aviso = computed<{ tono: 'info' | 'warning'; texto: string } | null>(() => {
    const e = this.estado();
    if (!e) return null;
    switch (e.estado) {
      case 'no_empresa':
        return { tono: 'info', texto: this.i18n.t('Tu usuario no tiene correo @constructorasd.com: pide que te lo cambien para ver tu calendario. Mientras tanto ves lo del SGC y tu agente.') };
      case 'sin_permiso':
        return { tono: 'warning', texto: this.i18n.t('Tu cuenta de Google de la empresa no tiene calendario o falta permiso: avísale a Tecnología. Mientras tanto ves lo del SGC y tu agente.') };
      case 'error':
        return { tono: 'warning', texto: e.ultimo_error ?? this.i18n.t('No pudimos sincronizar tu Google Calendar por ahora. Lo del SGC y tu agente se sigue mostrando.') };
      default:
        return null;
    }
  });

  puedeSincronizar = computed(() => {
    const s = this.estado()?.estado;
    return s === 'conectado' || s === 'pendiente' || s === 'error';
  });

  // ── Detalle ────────────────────────────────────────────────────────────────
  abrir(ev: CalendarioEventoModel) {
    this.seleccionado.set(ev);
  }
  cerrarPanel() {
    if (this.seleccionado()) this.seleccionado.set(null);
  }
  rutaDe(ev: CalendarioEventoModel): string[] | null {
    return ev.privado ? null : rutaRegistro(ev);
  }
  /** Solo enlaces http(s) (Meet, etc.); cualquier otro esquema se descarta. */
  enlaceSeguro(ev: CalendarioEventoModel): string | null {
    return !ev.privado && ev.enlace && /^https?:\/\//i.test(ev.enlace) ? ev.enlace : null;
  }
  trackEv = (_: number, e: CalendarioEventoModel) => e.id;
}
