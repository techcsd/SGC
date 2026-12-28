import { Component, ChangeDetectionStrategy, ElementRef, inject, signal, computed, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { PersonalObraService } from '../../../../shared/services/personal-obra.service';
import { ProyectosService, ObraRef } from '../../../../shared/services/proyectos.service';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { Cargo, DuplicadoGrupo, PersonalObra, NACIONALIDAD_LABEL } from '../../../../shared/models/personal-obra.model';
import { UserService } from '../../../core/services/user.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { humanizeError } from '../../../../shared/utils/friendly-error.util';
import { formatFechaDisplay, formatFechaHoraDisplay } from '../../../../shared/utils/fecha.util';
import { TelemetryService } from '../../../../shared/services/telemetry.service';
import { FilterSelect, FilterOption } from '../../../../shared/ui/filter-select/filter-select';
import { Icon } from '../../../../shared/ui/icon/icon';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { imprimirEtiquetas, imprimirCarnetsLote } from './etiquetas-impresion';
import { environment } from '../../../../environments/environment';
import { VetoPersonalService } from '../../../../shared/services/veto-personal.service';
import { VetoAccionDrawer } from '../../../../shared/components/veto/veto-accion-drawer';

interface PapeleraRow {
  id: string;
  nombre: string;
  proyecto: string | null;
  eliminado_at: string;
  eliminado_por: string | null;
  eliminado_motivo: string | null;
}

const PENDIENTES_DEFS = [
  { tipo: 'sin_carnet', label: 'sin carnet' },
  { tipo: 'sin_asegurar', label: 'sin seguro' },
  { tipo: 'sin_contrato', label: 'sin contrato' },
  { tipo: 'sin_foto', label: 'sin foto' },
] as const;

/** BO6 — normaliza para búsqueda: minúsculas, sin acentos (NFD), espacios colapsados. */
function norm(s: string | null | undefined): string {
  return (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();
}

type FormatoLote = 'etiqueta' | 'etiquetas_carta' | 'carnets' | 'carnets8';
const CLAVE_FORMATO = 'pob-lote-formato';
/** Por omisión, carnets en hoja carta (N26: nada de un carnet o etiqueta suelta por hoja). */
function formatoGuardado(): FormatoLote {
  try {
    const f = localStorage.getItem(CLAVE_FORMATO);
    if (f === 'etiqueta' || f === 'etiquetas_carta' || f === 'carnets' || f === 'carnets8') return f;
  } catch { /* sin almacenamiento */ }
  return 'carnets';
}

/** AR1 — Listado de Personal de obra (filtros por obra/cargo/nacionalidad/estado). */
@Component({
  selector: 'app-personal-obra',
  imports: [FormsModule, Skeleton, RouterLink, FilterSelect, Icon, FormDrawer, StaggerDirective, TranslatePipe, VetoAccionDrawer],
  templateUrl: './personal.html',
  styleUrl: './personal.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:click)': 'onDocClick($event)' },
})
export class PersonalObraLista implements OnInit {
  private service = inject(PersonalObraService);
  private proyectos = inject(ProyectosService);
  private datosPrueba = inject(DatosPruebaViewService);
  private telemetry = inject(TelemetryService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private userService = inject(UserService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private host = inject(ElementRef<HTMLElement>);

  readonly nacionalidadLabel = NACIONALIDAD_LABEL;
  esAdmin = computed(() => this.userService.hasRole('admin'));
  esLegalOAdmin = computed(() => this.esAdmin() || this.userService.hasRole('legal') || this.userService.hasRole('abogado'));
  // CP — "⋯" agrupa las acciones secundarias (antes 2 botones sueltos); se oculta
  // del todo si el usuario no tiene ninguna de las dos.
  tieneAccionesExtra = computed(() => this.esLegalOAdmin() || this.esAdmin());
  menuOpen = signal(false);
  toggleMenu() { this.menuOpen.update((v) => !v); }
  onDocClick(ev: MouseEvent) {
    if (this.menuOpen() && !this.host.nativeElement.contains(ev.target as Node)) this.menuOpen.set(false);
  }

  // CE16 — panel de posibles duplicados.
  dupOpen = signal(false);
  duplicados = signal<DuplicadoGrupo[]>([]);
  dupBusy = signal(false);

  // CE9 — papelera (admin).
  papeleraOpen = signal(false);
  papelera = signal<PapeleraRow[]>([]);

  // CP — filtro rápido por tipo de pendiente: lo activan los chips de la franja de
  // progreso Y el dropdown "Pendiente" de la barra de filtros (mismo signal, dos
  // entradas). Reemplaza el bloque "Pendientes del personal" que duplicaba la tabla.
  filPendiente = signal('');
  setPendiente(tipo: string) {
    this.filPendiente.set(this.filPendiente() === tipo ? '' : tipo);
  }
  readonly pendienteOpt: FilterOption[] = [
    { value: 'sin_carnet', label: 'Sin carnet' },
    { value: 'sin_asegurar', label: 'Sin seguro' },
    { value: 'sin_contrato', label: 'Sin contrato' },
    { value: 'sin_foto', label: 'Sin foto' },
  ];

  personal = signal<PersonalObra[]>([]);
  obras = signal<ObraRef[]>([]);
  cargos = signal<Cargo[]>([]);
  loading = signal(true);
  error = signal('');

  filObra = signal('');
  filCargo = signal('');
  filNacionalidad = signal('');
  filEstado = signal('activo');
  filAsegurado = signal('');   // AV4
  filCuadrilla = signal('');   // AV4
  busqueda = signal('');

  // AV4 — cuadrillas presentes (para el filtro de la vista de control).
  cuadrillas = computed(() =>
    [...new Set(this.personal().map((p) => (p.cuadrilla ?? '').trim()).filter(Boolean))].sort(),
  );

  // BP6 — opciones para los chips-filtro (filter-select).
  obrasOpt = computed(() => this.obras().map((o) => ({ value: o.id, label: o.nombre })));
  cargosOpt = computed(() => this.cargos().map((c) => ({ value: c.id, label: c.nombre })));
  cuadrillaOpt = computed(() => this.cuadrillas().map((c) => ({ value: c, label: c })));
  readonly nacionalidadOpt = [
    { value: 'dominicano', label: 'Dominicano' },
    { value: 'haitiano', label: 'Haitiano' },
    { value: 'otro', label: 'Otra' },
  ];
  readonly estadoOpt = [
    { value: 'activo', label: 'Activos' },
    { value: 'inactivo', label: 'Inactivos' },
  ];
  readonly aseguradoOpt = [
    { value: 'asegurado', label: 'Asegurados' },
    { value: 'no_asegurado', label: 'No asegurados' },
    { value: 'desconocido', label: 'Sin dato' },
  ];
  // Nº de filtros activos (para el botón "Limpiar (N)").
  filtrosActivos = computed(() =>
    [this.filObra(), this.filCargo(), this.filNacionalidad(), this.filEstado(), this.filAsegurado(), this.filCuadrilla(), this.filPendiente()]
      .filter(Boolean).length,
  );

  // ── EJ5 — selección múltiple para imprimir etiquetas 2×1 en lote ──────────────────────────────────
  seleccion = signal<ReadonlySet<string>>(new Set());
  etiquetaInicio = signal(1);
  seleccionados = computed(() => this.personal().filter((p) => this.seleccion().has(p.id)));
  seleccionadosConCarnet = computed(() => this.seleccionados().filter((p) => !!p.carnet_numero));
  todosMarcados = computed(() => this.filtrados().length > 0 && this.filtrados().every((p) => this.seleccion().has(p.id)));
  alternarSeleccion(id: string) {
    this.seleccion.update((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }
  alternarTodos() {
    if (this.todosMarcados()) { this.seleccion.set(new Set()); return; }
    this.seleccion.set(new Set(this.filtrados().map((p) => p.id)));
  }
  limpiarSeleccion() { this.seleccion.set(new Set()); }
  // ── EL1 — lote: formato, copias por persona y total visible ───────────────────────────────────────
  readonly TOPE_LOTE = 300;      // personas × copias por impresión
  readonly TOPE_CARNETS = 60;    // carnets de varias personas (cada uno baja su foto)
  loteAbierto = signal(false);
  loteFormato = signal<FormatoLote>(formatoGuardado());
  esCarnet = computed(() => this.loteFormato() === 'carnets' || this.loteFormato() === 'carnets8');
  /** EM4 — se recuerda el formato en esta PC. */
  setFormato(f: FormatoLote) {
    this.loteFormato.set(f);
    try { localStorage.setItem(CLAVE_FORMATO, f); } catch { /* sin almacenamiento: no se recuerda */ }
  }
  /** EM4 — elegidas sin carnet que ya tienen lo necesario para emitirlo (foto y documento, activas, sin veto). */
  carnetsPorGenerar = computed(() => this.seleccionados().filter((p) =>
    !p.carnet_numero && p.tiene_foto_persona && !!p.documento_numero && p.estado === 'activo' && !this.vetoSvc.vetoDe(p.id)));
  generandoCarnets = signal(false);
  async generarCarnetsFaltantes() {
    const faltan = this.carnetsPorGenerar();
    if (!faltan.length || this.generandoCarnets()) return;
    if (!confirm(this.i18n.t('¿Emitir el carnet de {n} persona(s)?', { n: faltan.length }))) return;
    this.generandoCarnets.set(true);
    let fallos = 0;
    try {
      for (const p of faltan) {
        try {
          const numero = await this.service.emitirCarnet(p.id);
          this.personal.update((lista) => lista.map((x) => (x.id === p.id ? { ...x, carnet_numero: numero } : x)));
        } catch { fallos++; }
      }
      const hechos = faltan.length - fallos;
      if (hechos) this.toast.success(this.i18n.t('Carnets emitidos'), `${hechos}`);
      if (fallos) this.toast.warning(this.i18n.t('Algunos carnets no se pudieron emitir'), `${fallos}`);
    } finally {
      this.generandoCarnets.set(false);
    }
  }
  copias = signal(1);
  imprimiendoLote = signal(false);
  hayLote = computed(() => this.loteAbierto() || this.seleccion().size > 0);
  /** Etiquetas (o carnets) que saldrán: personas con carnet × copias. */
  totalAImprimir = computed(() => this.seleccionadosConCarnet().length * this.copias());
  excedeTope = computed(() => {
    const n = this.seleccionadosConCarnet().length;
    return this.esCarnet() ? n > this.TOPE_CARNETS : n * this.copias() > this.TOPE_LOTE;
  });
  abrirLote() { this.loteAbierto.set(true); }
  cerrarLote() { this.loteAbierto.set(false); this.seleccion.set(new Set()); }
  setCopias(v: number) { this.copias.set(Math.min(Math.max(Math.floor(v) || 1, 1), 10)); }
  /** «Elegir todas las de esta obra (N)»: las que se ven con los filtros actuales. */
  elegirTodasFiltradas() { this.seleccion.set(new Set(this.filtrados().map((p) => p.id))); }

  private async fotoDataUrl(personaId: string): Promise<string> {
    try {
      const fotos = await this.service.getFotos(personaId);
      const f = fotos.find((x) => x.tipo === 'persona');
      if (!f) return '';
      const res = await fetch(await this.service.fotoUrl(f.foto_path));
      const blob = await res.blob();
      return await new Promise<string>((r) => { const fr = new FileReader(); fr.onloadend = () => r(typeof fr.result === 'string' ? fr.result : ''); fr.readAsDataURL(blob); });
    } catch { return ''; }
  }

  async imprimirLote() {
    const lista = this.seleccionadosConCarnet();
    if (!lista.length) { this.toast.warning(this.i18n.t('Sin carnet'), this.i18n.t('Ninguna de las personas elegidas tiene carnet emitido.')); return; }
    if (this.excedeTope()) {
      this.toast.warning(this.i18n.t('Demasiadas para una impresión'), this.esCarnet()
        ? `${this.i18n.t('Máximo de carnets por impresión:')} ${this.TOPE_CARNETS}.`
        : `${this.i18n.t('Máximo de etiquetas por impresión:')} ${this.TOPE_LOTE}.`);
      return;
    }
    const omitidas = this.seleccionados().length - lista.length;
    this.imprimiendoLote.set(true);
    try {
      let n: number;
      if (this.esCarnet()) {
        const conFoto: { persona: PersonalObra; foto: string }[] = [];
        for (const p of lista) conFoto.push({ persona: p, foto: await this.fotoDataUrl(p.id) });
        n = await imprimirCarnetsLote(conFoto, environment.publicUrl, this.copias(), '', this.loteFormato() === 'carnets8');
      } else {
        n = await imprimirEtiquetas(lista, this.loteFormato() as 'etiqueta' | 'etiquetas_carta', this.etiquetaInicio(), this.copias());
      }
      if (!n) { this.toast.warning(this.i18n.t('No se abrió la impresión'), this.i18n.t('Permite las ventanas emergentes e intenta de nuevo.')); return; }
      if (omitidas) this.toast.info(this.i18n.t('Etiquetas listas'), `${omitidas} ${this.i18n.t('persona(s) sin carnet se omitieron.')}`);
    } finally {
      this.imprimiendoLote.set(false);
    }
  }

  filtrados = computed(() => {
    const visibles = this.datosPrueba.visibles(this.personal());
    const cargo = this.filCargo();
    const nac = this.filNacionalidad();
    const est = this.filEstado();
    const obra = this.filObra();
    const aseg = this.filAsegurado();
    const cuad = this.filCuadrilla();
    const pend = this.filPendiente();
    // BO6 — búsqueda insensible a acentos (NFD) y por tokens: "sacalo papolo"
    // encuentra a "Papolo Sacalo" (antes era substring del concatenado en orden y
    // sensible a acentos, así que no lo hallaba).
    const tokens = norm(this.busqueda()).split(/\s+/).filter(Boolean);
    return visibles.filter((p) => {
      if (obra && p.proyecto_id !== obra) return false;
      if (cargo && p.cargo_id !== cargo) return false;
      if (nac && p.nacionalidad !== nac) return false;
      if (est && p.estado !== est) return false;
      if (aseg && (p.aseguramiento_estado ?? 'desconocido') !== aseg) return false;
      if (cuad && (p.cuadrilla ?? '') !== cuad) return false;
      // CF2 — filtro rápido por tipo de pendiente (KPI/chips clicables).
      if (pend === 'sin_carnet' && p.carnet_numero) return false;
      if (pend === 'sin_asegurar' && p.aseguramiento_estado === 'asegurado') return false;
      if (pend === 'sin_contrato' && p.tiene_contrato) return false;
      if (pend === 'sin_foto' && p.tiene_foto_persona) return false;
      if (tokens.length) {
        const hay = norm(`${p.nombre} ${p.apellido ?? ''} ${p.documento_numero ?? ''} ${p.cargo?.nombre ?? ''} ${p.carnet_numero ?? ''}`);
        if (!tokens.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
  });

  // EI6 — con texto en la búsqueda: fichas que coinciden con el texto pero quedan fuera por
  // algún filtro (estado, obra, cargo, prueba…). Dice POR QUÉ, para que «no aparece» nunca sea un misterio.
  coincidenciasOcultas = computed(() => {
    const tokens = norm(this.busqueda()).split(/\s+/).filter(Boolean);
    if (!tokens.length) return [] as { p: PersonalObra; motivos: string[] }[];
    const visiblesIds = new Set(this.filtrados().map((p) => p.id));
    const verPrueba = this.datosPrueba.verPrueba();
    const obraNombre = (id: string | null) => this.obras().find((o) => o.id === id)?.nombre ?? '';
    const out: { p: PersonalObra; motivos: string[] }[] = [];
    for (const p of this.personal()) {
      if (visiblesIds.has(p.id)) continue;
      const hay = norm(`${p.nombre} ${p.apellido ?? ''} ${p.documento_numero ?? ''} ${p.cargo?.nombre ?? ''} ${p.carnet_numero ?? ''}`);
      if (!tokens.every((t) => hay.includes(t))) continue;
      const motivos: string[] = [];
      if (p.es_prueba && !verPrueba) motivos.push('de prueba');
      if (this.filEstado() && p.estado !== this.filEstado()) motivos.push(p.estado === 'inactivo' ? 'inactivo' : `estado ${p.estado}`);
      if (this.filObra() && p.proyecto_id !== this.filObra()) motivos.push(`obra ${obraNombre(p.proyecto_id) || 'distinta'}`);
      if (this.filCargo() && p.cargo_id !== this.filCargo()) motivos.push('otro cargo');
      if (this.filNacionalidad() && p.nacionalidad !== this.filNacionalidad()) motivos.push('otra nacionalidad');
      if (this.filAsegurado() && (p.aseguramiento_estado ?? 'desconocido') !== this.filAsegurado()) motivos.push('aseguramiento distinto');
      if (this.filCuadrilla() && (p.cuadrilla ?? '') !== this.filCuadrilla()) motivos.push('otra cuadrilla');
      if (this.filPendiente()) motivos.push('filtro «Pendiente»');
      if (p.eliminado_at) motivos.push('en la papelera');
      out.push({ p, motivos: motivos.length ? motivos : ['filtros activos'] });
    }
    return out;
  });
  obraDe(id: string | null): string {
    return this.obras().find((o) => o.id === id)?.nombre ?? '';
  }
  /** EI6 — quita solo los filtros que esconden la coincidencia (y enciende «Ver prueba» si hace falta). */
  mostrarCoincidencia(p: PersonalObra) {
    if (p.es_prueba && this.puedeVerPrueba()) this.datosPrueba.set(true);
    if (this.filEstado() && p.estado !== this.filEstado()) this.filEstado.set('');
    if (this.filObra() && p.proyecto_id !== this.filObra()) this.filObra.set('');
    if (this.filCargo() && p.cargo_id !== this.filCargo()) this.filCargo.set('');
    if (this.filNacionalidad() && p.nacionalidad !== this.filNacionalidad()) this.filNacionalidad.set('');
    if (this.filAsegurado() && (p.aseguramiento_estado ?? 'desconocido') !== this.filAsegurado()) this.filAsegurado.set('');
    if (this.filCuadrilla() && (p.cuadrilla ?? '') !== this.filCuadrilla()) this.filCuadrilla.set('');
    this.filPendiente.set('');
  }
  alternarPrueba() { this.datosPrueba.toggle(); }
  verPruebaOn = computed(() => this.datosPrueba.verPrueba());

  // AY6/BL5 — contadores para los tiles de resumen. Se quita "Activos" (redundante
  // con "En la vista" bajo el filtro por defecto) y se añade procedencia.
  formatFecha = formatFechaDisplay;
  formatFechaHora = formatFechaHoraDisplay; // CE11 — timestamps (created_at) con fecha y hora
  totalVisibles = computed(() => this.filtrados().length);
  obrasDistintas = computed(() => new Set(this.filtrados().map((p) => p.proyecto_id).filter(Boolean)).size);
  importados = computed(() => this.filtrados().filter((p) => !!p.lote_import).length);
  manuales = computed(() => this.filtrados().filter((p) => !p.lote_import).length);
  // CE1 — contadores útiles al ingeniero (sobre lo filtrado/activo).
  sinCarnet = computed(() => this.filtrados().filter((p) => !p.carnet_numero).length);
  sinAsegurar = computed(() => this.filtrados().filter((p) => p.aseguramiento_estado !== 'asegurado').length);
  sinContrato = computed(() => this.filtrados().filter((p) => !p.tiene_contrato).length);
  sinFoto = computed(() => this.filtrados().filter((p) => !p.tiene_foto_persona).length);

  // CP — franja de progreso única (reemplaza las 5 tarjetas de KPI idénticas):
  // "Expedientes completos N de M" + barra, y chips de pendiente que DUPLICAN como
  // filtro rápido (se ocultan solos cuando su conteo es 0 — nunca "0 sin X").
  expedientesCompletos = computed(() =>
    this.filtrados().filter(
      (p) => !!p.carnet_numero && p.aseguramiento_estado === 'asegurado' && !!p.tiene_contrato && !!p.tiene_foto_persona,
    ).length,
  );
  porcentajeCompletos = computed(() => {
    const total = this.totalVisibles();
    return total ? Math.round((this.expedientesCompletos() / total) * 100) : 0;
  });
  pendientesChips = computed(() => {
    const counts: Record<(typeof PENDIENTES_DEFS)[number]['tipo'], number> = {
      sin_carnet: this.sinCarnet(),
      sin_asegurar: this.sinAsegurar(),
      sin_contrato: this.sinContrato(),
      sin_foto: this.sinFoto(),
    };
    return PENDIENTES_DEFS.map((d) => ({ ...d, count: counts[d.tipo] })).filter((c) => c.count > 0);
  });

  /** CP — tags de la columna "Le falta" (solo lo que falta; vacío = expediente completo). */
  faltantes(p: PersonalObra): string[] {
    const out: string[] = [];
    if (!p.carnet_numero) out.push('Carnet');
    if (p.aseguramiento_estado !== 'asegurado') out.push('Seguro');
    if (!p.tiene_contrato) out.push('Contrato');
    if (!p.tiene_foto_persona) out.push('Foto');
    return out;
  }

  /** CP — subtítulo de la celda "Persona": nacionalidad · procedencia + fecha, en una línea. */
  personaSubline(p: PersonalObra): string {
    const nac = this.nacionalidadLabel[p.nacionalidad] ?? p.nacionalidad;
    const fecha = this.formatFecha(p.created_at);
    const origen = p.lote_import
      ? `importado ${fecha}`
      : `registrado por ${p.registrado_por_nombre ?? p.registrador?.nombre ?? '—'} ${fecha}`;
    return `${nac} · ${origen}`;
  }

  // AZ3 — vacío ≠ oculto ≠ error: el estado vacío debe decir la verdad.
  // Cuántos registros existen pero están ocultos SOLO por el filtro de datos de prueba.
  ocultosPrueba = computed(() =>
    this.datosPrueba.verPrueba() ? 0 : this.personal().filter((p) => p.es_prueba).length,
  );
  puedeVerPrueba = computed(() => this.datosPrueba.puedeVerPrueba());
  /** Motivo por el que la lista sale vacía, para pintar el mensaje correcto. */
  motivoVacio = computed<'ninguno' | 'todos_prueba' | 'filtros' | 'sin_datos'>(() => {
    if (this.filtrados().length) return 'ninguno';
    // hay registros no-prueba visibles pero los filtros los excluyen
    if (this.datosPrueba.visibles(this.personal()).length > 0) return 'filtros';
    // todo lo que existe es de prueba y está oculto
    if (this.ocultosPrueba() > 0) return 'todos_prueba';
    return 'sin_datos';
  });

  mostrarPrueba() {
    this.datosPrueba.set(true);
  }

  limpiarFiltros() {
    this.filObra.set('');
    this.filCargo.set('');
    this.filNacionalidad.set('');
    this.filEstado.set('');
    this.filAsegurado.set('');
    this.filCuadrilla.set('');
    this.filPendiente.set('');
    this.busqueda.set('');
  }

  /** AY6 — iniciales para el avatar del listado. */
  iniciales(p: PersonalObra): string {
    return `${(p.nombre?.[0] ?? '')}${(p.apellido?.[0] ?? '')}`.toUpperCase() || '?';
  }

  // ED — veto: insignia VETADO por ficha y acción «Vetar» (solo proyectos.vetos = operar).
  private vetoSvc = inject(VetoPersonalService);
  vetoDe = (id: string) => this.vetoSvc.vetoDe(id);
  vetadosCount = computed(() => this.vetoSvc.vetadosActivos().length);
  puedeVetar = computed(() => this.userService.puedeVetar());
  vetarCtx = signal<PersonalObra | null>(null);
  async vetoHecho() {
    this.vetarCtx.set(null);
    await this.cargarVetados();
  }
  private async cargarVetados() {
    try { await this.vetoSvc.cargarVetadosActivos(); } catch { /* sin permiso de lectura: sin insignias */ }
  }

  async ngOnInit() {
    void this.cargarVetados();
    this.loading.set(true);
    this.error.set('');
    // DN-24 — deep-link desde Proyectos › Cargos ("cuántas personas tienen
    // este cargo"): /proyectos/personal?cargo=<id> precarga el filtro.
    const cargoParam = this.route.snapshot.queryParamMap.get('cargo');
    if (cargoParam) this.filCargo.set(cargoParam);
    // EL1 — enlace desde el expediente: /proyectos/personal?obra=<id>&lote=1 -> lista filtrada por obra con el lote abierto.
    const obraParam = this.route.snapshot.queryParamMap.get('obra');
    if (obraParam) this.filObra.set(obraParam);
    if (this.route.snapshot.queryParamMap.get('lote')) this.loteAbierto.set(true);
    try {
      const [personal, obras, cargos] = await Promise.all([
        this.service.listar(),
        this.proyectos.getDirectorio('personal'),
        this.service.getCargos(),
      ]);
      this.personal.set(personal);
      this.obras.set(obras);
      this.cargos.set(cargos);
    } catch (e: unknown) {
      // BB5/AU5(d)/AW1 — nunca el texto técnico crudo al usuario: mensaje humano
      // en pantalla, detalle crudo a telemetría.
      const f = humanizeError(e);
      if (f.technical) this.telemetry.reportCaught(f.raw, { contexto: 'Cargar personal de obra' });
      this.error.set(f.mensaje || 'No pudimos cargar el personal — ya fue reportado.');
    } finally {
      this.loading.set(false);
    }
  }

  registrar() {
    this.router.navigate(['/proyectos/personal/registrar'], {
      queryParams: this.filObra() ? { obra: this.filObra() } : {},
    });
  }

  /** DB5 — registro rápido: 2 fotos y la IA precarga los campos. */
  registrarRapido() {
    this.router.navigate(['/proyectos/personal/registrar'], {
      queryParams: { rapido: '1', ...(this.filObra() ? { obra: this.filObra() } : {}) },
    });
  }

  /** DB5 — exporta la vista actual (filtros aplicados) a Excel. */
  async exportarExcel() {
    const { exportarExcel } = await import('../../../../shared/utils/exportar-excel.util');
    await exportarExcel('personal-de-obra', this.filtrados().map((p) => ({
      Nombre: p.nombre,
      Apellido: p.apellido ?? '',
      Cargo: p.cargo?.nombre ?? '',
      'Tipo de documento': p.tipo_documento,
      Documento: p.documento_numero ?? '',
      Nacionalidad: p.nacionalidad,
      Obra: p.proyecto?.nombre ?? '',
      'Carnet': p.carnet_numero ?? '',
      Estado: p.estado,
      Teléfono: p.telefono ?? '',
      'Registrado el': (p.created_at ?? '').slice(0, 10),
    })));
  }

  abrir(p: PersonalObra) {
    this.router.navigate(['/proyectos/personal', p.id]);
  }

  // ── CE16 — posibles duplicados ──────────────────────────────────────────────
  async abrirDuplicados() {
    this.dupOpen.set(true);
    this.dupBusy.set(true);
    try {
      this.duplicados.set(await this.service.duplicados());
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudieron cargar los duplicados'), e instanceof Error ? e.message : undefined);
    } finally {
      this.dupBusy.set(false);
    }
  }

  async fusionar(keep: string, drop: string) {
    if (this.dupBusy()) return;
    this.dupBusy.set(true);
    try {
      await this.service.fusionar(keep, drop, 'Fusión de duplicados desde la lista');
      this.toast.success(this.i18n.t('Registros fusionados'), 'Se conservaron las fotos y firmas de ambos.');
      this.duplicados.set(await this.service.duplicados());
      await this.recargar();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo fusionar'), e instanceof Error ? e.message : undefined);
    } finally {
      this.dupBusy.set(false);
    }
  }

  // ── CE9 — papelera (admin) ──────────────────────────────────────────────────
  async abrirPapelera() {
    this.papeleraOpen.set(true);
    try {
      this.papelera.set((await this.service.papelera()) as PapeleraRow[]);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo cargar la papelera'), e instanceof Error ? e.message : undefined);
    }
  }

  async restaurar(id: string) {
    try {
      await this.service.restaurar(id);
      this.toast.success(this.i18n.t('Registro restaurado'));
      this.papelera.set((await this.service.papelera()) as PapeleraRow[]);
      await this.recargar();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo restaurar'), e instanceof Error ? e.message : undefined);
    }
  }

  private async recargar() {
    try {
      this.personal.set(await this.service.listar());
    } catch { /* el error ya se muestra en carga inicial */ }
  }
}
