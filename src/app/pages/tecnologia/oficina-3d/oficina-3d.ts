import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { UserService } from '../../../core/services/user.service';
import { OficinaPrefsService } from '../../../../shared/services/oficina-prefs.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { formatFechaHoraDisplay } from '../../../../shared/utils/fecha.util';
import { presentarError } from '../../../../shared/utils/friendly-error.util';
import { ING_ESTADO_LABEL } from '../../../../shared/utils/ingeniero.util';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { Icon } from '../../../../shared/ui/icon/icon';
import { PreguntaAgentes } from '../../../../shared/components/pregunta-agentes/pregunta-agentes';
import { ResumenDiaAgentes } from '../../../../shared/components/resumen-dia-agentes/resumen-dia-agentes';
import { Oficina3dService } from './oficina-3d.service';
import { AgentesService, AgenteClave } from '../../../../shared/services/agentes.service';
import { arrancaEn3D, detectarCapacidad } from './oficina-3d.capacidad';
import type { EscenaHandle, TextosEscena } from './oficina-3d.escena';
import {
  EscritorioVista,
  EstadoEscritorio,
  TareaMin,
  itemsDeMesa,
  pulsosNuevos,
  reducirEscritorios,
  resumirTablero,
  resumirTableroAmbito,
} from './oficina-3d.reductor';
import { AmbitoOficina, COLOR_ESTADO, ESCRITORIOS_POR_AMBITO, ETIQUETA_ESTADO, NivelCalidad, hexCss } from './oficina-3d.theme';

type ModoVista = '3d' | 'lista';
type CalidadElegida = 'auto' | NivelCalidad;
const SIGUIENTE_CALIDAD: Record<CalidadElegida, CalidadElegida> = { auto: 'alta', alta: 'media', media: 'baja', baja: 'auto' };
const ESTADOS: EstadoEscritorio[] = ['reposo', 'trabajando', 'esperando', 'bloqueado', 'pausado'];
const TAREA_TERMINAL = ['rechazada', 'revertida', 'en_prod'];

/**
 * ED F9 — el mismo componente sirve a tres oficinas según `data.ambito` de la ruta: `sistema` (Tecnología, solo admin),
 * `flota` e `inventario` (Raykler). Cada una usa su mapa de escritorios y su canal Realtime.
 * EB-F8 — «Oficina de Agentes 3D» (solo administrador: ruta con rolAdminGuard; el servidor también lo exige).
 * El 3D es un extra: la lista equivalente es la fuente de verdad y es la vista por defecto si no hay WebGL,
 * el equipo es lento, se pidió menos movimiento o es un teléfono. La escena (three.js) se carga con import() perezoso.
 */
@Component({
  selector: 'app-oficina-3d',
  imports: [TranslatePipe, ErrorState, Icon, RouterLink, ResumenDiaAgentes, PreguntaAgentes],
  templateUrl: './oficina-3d.html',
  styleUrl: './oficina-3d.scss',
  encapsulation: ViewEncapsulation.None, // las etiquetas flotantes de three.js se crean fuera de la plantilla
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'alTeclado($event)' },
})
export class Oficina3d implements OnInit, OnDestroy {
  protected svc = inject(Oficina3dService);
  private agentesSvc = inject(AgentesService);
  protected i18n = inject(I18nService);
  private toast = inject(ToastService);
  private zone = inject(NgZone);
  private user = inject(UserService);
  private supabase = inject(SupabaseService);

  /** ED F9 — ámbito de esta oficina (de la ruta). Por defecto, la de Tecnología. */
  readonly ambito: AmbitoOficina = (inject(ActivatedRoute).snapshot.data['ambito'] as AmbitoOficina | undefined) ?? 'sistema';
  readonly esSistema = this.ambito === 'sistema';
  readonly escritorios = ESCRITORIOS_POR_AMBITO[this.ambito];
  /** Pausar/reanudar es solo del administrador (también lo exige el servidor). */
  readonly puedePausar = computed(() => this.user.hasRole('admin'));
  readonly volverRuta = this.esSistema ? '/tecnologia/agentes' : this.ambito === 'flota' ? '/flota' : '/inventario';
  readonly volverTexto = this.esSistema ? 'Volver a Agentes' : this.ambito === 'flota' ? 'Volver a Flota' : 'Volver a Inventario';
  readonly titulo = this.esSistema ? 'Oficina de Agentes 3D' : this.ambito === 'flota' ? 'Oficina de agentes de Flota' : 'Oficina de agentes de Inventario';
  readonly subtitulo = this.esSistema
    ? 'Mira en vivo qué hace cada agente, pausa a uno sin frenar a los demás y decide lo que espera tu OK. La lista siempre tiene la misma información que el 3D.'
    : 'Mira en vivo qué vigilan tus agentes, ejecuta una revisión ahora y confirma lo que dejaron preparado. Los agentes solo detectan y avisan: nunca cambian inventario, conduces ni dinero. La lista siempre tiene la misma información que el 3D.';

  readonly lienzo = viewChild<ElementRef<HTMLElement>>('lienzo');
  readonly formatTs = formatFechaHoraDisplay;
  readonly estados = ESTADOS;
  readonly colorCss = (e: EstadoEscritorio): string => hexCss(COLOR_ESTADO[e]);
  readonly etiquetaEstado = (e: EstadoEscritorio): string => this.i18n.t(ETIQUETA_ESTADO[e]);
  readonly etiquetaTarea = (estado: string): string => this.i18n.t((ING_ESTADO_LABEL as Record<string, string>)[estado] ?? estado);

  readonly capacidad = detectarCapacidad();
  /** EG10 — la vista elegida (3D o lista) se recuerda por persona y oficina (servidor + espejo local). */
  private prefs = inject(OficinaPrefsService);
  private vistaGuardada(): ModoVista | null {
    const v = this.prefs.leer(`vista_${this.ambito}`);
    return v === '3d' || v === 'lista' ? v : null;
  }
  modo = signal<ModoVista>(
    (() => {
      const guardada = this.vistaGuardada();
      if (guardada === 'lista') return 'lista';
      if (guardada === '3d' && this.capacidad.webgl) return '3d';
      return arrancaEn3D(this.capacidad) ? '3d' : 'lista';
    })(),
  );
  noche = signal(false);
  sombras = signal(true);
  particulas = signal(true);
  calidad = signal<CalidadElegida>('auto');
  calidadActual = signal<NivelCalidad>('alta');
  seleccion = signal<string | null>(null);
  ocupado = signal<string | null>(null);
  errorEscena = signal(false);
  cargando3D = signal(false);

  private ahora = signal(Date.now());
  private escena = signal<EscenaHandle | null>(null);
  private montando = false;
  private destruido = false;
  private vistasPrev: EscritorioVista[] | null = null;
  private timerAhora: ReturnType<typeof setInterval> | null = null;

  /** Por qué se abrió en lista (para decírselo al usuario). null = arrancó en 3D. */
  motivoLista = computed<string | null>(() => {
    if (this.modo() === '3d') return null;
    const c = this.capacidad;
    if (!c.webgl) return this.i18n.t('Este equipo no admite 3D: se muestra la lista.');
    if (c.lento) return this.i18n.t('Tu equipo va lento con 3D: se muestra la lista (puedes probar el 3D).');
    if (c.menosMovimiento) return this.i18n.t('Pediste menos movimiento: se muestra la lista (puedes probar el 3D).');
    if (c.movil) return this.i18n.t('En el teléfono se muestra la lista (puedes probar el 3D).');
    return null;
  });

  // ---------- estado reducido (función pura) ----------
  private tareasMin = computed<TareaMin[]>(() => this.svc.tareas() as TareaMin[]);
  vistas = computed<EscritorioVista[]>(() =>
    reducirEscritorios(this.escritorios, this.svc.eventos(), this.tareasMin(), {
      ahoraMs: this.ahora(),
      pausaTotal: this.svc.pausaTotal(),
      pausados: this.svc.pausas(),
      claveDeAgenteId: this.svc.claveDeAgenteId(),
    }),
  );
  /** ED F9 — claves de los agentes de esta oficina (para filtrar lo que RLS le deja ver a un admin). */
  private ids = computed(() => new Set(this.svc.agentes().filter((a) => this.svc.clavesAmbito().has(a.clave)).map((a) => a.id)));
  tablero = computed(() => {
    const ini = new Date();
    ini.setHours(0, 0, 0, 0);
    if (!this.esSistema) {
      const resueltosHoy = this.svc.hallazgosHoy().filter((h) => this.ids().has(h.agente_id) && h.estado === 'resuelto').length;
      return resumirTableroAmbito(this.svc.hallazgosAbiertos(), resueltosHoy);
    }
    return resumirTablero(this.tareasMin(), ini.getTime());
  });
  /** Etiquetas del embudo: en Tecnología reportes → dev → producción; en los ámbitos, abiertos → urgentes → resueltos hoy. */
  readonly embudoTitulo = this.esSistema ? 'Embudo: reportes → dev → producción' : 'Embudo: abiertos → urgentes → resueltos hoy';
  readonly embudoEtiquetas = this.esSistema
    ? ['Tareas del Ingeniero por atender', 'En dev (probando)', 'En producción hoy']
    : ['Hallazgos abiertos', 'Urgentes (alta o crítica)', 'Resueltos hoy'];
  /** Cuántos elementos esperan a la persona: aprobaciones (Tecnología) o borradores por confirmar (ámbitos). */
  mesaCuenta = computed(() => (this.esSistema ? this.mesaItems().length : this.svc.borradores().length));
  readonly tituloMesa = this.esSistema ? 'Tu mesa' : 'Tus borradores';
  /** Hallazgos abiertos del agente seleccionado (oficinas de ámbito). */
  hallazgosSel = computed(() => {
    const id = this.agenteSelId();
    return id ? this.svc.hallazgosAbiertos().filter((h) => h.agente_id === id) : [];
  });
  /** Hallazgos de hoy de los agentes de esta oficina (lista de respaldo). */
  hallazgosHoyAmbito = computed(() => this.svc.hallazgosHoy().filter((h) => this.ids().has(h.agente_id)));
  /** EH8 — de los hallazgos de hoy, cuántos ya se cerraron. */
  resueltosHoyAmbito = computed(() => this.hallazgosHoyAmbito().filter((h) => h.estado !== 'abierto').length);
  /** EG9 — hallazgos abiertos de los agentes de esta oficina, para el Resumen del día. */
  hallazgosAbiertosAmbito = computed(() => this.svc.hallazgosAbiertos().filter((h) => this.ids().has(h.agente_id)));
  usuarioId = computed(() => this.user.profile()?.id ?? null);
  informeLineas = computed(() => (this.svc.informeAmbito()?.contenido_md ?? '').split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).filter(Boolean));
  esperaMs = (ev: { creado_en: string } | null): number | null => (ev ? this.ahora() - Date.parse(ev.creado_en) : null);
  mesaItems = computed(() => {
    const porAprob: Record<string, string | undefined> = {};
    for (const t of this.svc.tareas()) if (t.aprobacion_id) porAprob[t.aprobacion_id] = t.id;
    return itemsDeMesa(this.svc.aprobaciones(), this.tareasMin(), porAprob);
  });
  protected ticker = computed<string | null>(() => {
    const e = this.svc.eventos()[0];
    if (!e) return null;
    const ag = this.svc.agentes().find((a) => a.id === e.agente_id);
    const hora = new Date(e.creado_en).toTimeString().slice(0, 5);
    return `${hora} · ${ag?.nombre ?? ''}: ${e.resumen ?? e.tipo}`;
  });

  nombreDe = (id: string): string => {
    const d = this.escritorios.find((x) => x.id === id);
    return d ? this.i18n.t(d.nombre) : id;
  };
  rolDe = (id: string): string => {
    const d = this.escritorios.find((x) => x.id === id);
    return d ? this.i18n.t(d.rol) : '';
  };

  // ---------- panel ----------
  esMesa = computed(() => this.seleccion() === 'mesa');
  puedeEjecutarSel = computed(() => { const v = this.vistaSel(); return !!v && this.agentesSvc.puedeEjecutarse(v.agente as AgenteClave); });
  vistaSel = computed(() => this.vistas().find((v) => v.id === this.seleccion()) ?? null);
  tareaSel = computed(() => {
    const id = this.vistaSel()?.tareaId;
    return id ? (this.svc.tareas().find((t) => t.id === id) ?? null) : null;
  });
  agenteSelId = computed(() => {
    const v = this.vistaSel();
    return v ? (this.svc.agentes().find((a) => a.clave === v.agente)?.id ?? null) : null;
  });
  /** Aprobaciones pendientes de ESTE agente (p. ej. del Escriba o la zona roja del Ingeniero). */
  aprobacionesSel = computed(() => {
    const v = this.vistaSel();
    if (!v) return [];
    const aid = this.agenteSelId();
    const tid = v.tareaId;
    return this.svc
      .aprobaciones()
      .filter((a) => (!!aid && a.agente_id === aid) || (tid && this.svc.tareas().some((t) => t.id === tid && t.aprobacion_id === a.id)));
  });
  puedeReintentar = computed(() => {
    const t = this.tareaSel();
    return !!t && (t.estado === 'propuesta' || t.estado === 'necesita_humano');
  });
  puedeRechazar = computed(() => {
    const t = this.tareaSel();
    return !!t && !TAREA_TERMINAL.includes(t.estado);
  });
  informeSel = computed<string[]>(() => {
    const v = this.vistaSel();
    if (!v) return [];
    const t = (s: string) => this.i18n.t(s);
    if (v.agente === 'cronista') {
      const inf = this.svc.informeHoy();
      if (!inf) return [t('Todavía no hay informe de hoy.')];
      const resumen = inf.contenido_md.replace(/[#*_`>|-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 320);
      return [`${t('Informe del')} ${inf.fecha}${inf.enviado_en ? ' · ' + t('enviado') : ' · ' + t('guardado, sin enviar')}`, resumen];
    }
    if (v.agente === 'resumen_raykler') {
      const inf = this.svc.informeAmbito();
      if (!inf) return [t('Todavía no hay informe de hoy.')];
      return [`${t('Informe del')} ${inf.fecha} · ${t('guardado, sin enviar')}`, ...this.informeLineas().slice(1, 5)];
    }
    if (v.agente === 'ingeniero') {
      const ts = this.svc.tareas();
      return [
        `${ts.length} ${t('tareas')} · ${this.svc.prodHoy()} ${t('a producción hoy')}`,
        `${t('Costo de IA hoy')}: $${this.svc.costoHoy().toFixed(2)}`,
      ];
    }
    const aid = this.agenteSelId();
    const hs = this.svc.hallazgosHoy().filter((h) => h.agente_id === aid);
    const as = this.svc.accionesHoy().filter((a) => a.agente_id === aid);
    const lineas = [`${hs.length} ${t('hallazgos hoy')} · ${as.length} ${t('acciones hoy')}`];
    hs.slice(0, 3).forEach((h) => lineas.push(h.titulo));
    return lineas;
  });
  pausadoSel = computed(() => !!this.vistaSel()?.pausado);

  // ---------- textos de la escena (dependen del idioma) ----------
  private textosEscena = computed<TextosEscena>(() => {
    const t = (s: string) => this.i18n.t(s);
    const estados = Object.fromEntries(ESTADOS.map((e) => [e, t(ETIQUETA_ESTADO[e])])) as Record<EstadoEscritorio, string>;
    return {
      tableroTitulo: t(this.embudoTitulo),
      reportes: t(this.embudoEtiquetas[0]),
      dev: t(this.embudoEtiquetas[1]),
      prod: t(this.embudoEtiquetas[2]),
      sinEventos: t('Sin eventos recientes'),
      tuMesa: t(this.tituloMesa),
      mesaN: (n) => (n === 0 ? t('Nada espera tu decisión') : `${n} ${t(n === 1 ? 'espera tu decisión' : 'esperan tu decisión')}`),
      estados,
      nombres: Object.fromEntries(this.escritorios.map((d) => [d.id, t(d.nombre)])),
      pantalla: { reposo: t('Sin tareas'), trabajando: '', esperando: t('Esperando…'), bloqueado: t('Necesito ayuda'), pausado: t('Pausado') },
      pausaTotal: t('Pausa total activa'),
    };
  });

  constructor() {
    // 1) monta/desmonta la escena según haya lienzo en pantalla
    effect(() => {
      const el = this.lienzo()?.nativeElement;
      untracked(() => {
        if (el && !this.escena() && !this.montando) void this.montar(el);
        else if (!el && this.escena()) this.desmontar();
      });
    });
    // 2) datos reales -> escena
    effect(() => {
      const e = this.escena();
      const vistas = this.vistas();
      const tablero = this.tablero();
      const mesaN = this.mesaCuenta();
      const ticker = this.ticker();
      if (!e) return;
      untracked(() => {
        const nuevos = pulsosNuevos(this.vistasPrev, vistas);
        this.vistasPrev = vistas;
        e.actualizar({ escritorios: vistas, tablero, mesaN, ticker });
        nuevos.forEach((id) => e.pulso(id));
      });
    });
    // 3) idioma -> textos de la escena
    effect(() => {
      const e = this.escena();
      const tx = this.textosEscena();
      if (e) untracked(() => e.textos(tx));
    });
    // 4) selección -> cámara
    effect(() => {
      const e = this.escena();
      const s = this.seleccion();
      if (e) untracked(() => e.seleccionar(s));
    });
    effect(() => {
      const e = this.escena();
      const n = this.noche();
      if (e) untracked(() => e.setNoche(n));
    });
    effect(() => {
      const e = this.escena();
      const v = this.sombras();
      if (e) untracked(() => e.setSombras(v));
    });
    effect(() => {
      const e = this.escena();
      const v = this.particulas();
      if (e) untracked(() => e.setParticulas(v));
    });
  }

  ngOnInit(): void {
    void this.svc.iniciar(this.ambito);
    // EG10 — la vista guardada en el servidor manda sobre el espejo local (sigue entre dispositivos).
    void this.prefs.cargar().then(() => {
      const g = this.vistaGuardada();
      if (g && g !== this.modo() && (g === 'lista' || this.capacidad.webgl)) this.modo.set(g);
    });
    this.timerAhora = setInterval(() => this.ahora.set(Date.now()), 30_000);
  }

  ngOnDestroy(): void {
    this.destruido = true;
    this.svc.detener();
    if (this.timerAhora) clearInterval(this.timerAhora);
    this.desmontar();
  }

  private async montar(el: HTMLElement): Promise<void> {
    this.montando = true;
    this.cargando3D.set(true);
    this.errorEscena.set(false);
    try {
      // el bucle de render corre FUERA de Angular (no dispara detección de cambios en cada frame)
      const handle = await this.zone.runOutsideAngular(async () => {
        const { crearEscena } = await import('./oficina-3d.escena');
        const elegida = this.calidad();
        return crearEscena({
          host: el,
          textos: this.textosEscena(),
          noche: this.noche(),
          sombras: this.sombras(),
          particulas: this.particulas(),
          calidad: elegida === 'auto' ? 'alta' : elegida,
          auto: elegida === 'auto',
          menosMovimiento: this.capacidad.menosMovimiento,
          escritorios: this.escritorios,
          onSeleccion: (id) => this.zone.run(() => this.seleccion.set(id)),
          onCalidad: (q) => this.zone.run(() => this.calidadActual.set(q)),
          onFps: (fps, q) => this.zone.run(() => this.reportarTelemetria(`oficina3d_fps: ${fps.toFixed(1)} fps (calidad ${q}, ámbito ${this.ambito})`, fps < 30)),
          onContextoPerdido: () => this.zone.run(() => this.alFallar3D()),
        });
      });
      if (this.destruido || this.lienzo()?.nativeElement !== el) {
        handle.dispose();
      } else {
        this.escena.set(handle);
      }
    } catch {
      this.alFallar3D();
    } finally {
      this.montando = false;
      this.cargando3D.set(false);
    }
  }

  private desmontar(): void {
    const e = this.escena();
    if (!e) return;
    this.escena.set(null);
    this.vistasPrev = null;
    e.dispose();
  }

  /** EG10 — telemetría de la escena en la tabla de errores existente: solo fps bajos (<30) y fallos de escena (sin ruido). */
  private reportarTelemetria(mensaje: string, enviar: boolean): void {
    if (!enviar) return;
    void this.supabase.client.rpc('report_app_error', {
      p_error_type: 'other', p_message: mensaje.slice(0, 500), p_stack: null, p_context: { url: location.pathname, ambito: this.ambito },
      p_device_brand: null, p_device_model: 'Navegador', p_os_version: navigator.userAgent.slice(0, 60), p_app_version: null, p_platform: 'web', p_source: 'web',
    }).then(() => undefined, () => undefined);
  }

  private alFallar3D(): void {
    this.reportarTelemetria(`oficina3d_escena_error: la escena 3D falló y se mostró la lista (ámbito ${this.ambito})`, true);
    this.desmontar();
    this.errorEscena.set(true);
    this.modo.set('lista');
  }

  // ---------- barra ----------
  alternarVista(): void {
    this.errorEscena.set(false);
    this.modo.update((m) => (m === '3d' ? 'lista' : '3d'));
    void this.prefs.guardar(`vista_${this.ambito}`, this.modo());
  }
  /** EG10 — «Reintentar 3D» cuando la escena falló y cayó a lista. */
  reintentar3D(): void {
    this.errorEscena.set(false);
    this.modo.set('3d');
  }
  /** EG10 — «Reintentar» conexión en vivo. */
  reintentarConexion(): void {
    this.svc.reintentarConexion();
  }
  /** EG10 — ←/→ pasan de agente en el panel; Esc lo cierra. */
  alTeclado(ev: KeyboardEvent): void {
    const t = ev.target as HTMLElement | null;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    if (ev.key === 'Escape' && this.seleccion()) { this.cerrarPanel(); return; }
    if ((ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') && this.seleccion() && !this.esMesa()) {
      const ids = this.escritorios.map((e) => e.id);
      const i = ids.indexOf(this.seleccion() as string);
      if (i < 0) return;
      const sig = ids[(i + (ev.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
      ev.preventDefault();
      this.seleccionar(sig);
    }
  }
  alternarNoche(): void {
    this.noche.update((v) => !v);
  }
  alternarSombras(): void {
    this.sombras.update((v) => !v);
  }
  alternarParticulas(): void {
    this.particulas.update((v) => !v);
  }
  ciclarCalidad(): void {
    const sig = SIGUIENTE_CALIDAD[this.calidad()];
    this.calidad.set(sig);
    if (sig !== 'auto') this.calidadActual.set(sig);
    this.escena()?.setCalidad(sig === 'auto' ? this.calidadActual() : sig);
  }
  etiquetaCalidad = computed(() => {
    const c = this.calidad();
    return c === 'auto' ? `${this.i18n.t('Calidad: auto')} (${this.i18n.t(this.calidadActual())})` : `${this.i18n.t('Calidad')}: ${this.i18n.t(c)}`;
  });

  seleccionar(id: string | null): void {
    this.seleccion.set(id);
  }
  cerrarPanel(): void {
    this.seleccion.set(null);
  }

  // ---------- acciones ----------
  private async ejecutar(clave: string, tarea: () => Promise<void>, ok: string, pantalla: string, accion: string): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(clave);
    try {
      await tarea();
      this.toast.success(this.i18n.t(ok));
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo completar'), presentarError(e, { pantalla, accion }).mensajeUsuario);
    } finally {
      this.ocupado.set(null);
    }
  }

  reiniciar(): void {
    void this.svc.iniciar(this.ambito);
  }

  /** ED F9 — «Ejecutar ahora»: la edge valida el rol del ámbito (o admin) con la sesión real. */
  ejecutarAhora(): void {
    const v = this.vistaSel();
    if (!v) return;
    void this.ejecutar('ejecutar', () => this.svc.ejecutarAhora(v.agente as never), 'Revisión ejecutada', 'la oficina de agentes', 'ejecutar el agente');
  }
  verHallazgo(id: string): void {
    void this.svc.anotarVista('ver_hallazgo', id);
  }
  confirmarBorrador(id: string): void {
    void this.svc.anotarVista('confirmar_borrador', id);
  }

  alternarPausa(): void {
    const v = this.vistaSel();
    if (!v) return;
    const pausar = !v.pausado;
    void this.ejecutar('pausa', () => this.svc.pausar(v.agente, pausar), pausar ? 'Agente pausado' : 'Agente reanudado', 'la oficina de agentes', pausar ? 'pausar el agente' : 'reanudar el agente');
  }
  reintentar(): void {
    const t = this.tareaSel();
    if (t) void this.ejecutar('reintentar', () => this.svc.reintentarTarea(t.id), 'Tarea reintentada', 'la tarea', 'reintentar la tarea');
  }
  rechazarTarea(): void {
    const t = this.tareaSel();
    if (t) void this.ejecutar('rechazar-tarea', () => this.svc.rechazarTarea(t.id), 'Tarea rechazada', 'la tarea', 'rechazar la tarea');
  }
  decidir(aprobacionId: string, tareaId: string | null, decision: 'aprobada' | 'descartada'): void {
    void this.ejecutar(
      aprobacionId,
      () => this.svc.decidirAprobacion(aprobacionId, tareaId, decision),
      decision === 'aprobada' ? 'Aprobada (sigue el flujo hacia producción)' : 'Rechazada',
      'la aprobación',
      'decidir la aprobación',
    );
  }
  abrirPr(ref: string, url: string): void {
    void this.svc.anotarAperturaPr(ref, url);
  }
  /** Solo se permiten enlaces https de GitHub como PR. */
  prSeguro = (url: string | null | undefined): string | null => (url && /^https:\/\/github\.com\//.test(url) ? url : null);
  tareaDeAprobacion = (aprobacionId: string): string | null => this.svc.tareas().find((t) => t.aprobacion_id === aprobacionId)?.id ?? null;
}
