import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ActivatedRoute } from '@angular/router';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { VehiculosService, VehiculoLlave, VehiculoLlaveTraspaso, LlaveUbicacion, VehiculoPlacaPP, VehiculoPlacaPPExtension, type SpecCombustible, type VehiculoAutorizacion } from '../../../../../shared/services/vehiculos.service';
import { ConductoresService } from '../../../../../shared/services/conductores.service';
import { ChecklistsVehiculoService } from '../../../../../shared/services/checklists-vehiculo.service';
import { MantenimientosService } from '../../../../../shared/services/mantenimientos.service';
import { CombustibleService } from '../../../../../shared/services/combustible.service';
import { ToastService } from '../../../../../shared/services/toast.service';
import { NotificacionesService } from '../../../../../shared/services/notificaciones.service';
import { UserService } from '../../../../core/services/user.service';
import { FlotaIncidenciasService } from '../../../../../shared/services/flota-incidencias.service';
import { MultaDetalle } from '../../../../../shared/components/multa-detalle/multa-detalle';
import {
  VehiculoAccidente,
  VehiculoDano,
  ConductorMulta,
  MULTA_ESTADOS,
  ACCIDENTE_FASES,
  DANO_ORIGENES,
  AccidenteFase,
  DanoOrigen,
} from '../../../../../shared/models/flota-incidencias.model';
import { FlotaConfigService } from '../../../../../shared/services/flota-config.service';
import {
  Vehiculo,
  VEHICULO_ESTADO_BADGE,
  VEHICULO_ESTADOS,
  VEHICULO_TIPOS,
  VehiculoTipo,
  estadoVencimiento,
  VENCIMIENTO_LABEL,
  VENCIMIENTO_BADGE,
  proximoMantenimientoKm,
  kmFaltanMantenimiento,
  umbralAvisoMantenimiento,
  mantenimientoPorRevisar,
  unidadUso,
  EQUIPO_SIN_PLACA,
} from '../../../../../shared/models/vehiculo.model';
import { VehiculoAsignacion, VehiculoStats } from '../../../../../shared/models/vehiculo-asignacion.model';
import {
  ChecklistVehiculo,
  ChecklistResultado,
  RESULTADO_META,
} from '../../../../../shared/models/flota-checklist.model';
import { Mantenimiento, MantenimientoAdjunto, MANT_TIPOS, MANT_ESTADOS } from '../../../../../shared/models/mantenimiento.model';
import { RegistroCombustible } from '../../../../../shared/models/combustible.model';
import { FormDrawer } from '../../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../../shared/components/skeleton/skeleton';
import { DocumentosFlota } from '../../../../../shared/components/documentos-flota/documentos-flota';
import { Lightbox } from '../../../../../shared/ui/lightbox/lightbox';
import { Icon } from '../../../../../shared/ui/icon/icon';
import { UserPicker, UserPickerSelection } from '../../../../../shared/ui/user-picker/user-picker';
import { PdfViewer } from '../../../../../shared/ui/pdf-viewer/pdf-viewer';
import { TranslatePipe } from '../../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../../shared/i18n/i18n.service';
import { formatFechaDisplay, formatTimestampDisplay, formatFechaHoraDisplay } from '../../../../../shared/utils/fecha.util';

const LLAVE_UBICACION_LABEL: Record<LlaveUbicacion, string> = {
  chofer_asignado: 'Chofer asignado',
  oficina_central: 'Oficina central',
  otro: 'Otro',
};

const HISTORIAL_LIMITE = 15;

@Component({
  selector: 'app-vehiculo-detalle',
  imports: [DecimalPipe, RouterLink, ReactiveFormsModule, FormDrawer, Skeleton, DocumentosFlota, MultaDetalle, Lightbox, Icon, UserPicker, PdfViewer, TranslatePipe],
  templateUrl: './vehiculo-detalle.html',
  styleUrl: './vehiculo-detalle.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VehiculoDetalle implements OnInit {
  private route = inject(ActivatedRoute);
  private fb = inject(FormBuilder);
  private vehiculosService = inject(VehiculosService);
  private conductoresService = inject(ConductoresService);
  private checklistsService = inject(ChecklistsVehiculoService);
  private mantenimientosService = inject(MantenimientosService);
  private combustibleService = inject(CombustibleService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private notificaciones = inject(NotificacionesService);
  private userService = inject(UserService);
  private incidencias = inject(FlotaIncidenciasService);
  private flotaConfig = inject(FlotaConfigService);

  readonly esElevado = this.userService.esFlotaElevado;
  /** EM10 — maquinaria que se puede alquilar (solo equipos sin placa: telehandler, excavadora…). */
  esMaquinaria(tipo: VehiculoTipo): boolean { return EQUIPO_SIN_PLACA.includes(tipo); }
  readonly ACCIDENTE_FASES = ACCIDENTE_FASES;
  readonly DANO_ORIGENES = DANO_ORIGENES;
  readonly MULTA_ESTADOS = MULTA_ESTADOS;

  readonly vehiculoId = this.route.snapshot.paramMap.get('id') ?? '';
  // tipo de documento a auto-abrir cuando se llega desde un aviso (?doc=seguro)
  readonly docAuto = this.route.snapshot.queryParamMap.get('doc');

  // ── Helpers expuestos al template ──
  estadoBadge = VEHICULO_ESTADO_BADGE;
  vencLabel = VENCIMIENTO_LABEL;
  vencBadge = VENCIMIENTO_BADGE;
  estadoVenc = estadoVencimiento;
  kmFaltan = kmFaltanMantenimiento;
  proxKm = proximoMantenimientoKm;

  // AA18.3 — unidad del odómetro del vehículo (km | h) para labels del perfil.
  unidad = computed(() => unidadUso(this.vehiculo()));

  loading = signal(true);
  error = signal('');

  vehiculo = signal<Vehiculo | null>(null);
  stats = signal<VehiculoStats | null>(null);
  // CE12 — especificación de combustible por vehículo.
  spec = signal<SpecCombustible | null>(null);
  baselineSpec = signal<number | null>(null);
  specOpen = signal(false);
  savingSpec = signal(false);
  specForm = this.fb.group({
    combustible_tipo: this.fb.control<string | null>(null),
    capacidad: this.fb.control<number | null>(null),
    esperado: this.fb.control<number | null>(null),
    min: this.fb.control<number | null>(null),
    max: this.fb.control<number | null>(null),
    tolerancia_pct: this.fb.control<number | null>(null),
  });
  unidadSpec = computed(() => (this.spec()?.unidad === 'h_gal' ? 'h/gal' : 'km/gal'));
  asignaciones = signal<VehiculoAsignacion[]>([]);
  checklists = signal<ChecklistVehiculo[]>([]);
  mantenimientos = signal<Mantenimiento[]>([]);
  combustibles = signal<RegistroCombustible[]>([]);
  fotoUrl = signal<string | null>(null);

  reactivando = signal(false);
  mostrarHistorialAsig = signal(false);

  // ── AF4 — galería de todas las fotos + lightbox ──
  galeria = signal<{ path: string; url: string }[]>([]);
  lightboxUrl = signal<string | null>(null);
  guardandoPortada = signal(false);
  // AG3: el lightbox abre la ORIGINAL (sin transform) a su proporción real,
  // no el thumbnail recortado 4:3.
  async abrirFoto(path: string) {
    const full = (await this.vehiculosService.getFotoUrl(path)) ?? '';
    if (full) this.lightboxUrl.set(full);
  }

  // ── AF3 — llaves del vehículo ──
  llaves = signal<VehiculoLlave[]>([]);
  llaveTraspasos = signal<VehiculoLlaveTraspaso[]>([]);
  mostrarHistorialLlaves = signal(false);
  llaveDrawer = signal(false);
  llaveGuardando = signal(false);
  llaveEditando = signal<1 | 2>(1);
  readonly LLAVE_UBICACION_LABEL = LLAVE_UBICACION_LABEL;
  llaveForm = this.fb.group({
    ubicacion_tipo: ['oficina_central' as LlaveUbicacion, Validators.required],
    portador_usuario_id: [null as string | null],
    ubicacion_detalle: [''],
    nota: [''],
  });

  /** Devuelve el estado de la llave n (o un default si aún no se registró). */
  llaveSlot(n: 1 | 2): VehiculoLlave {
    return (
      this.llaves().find((l) => l.numero === n) ?? {
        numero: n,
        ubicacion_tipo: n === 1 ? 'chofer_asignado' : 'oficina_central',
        portador_usuario_id: null,
        portador_nombre: null,
        ubicacion_detalle: null,
        updated_at: '',
      }
    );
  }

  llaveDescripcion(l: VehiculoLlave): string {
    if (l.ubicacion_tipo === 'chofer_asignado') return l.portador_nombre ?? 'Chofer asignado (sin definir)';
    if (l.ubicacion_tipo === 'otro') return l.ubicacion_detalle || 'Otro';
    return 'Oficina central';
  }

  // ── Drawer "Asignar persona" ──
  drawerOpen = signal(false);
  guardando = signal(false);
  usuarios = signal<{ id: string; nombre: string }[]>([]);
  asignarForm = this.fb.group({
    usuario_id: [null as string | null, Validators.required],
    notas: [''],
    // AF3 — al cambiar el asignado, registrar qué pasa con la llave 1.
    llave1_accion: ['no_cambiar' as 'no_cambiar' | 'chofer_asignado' | 'oficina_central' | 'otro'],
    llave1_detalle: [''],
  });

  // ── CG7 — Autorizaciones de chofer privado sobre el vehículo ──
  autorizaciones = signal<VehiculoAutorizacion[]>([]);
  autDrawer = signal(false);
  autGuardando = signal(false);
  autForm = this.fb.group({
    usuario_id: [null as string | null, Validators.required],
    desde: [new Date().toISOString().slice(0, 10)],
    hasta: [''],
    nota: [''],
  });

  // ── CG13 — visor de PDF de adjuntos de mantenimiento (desde el historial) ──
  pdfOpen = signal(false);
  pdfSrc = signal<string | null>(null);
  pdfNombre = signal('Documento');

  // ── Derivados ──
  asignacionesActivas = computed(() => this.asignaciones().filter((a) => a.activa));
  asignacionesHistoricas = computed(() => this.asignaciones().filter((a) => !a.activa));

  kmFaltanMant = computed(() => {
    const v = this.vehiculo();
    return v ? kmFaltanMantenimiento(v) : null;
  });

  // Y9 3.3 — dato de mantenimiento incoherente (km último > odómetro): no se
  // muestra "faltan X km"; se pide revisar. El servidor ya avisó a flota.
  mantPorRevisar = computed(() => {
    const v = this.vehiculo();
    return v ? mantenimientoPorRevisar(v) : false;
  });

  // ── U11-web — alerta de mantenimiento visible en el perfil ──
  // 'vencido' si km_actual ≥ próximo (kmFaltan ≤ 0); 'pre_cita' si está cerca
  // (dentro del umbral de pre-cita configurable). Reusa la regla del server.
  alertaMant = computed<{ estado: 'vencido' | 'pre_cita'; km: number } | null>(() => {
    const faltan = this.kmFaltanMant();
    if (faltan == null) return null;
    if (faltan <= 0) return { estado: 'vencido', km: -faltan };
    const v = this.vehiculo()!;
    const topes = { km: this.flotaConfig.umbralPrecitaKm(), horas: this.flotaConfig.umbralPrecitaHoras() };
    if (faltan <= umbralAvisoMantenimiento(v, topes)) return { estado: 'pre_cita', km: faltan };
    return null;
  });

  // ── U11-web — último nivel de combustible registrado (cabecera más reciente) ──
  ultimoNivelCombustible = computed<string | null>(() => {
    // Los checklists llegan ordenados por fecha desc; toma el primero con nivel.
    for (const c of this.checklists()) {
      if (c.nivel_combustible) return c.nivel_combustible;
    }
    return null;
  });

  checklistsRecientes = computed(() => this.checklists().slice(0, HISTORIAL_LIMITE));
  mantenimientosRecientes = computed(() => this.mantenimientos().slice(0, HISTORIAL_LIMITE));
  combustiblesRecientes = computed(() => this.combustibles().slice(0, HISTORIAL_LIMITE));

  // ── S20 — rendimiento esperado vs real ──
  rendimientoReal = computed<number | null>(() => this.stats()?.rendimiento_promedio ?? null);
  rendimientoEsperado = computed<number | null>(() => this.vehiculo()?.rendimiento_esperado_km_gal ?? null);
  rendimientoBajo = computed<boolean>(() => {
    const esp = this.rendimientoEsperado();
    const real = this.rendimientoReal();
    return esp != null && real != null && real < esp;
  });

  // ── S21 — motivo de "No disponible" por documento vencido ──
  motivoNoDisponible = computed<string | null>(() => {
    const v = this.vehiculo();
    if (!v || v.estado !== 'no_disponible') return null;
    const motivos: string[] = [];
    if (this.estadoVenc(v.vencimiento_matricula) === 'vencido') motivos.push('matrícula');
    if (this.estadoVenc(v.vencimiento_seguro) === 'vencido') motivos.push('seguro');
    return motivos.length ? motivos.join(' y ') : null;
  });

  // ── FASE 4 — accidentes / daños ──
  accidentes = signal<VehiculoAccidente[]>([]);
  danos = signal<VehiculoDano[]>([]);
  multas = signal<ConductorMulta[]>([]); // U11-web — multas del vehículo
  multaDetalle = signal<ConductorMulta | null>(null); // W5-web
  incMediaUrls = signal<Record<string, string>>({});
  accDrawer = signal(false);
  danoDrawer = signal(false);
  incGuardando = signal(false);
  private accFile: File | null = null;
  private danoFile: File | null = null;
  accForm = this.fb.group({
    fecha: [new Date().toISOString().slice(0, 10), Validators.required],
    fase: ['en_el_momento' as AccidenteFase, Validators.required],
    descripcion: [''],
    lesionados: [0, [Validators.min(0)]],
    tercero_involucrado: [''],
  });
  danoForm = this.fb.group({
    zona: [''],
    descripcion: [''],
    origen: ['desconocido' as DanoOrigen, Validators.required],
  });

  // ── CE12 — especificación de combustible ───────────────────────────────────
  async cargarSpec() {
    if (!this.vehiculoId) return;
    try {
      const [spec, base] = await Promise.all([
        this.vehiculosService.specCombustible(this.vehiculoId),
        this.vehiculosService.baselineSugerido(this.vehiculoId),
      ]);
      this.spec.set(spec);
      this.baselineSpec.set(base);
    } catch {
      this.spec.set(null);
    }
  }

  toggleSpec() {
    const open = !this.specOpen();
    this.specOpen.set(open);
    if (open) {
      const v = this.vehiculo();
      this.specForm.reset({
        combustible_tipo: v?.combustible_tipo ?? null,
        capacidad: v?.capacidad_tanque_gal ?? null,
        esperado: v?.rendimiento_esperado_km_gal ?? null,
        min: v?.rendimiento_min_km_gal ?? null,
        max: v?.rendimiento_max_km_gal ?? null,
        tolerancia_pct: v?.rendimiento_tolerancia_pct ?? null,
      });
    }
  }

  usarBaseline() {
    const b = this.baselineSpec();
    if (b != null) this.specForm.controls.esperado.setValue(b);
  }

  async guardarSpec() {
    if (!this.vehiculoId || this.savingSpec()) return;
    this.savingSpec.set(true);
    try {
      const n = await this.vehiculosService.guardarSpecCombustible(this.vehiculoId, this.specForm.value);
      // Refresca la ficha + la spec resuelta.
      const v = await this.vehiculosService.getById(this.vehiculoId);
      this.vehiculo.set(v);
      await this.cargarSpec();
      this.specOpen.set(false);
      this.toast.success(this.i18n.t('Especificación guardada'), `Se recalcularon ${n} echadas de este vehículo.`);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo guardar'), e instanceof Error ? e.message : undefined);
    } finally {
      this.savingSpec.set(false);
    }
  }

  async ngOnInit() {
    if (!this.vehiculoId) {
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.error.set('');
    try {
      const [vehiculo, stats, asignaciones, checklists, mantenimientos, combustibles] =
        await Promise.all([
          this.vehiculosService.getById(this.vehiculoId),
          this.vehiculosService.getStats(this.vehiculoId),
          this.vehiculosService.getAsignaciones(this.vehiculoId),
          this.checklistsService.getChecklists(),
          this.mantenimientosService.getAll(),
          this.combustibleService.getAll(),
        ]);

      this.vehiculo.set(vehiculo);
      this.stats.set(stats);
      this.asignaciones.set(asignaciones);
      this.checklists.set(checklists.filter((c) => c.vehiculo_id === this.vehiculoId));
      this.mantenimientos.set(mantenimientos.filter((m) => m.vehiculo_id === this.vehiculoId));
      this.combustibles.set(combustibles.filter((r) => r.vehiculo_id === this.vehiculoId));

      // FASE 4 — accidentes/daños (best-effort, no bloquea el perfil).
      this.cargarIncidencias();

      // AA19 — usa la portada elegida; fallback a la primera foto.
      const primeraFoto = vehiculo?.foto_portada ?? vehiculo?.fotos?.[0];
      if (primeraFoto) {
        this.fotoUrl.set(await this.vehiculosService.getFotoUrl(primeraFoto));
      }
      // AF4 — galería con TODAS las fotos cargadas.
      this.cargarGaleria(vehiculo);
      // AF3 — llaves (best-effort, no bloquea el perfil).
      this.cargarLlaves();
      // AG8 — placa provisional (best-effort).
      this.cargarPlacaPP();
      // CE12 — especificación de combustible (best-effort).
      void this.cargarSpec();
      // CG7 — autorizaciones de chofer privado (best-effort, solo admin/flota elevado).
      void this.cargarAutorizaciones();
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al cargar el vehículo.');
    } finally {
      this.loading.set(false);
    }
  }

  // ── Labels ──
  tipoLabel(tipo: VehiculoTipo | string | null | undefined): string {
    return VEHICULO_TIPOS.find((t) => t.value === tipo)?.label ?? (tipo ?? '—');
  }
  estadoLabel(estado: string | null | undefined): string {
    return VEHICULO_ESTADOS.find((e) => e.value === estado)?.label ?? (estado ?? '—');
  }
  mantTipoLabel(tipo: string | null | undefined): string {
    return MANT_TIPOS.find((t) => t.value === tipo)?.label ?? (tipo ?? '—');
  }
  mantEstadoLabel(estado: string | null | undefined): string {
    return MANT_ESTADOS.find((e) => e.value === estado)?.label ?? (estado ?? '—');
  }
  mantEstadoBadge(estado: string | null | undefined): string {
    return estado === 'completado' ? 'success' : estado === 'en_proceso' ? 'warning' : 'neutral';
  }

  private resultadoDe(c: ChecklistVehiculo): ChecklistResultado {
    return c.resultado ?? (c.tiene_criticos ? 'bloqueado' : 'aprobado');
  }
  resultadoMeta(c: ChecklistVehiculo) {
    return RESULTADO_META[this.resultadoDe(c)];
  }

  /** Fecha/timestamp seguro para DR (evita el shift de new Date sobre YYYY-MM-DD). */
  fecha(v: string | null | undefined): string {
    if (!v) return '—';
    return v.length <= 10 ? formatFechaDisplay(v) : formatTimestampDisplay(v);
  }

  /** AT22 — fecha + hora 12h para campos que llevan hora del día (created_at,
   *  updated_at, última actividad). Un YYYY-MM-DD puro cae a fecha sola. */
  fechaHora(v: string | null | undefined): string {
    if (!v) return '—';
    return v.length <= 10 ? formatFechaDisplay(v) : formatFechaHoraDisplay(v);
  }

  asigNombre(a: VehiculoAsignacion): string {
    return a.usuario?.nombre ?? a.conductor?.nombre ?? '—';
  }

  // ── Reactivar vehículo ──
  async reactivar() {
    const v = this.vehiculo();
    if (!v || this.reactivando()) return;
    this.reactivando.set(true);
    try {
      await this.vehiculosService.reactivar(v.id);
      this.vehiculo.update((x) => (x ? { ...x, estado: 'activo' } : x));
      this.notificaciones.refresh();
      this.toast.success(this.i18n.t('Vehículo reactivado'), 'El vehículo volvió a estado activo.');
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo reactivar el vehículo.');
    } finally {
      this.reactivando.set(false);
    }
  }

  // ── AI13 — visibilidad del vehículo para los choferes ──
  guardandoVisible = signal(false);
  async toggleVisible() {
    const v = this.vehiculo();
    if (!v || this.guardandoVisible() || !this.esElevado()) return;
    const nuevo = !v.visible_choferes;
    this.guardandoVisible.set(true);
    try {
      await this.vehiculosService.toggleVisibleChoferes(v.id, nuevo);
      this.vehiculo.update((x) => (x ? { ...x, visible_choferes: nuevo } : x));
      this.toast.success(
        this.i18n.t(nuevo ? 'Visible para choferes' : 'Oculto para choferes'),
        nuevo
          ? 'El vehículo aparecerá en los selects de los choferes.'
          : 'El vehículo no aparecerá en los selects de los choferes.',
      );
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo cambiar la visibilidad.');
    } finally {
      this.guardandoVisible.set(false);
    }
  }

  // ── Asignar persona (drawer) ──
  async openAsignar() {
    this.asignarForm.reset({ usuario_id: null, notas: '', llave1_accion: 'no_cambiar', llave1_detalle: '' });
    this.drawerOpen.set(true);
    if (this.usuarios().length === 0) {
      try {
        this.usuarios.set(await this.conductoresService.getUsuariosVinculables());
      } catch {
        /* el picker queda vacío si falla; no bloquea el drawer */
      }
    }
  }
  closeDrawer() {
    this.drawerOpen.set(false);
  }

  async asignar() {
    if (this.guardando()) return;
    if (this.asignarForm.invalid) {
      this.asignarForm.markAllAsTouched();
      return;
    }
    this.guardando.set(true);
    const { usuario_id, notas, llave1_accion, llave1_detalle } = this.asignarForm.getRawValue();
    try {
      await this.vehiculosService.crearAsignacion({
        vehiculo_id: this.vehiculoId,
        usuario_id: usuario_id,
        notas: notas?.trim() || null,
      });
      // AF3 — registrar el traspaso de la llave 1 si se indicó.
      if (llave1_accion && llave1_accion !== 'no_cambiar') {
        try {
          await this.vehiculosService.setLlave({
            vehiculo_id: this.vehiculoId,
            numero: 1,
            ubicacion_tipo: llave1_accion,
            portador_usuario_id: llave1_accion === 'chofer_asignado' ? usuario_id : null,
            ubicacion_detalle: llave1_accion === 'otro' ? (llave1_detalle?.trim() || null) : null,
            nota: 'Cambio de asignado del vehículo',
          });
          await this.cargarLlaves();
        } catch { /* la asignación ya se hizo; la llave es secundaria */ }
      }
      this.asignaciones.set(await this.vehiculosService.getAsignaciones(this.vehiculoId));
      this.drawerOpen.set(false);
      this.toast.success(this.i18n.t('Persona asignada'), 'La asignación se registró correctamente.');
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo crear la asignación.');
    } finally {
      this.guardando.set(false);
    }
  }

  async retirar(a: VehiculoAsignacion) {
    if (!confirm(this.i18n.t('¿Retirar la asignación de {nombre}?', { nombre: this.asigNombre(a) }))) return;
    try {
      await this.vehiculosService.retirarAsignacion(a.id);
      this.asignaciones.set(await this.vehiculosService.getAsignaciones(this.vehiculoId));
      this.toast.success(this.i18n.t('Asignación retirada'), 'Se marcó como inactiva.');
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo retirar la asignación.');
    }
  }

  toggleHistorialAsig() {
    this.mostrarHistorialAsig.update((v) => !v);
  }

  // ── CG7 — Autorizaciones de chofer privado ───────────────────
  private async cargarAutorizaciones() {
    if (!this.esElevado()) return;
    try {
      this.autorizaciones.set(await this.vehiculosService.listarAutorizaciones(this.vehiculoId));
    } catch {
      /* sin autorizaciones aún / sin permiso; no bloquea el perfil */
    }
  }

  openAutorizar() {
    this.autForm.reset({ usuario_id: null, desde: new Date().toISOString().slice(0, 10), hasta: '', nota: '' });
    this.autDrawer.set(true);
  }
  closeAutorizar() {
    this.autDrawer.set(false);
  }

  onAutUserSelected(sel: UserPickerSelection) {
    this.autForm.controls.usuario_id.setValue(sel.usuario_id);
  }

  async guardarAutorizacion() {
    if (this.autGuardando()) return;
    if (this.autForm.invalid) {
      this.autForm.markAllAsTouched();
      return;
    }
    const { usuario_id, desde, hasta, nota } = this.autForm.getRawValue();
    if (!usuario_id) return;
    this.autGuardando.set(true);
    try {
      await this.vehiculosService.autorizarVehiculoPrivado({
        usuario_id,
        vehiculo_id: this.vehiculoId,
        desde: desde || null,
        hasta: hasta || null,
        nota: nota?.trim() || null,
      });
      await this.cargarAutorizaciones();
      this.autDrawer.set(false);
      this.toast.success(this.i18n.t('Chofer autorizado'), 'La autorización se registró correctamente.');
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo autorizar al chofer.');
    } finally {
      this.autGuardando.set(false);
    }
  }

  async retirarAutorizacion(a: VehiculoAutorizacion) {
    if (!confirm(this.i18n.t('¿Retirar la autorización de {nombre}?', { nombre: a.usuario_nombre }))) return;
    try {
      await this.vehiculosService.retirarVehiculoPrivado(a.id);
      await this.cargarAutorizaciones();
      this.toast.success(this.i18n.t('Autorización retirada'), 'El chofer ya no está autorizado para este vehículo.');
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo retirar la autorización.');
    }
  }

  // ── CG13 — abrir un adjunto de mantenimiento (PDF en visor, imagen en lightbox) ──
  async abrirAdjunto(adj: MantenimientoAdjunto) {
    const url = await this.mantenimientosService.getAdjuntoUrl(adj.path);
    if (!url) {
      this.toast.error(this.i18n.t('No se pudo abrir el adjunto'), 'Vuelve a intentarlo.');
      return;
    }
    const esPdf = adj.mime === 'application/pdf' || adj.nombre.toLowerCase().endsWith('.pdf');
    if (esPdf) {
      this.pdfNombre.set(adj.nombre);
      this.pdfSrc.set(url);
      this.pdfOpen.set(true);
    } else {
      this.lightboxUrl.set(url);
    }
  }

  // ── AF4 — galería de fotos ───────────────────────────────────
  private async cargarGaleria(v: Vehiculo | null) {
    const fotos = v?.fotos ?? [];
    if (!fotos.length) { this.galeria.set([]); return; }
    const entries = await Promise.all(
      fotos.map(async (p) => ({ path: p, url: (await this.vehiculosService.getFotoUrl(p, { width: 480, height: 360, resize: 'cover', quality: 80 })) ?? '' })),
    );
    this.galeria.set(entries.filter((e) => e.url));
  }

  esPortada(path: string): boolean {
    const v = this.vehiculo();
    const portada = v?.foto_portada ?? v?.fotos?.[0] ?? null;
    return portada === path;
  }

  async marcarPortada(path: string) {
    const v = this.vehiculo();
    if (!v || this.guardandoPortada() || this.esPortada(path)) return;
    if (!this.esElevado()) return;
    this.guardandoPortada.set(true);
    try {
      await this.vehiculosService.setFotos(v.id, v.fotos ?? [], path);
      this.vehiculo.update((x) => (x ? { ...x, foto_portada: path } : x));
      this.fotoUrl.set(await this.vehiculosService.getFotoUrl(path));
      this.toast.success(this.i18n.t('Portada actualizada'));
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo actualizar la portada.');
    } finally {
      this.guardandoPortada.set(false);
    }
  }

  // ── AF3 — llaves ─────────────────────────────────────────────
  private async cargarLlaves() {
    try {
      const [llaves, traspasos] = await Promise.all([
        this.vehiculosService.getLlaves(this.vehiculoId),
        this.vehiculosService.getLlaveTraspasos(this.vehiculoId),
      ]);
      this.llaves.set(llaves);
      this.llaveTraspasos.set(traspasos);
    } catch { /* sin llaves aún, no bloquea */ }
  }

  toggleHistorialLlaves() { this.mostrarHistorialLlaves.update((v) => !v); }

  // ── AG8 — placa provisional (PP) + marbete DGII ──────────────
  placaPP = signal<VehiculoPlacaPP | null>(null);
  placaPPExt = signal<VehiculoPlacaPPExtension[]>([]);
  ppDrawer = signal<'crear' | 'ampliar' | 'entregar' | null>(null);
  ppGuardando = signal(false);
  ppError = signal('');
  crearPPForm = this.fb.group({
    placa_pp: [''],
    // AG8b — primario: la fecha de vencimiento que dice la placa (plazo regulado ~3 meses).
    fecha_vencimiento: ['', Validators.required],
    dealer: [''],
    // Seguimiento opcional del dealer (cuándo prometió la definitiva).
    fecha_entrega_prometida: [''],
    notas: [''],
  });
  ampliarPPForm = this.fb.group({
    dias: [15, [Validators.required, Validators.min(1), Validators.max(365)]],
    motivo: [''],
  });
  entregarPPForm = this.fb.group({
    placa_definitiva: ['', Validators.required],
    marbete: [true],
    marbete_numero: [''],
    fecha_entrega: [''],
  });

  /** Fecha de vencimiento efectiva (la regulada de la placa; fallback al legacy). */
  ppVence = computed(() => {
    const pp = this.placaPP();
    return pp ? (pp.fecha_vencimiento_pp ?? pp.fecha_limite) : null;
  });
  /** Días restantes hasta el vencimiento regulado (negativo = vencido). */
  ppDiasRestantes = computed(() => {
    const venc = this.ppVence();
    if (!venc) return null;
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const lim = new Date(venc + 'T00:00:00');
    return Math.round((lim.getTime() - hoy.getTime()) / 86400000);
  });
  ppBadge = computed<{ label: string; clase: string }>(() => {
    const pp = this.placaPP();
    const d = this.ppDiasRestantes();
    if (!pp) return { label: '', clase: 'neutral' };
    if (pp.estado === 'vencida' || (d != null && d < 0)) return { label: this.i18n.t('Vencida'), clase: 'danger' };
    if (d != null && d <= 15) return { label: this.i18n.t('Vence en {d} día(s)', { d: d ?? 0 }), clase: 'warning' };
    return { label: this.i18n.t('Faltan {d} día(s)', { d: d ?? 0 }), clase: 'info' };
  });

  private async cargarPlacaPP() {
    if (!this.esElevado()) return;
    try {
      const pp = await this.vehiculosService.getPlacaPPActiva(this.vehiculoId);
      this.placaPP.set(pp);
      this.placaPPExt.set(pp ? await this.vehiculosService.getPlacaPPExtensiones(pp.id) : []);
    } catch { /* sin PP, no bloquea */ }
  }

  abrirPPCrear() {
    this.ppError.set('');
    this.crearPPForm.reset({ placa_pp: this.vehiculo()?.placa ?? '', fecha_vencimiento: '', dealer: '', fecha_entrega_prometida: '', notas: '' });
    this.ppDrawer.set('crear');
  }
  abrirPPAmpliar() {
    if (!this.placaPP()) return;
    this.ppError.set('');
    this.ampliarPPForm.reset({ dias: 15, motivo: '' });
    this.ppDrawer.set('ampliar');
  }
  abrirPPEntregar() {
    if (!this.placaPP()) return;
    this.ppError.set('');
    this.entregarPPForm.reset({ placa_definitiva: '', marbete: true, marbete_numero: '', fecha_entrega: '' });
    this.ppDrawer.set('entregar');
  }
  cerrarPP() { this.ppDrawer.set(null); }

  async guardarPPCrear() {
    this.crearPPForm.markAllAsTouched();
    if (this.crearPPForm.invalid || this.ppGuardando()) return;
    this.ppGuardando.set(true); this.ppError.set('');
    try {
      const v = this.crearPPForm.value;
      await this.vehiculosService.crearPlacaPP({
        vehiculo_id: this.vehiculoId,
        dealer: v.dealer?.trim() || null,
        placa_pp: v.placa_pp?.trim() || null,
        fecha_vencimiento: v.fecha_vencimiento || null,
        fecha_entrega_prometida: v.fecha_entrega_prometida || null,
        notas: v.notas?.trim() || null,
      });
      await this.cargarPlacaPP();
      this.toast.success(this.i18n.t('Placa provisional registrada'), 'Se inició el conteo del plazo.');
      this.ppDrawer.set(null);
    } catch (e: unknown) {
      this.ppError.set(e instanceof Error ? e.message : 'No se pudo registrar.');
    } finally { this.ppGuardando.set(false); }
  }

  async guardarPPAmpliar() {
    const pp = this.placaPP();
    this.ampliarPPForm.markAllAsTouched();
    if (!pp || this.ampliarPPForm.invalid || this.ppGuardando()) return;
    this.ppGuardando.set(true); this.ppError.set('');
    try {
      const v = this.ampliarPPForm.value;
      await this.vehiculosService.ampliarPlacaPP(pp.id, Number(v.dias), v.motivo?.trim() || null);
      await this.cargarPlacaPP();
      this.toast.success(this.i18n.t('Plazo ampliado'), 'Se re-agendó el vencimiento.');
      this.ppDrawer.set(null);
    } catch (e: unknown) {
      this.ppError.set(e instanceof Error ? e.message : 'No se pudo ampliar.');
    } finally { this.ppGuardando.set(false); }
  }

  async guardarPPEntregar() {
    const pp = this.placaPP();
    this.entregarPPForm.markAllAsTouched();
    if (!pp || this.entregarPPForm.invalid || this.ppGuardando()) return;
    this.ppGuardando.set(true); this.ppError.set('');
    try {
      const v = this.entregarPPForm.value;
      await this.vehiculosService.entregarPlacaPP({
        id: pp.id,
        placa_definitiva: v.placa_definitiva!.trim(),
        marbete: !!v.marbete,
        marbete_numero: v.marbete_numero?.trim() || null,
        fecha_entrega: v.fecha_entrega || null,
      });
      this.toast.success(this.i18n.t('Placa definitiva registrada'), 'Se registró la placa y el marbete DGII.');
      this.ppDrawer.set(null);
      // Recargar el vehículo (la placa cambió) + PP.
      try {
        const veh = await this.vehiculosService.getById(this.vehiculoId);
        if (veh) this.vehiculo.set(veh);
      } catch { /* best-effort */ }
      await this.cargarPlacaPP();
    } catch (e: unknown) {
      this.ppError.set(e instanceof Error ? e.message : 'No se pudo registrar la entrega.');
    } finally { this.ppGuardando.set(false); }
  }

  async openLlave(numero: 1 | 2) {
    if (!this.esElevado()) return;
    this.llaveEditando.set(numero);
    const actual = this.llaveSlot(numero);
    this.llaveForm.reset({
      ubicacion_tipo: actual.ubicacion_tipo,
      portador_usuario_id: actual.portador_usuario_id,
      ubicacion_detalle: actual.ubicacion_detalle ?? '',
      nota: '',
    });
    this.llaveDrawer.set(true);
    if (this.usuarios().length === 0) {
      try { this.usuarios.set(await this.conductoresService.getUsuariosVinculables()); } catch { /* picker vacío */ }
    }
  }
  closeLlave() { this.llaveDrawer.set(false); }

  async guardarLlave() {
    if (this.llaveGuardando()) return;
    if (this.llaveForm.invalid) { this.llaveForm.markAllAsTouched(); return; }
    const v = this.llaveForm.getRawValue();
    const tipo = v.ubicacion_tipo as LlaveUbicacion;
    if (tipo === 'chofer_asignado' && !v.portador_usuario_id) {
      this.toast.error(this.i18n.t('Falta el portador'), 'Elige quién lleva la llave.');
      return;
    }
    if (tipo === 'otro' && !v.ubicacion_detalle?.trim()) {
      this.toast.error(this.i18n.t('Falta el detalle'), 'Describe dónde está la llave.');
      return;
    }
    this.llaveGuardando.set(true);
    try {
      await this.vehiculosService.setLlave({
        vehiculo_id: this.vehiculoId,
        numero: this.llaveEditando(),
        ubicacion_tipo: tipo,
        portador_usuario_id: tipo === 'chofer_asignado' ? v.portador_usuario_id : null,
        ubicacion_detalle: tipo === 'otro' ? v.ubicacion_detalle?.trim() : null,
        nota: v.nota?.trim() || null,
      });
      await this.cargarLlaves();
      this.llaveDrawer.set(false);
      this.toast.success(this.i18n.t('Llave actualizada'), `Se registró el traspaso de la llave #${this.llaveEditando()}.`);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo registrar la llave.');
    } finally {
      this.llaveGuardando.set(false);
    }
  }

  // ── FASE 4 — accidentes / daños ──────────────────────────────
  private async cargarIncidencias() {
    try {
      const [acc, dan, mul] = await Promise.all([
        this.incidencias.accidentesPorVehiculo(this.vehiculoId),
        this.incidencias.danosPorVehiculo(this.vehiculoId),
        this.incidencias.multasPorVehiculo(this.vehiculoId),
      ]);
      this.accidentes.set(acc);
      this.danos.set(dan);
      this.multas.set(mul);
      // Resuelve URLs firmadas de actas AMET + fotos de daño + documentos de multa.
      const paths = [
        ...acc.map((a) => a.reporte_amet_path).filter(Boolean),
        ...dan.map((d) => d.foto_path).filter(Boolean),
        ...mul.map((m) => m.documento_path).filter(Boolean),
      ] as string[];
      const entries = await Promise.all(
        paths.map(async (p) => [p, await this.incidencias.signedUrl(p)] as const),
      );
      const map: Record<string, string> = {};
      for (const [p, url] of entries) if (url) map[p] = url;
      this.incMediaUrls.set(map);
    } catch {
      /* sin incidencias, no bloquea */
    }
  }

  incUrl(path: string | null | undefined): string | null {
    return path ? (this.incMediaUrls()[path] ?? null) : null;
  }
  faseLabel(f: string): string {
    return ACCIDENTE_FASES.find((x) => x.value === f)?.label ?? f;
  }
  origenLabel(o: string): string {
    return DANO_ORIGENES.find((x) => x.value === o)?.label ?? o;
  }
  multaEstadoMeta(estado: string) {
    return MULTA_ESTADOS.find((x) => x.value === estado) ?? { label: estado, badge: 'neutral' };
  }
  /** Accidentes con acta AMET (los que se muestran en el perfil del vehículo). */
  accidentesConActa = computed(() => this.accidentes().filter((a) => a.reporte_amet_path));

  openAccidente() {
    this.accForm.reset({ fecha: new Date().toISOString().slice(0, 10), fase: 'en_el_momento', descripcion: '', lesionados: 0, tercero_involucrado: '' });
    this.accFile = null;
    this.accDrawer.set(true);
  }
  onAccFile(e: Event) {
    this.accFile = (e.target as HTMLInputElement).files?.[0] ?? null;
  }
  async guardarAccidente() {
    if (this.incGuardando()) return;
    if (this.accForm.invalid) { this.accForm.markAllAsTouched(); return; }
    const uid = this.userService.profile()?.id;
    if (!uid) return;
    this.incGuardando.set(true);
    const v = this.accForm.getRawValue();
    try {
      await this.incidencias.crearAccidente(
        {
          vehiculo_id: this.vehiculoId,
          conductor_id: null,
          fecha: v.fecha!,
          fase: v.fase as AccidenteFase,
          descripcion: v.descripcion?.trim() || null,
          lesionados: v.lesionados ?? 0,
          tercero_involucrado: v.tercero_involucrado?.trim() || null,
        },
        uid,
        this.accFile,
      );
      this.accDrawer.set(false);
      await this.cargarIncidencias();
      this.toast.success(this.i18n.t('Accidente registrado'));
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo registrar el accidente.');
    } finally {
      this.incGuardando.set(false);
    }
  }

  openDano() {
    this.danoForm.reset({ zona: '', descripcion: '', origen: 'desconocido' });
    this.danoFile = null;
    this.danoDrawer.set(true);
  }
  onDanoFile(e: Event) {
    this.danoFile = (e.target as HTMLInputElement).files?.[0] ?? null;
  }
  async guardarDano() {
    if (this.incGuardando()) return;
    if (this.danoForm.invalid) { this.danoForm.markAllAsTouched(); return; }
    const uid = this.userService.profile()?.id;
    if (!uid) return;
    this.incGuardando.set(true);
    const v = this.danoForm.getRawValue();
    try {
      await this.incidencias.crearDano(
        {
          vehiculo_id: this.vehiculoId,
          zona: v.zona?.trim() || null,
          descripcion: v.descripcion?.trim() || null,
          origen: v.origen as DanoOrigen,
          accidente_id: null,
        },
        uid,
        this.danoFile,
      );
      this.danoDrawer.set(false);
      await this.cargarIncidencias();
      this.toast.success(this.i18n.t('Daño registrado'));
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo registrar el daño.');
    } finally {
      this.incGuardando.set(false);
    }
  }
}
