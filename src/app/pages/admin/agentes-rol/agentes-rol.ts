import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { AgentePersonalService } from '../../../../shared/services/agente-personal.service';
import {
  AgenteEntregable, DETECTORES, DETECTOR_LABEL, Detector, FRECUENCIAS, Frecuencia, RolConAgentes, TIPO_INFORME_LABEL,
} from '../../../../shared/models/agente-personal.model';
import { DIAS_CORTOS, diasTexto, frecuenciaTexto, horaCorta, horaValida } from '../../../../shared/utils/agente-personal.util';
import { ToastService } from '../../../../shared/services/toast.service';
import { Badge } from '../../../../shared/ui/badge/badge';
import { Icon } from '../../../../shared/ui/icon/icon';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

/**
 * EK1 (PROMPT-174 F3) — Administración › Agentes por rol. Cada rol tiene una plantilla; cada persona recibe su agente con
 * esa plantilla. Admin ve y edita la CONFIGURACIÓN (entregables, tope diario, hora editable); NO ve recordatorios ni
 * preguntas de nadie (la RLS lo impide). La autonomía es solo lectura: la define el sistema, no se amplía desde aquí.
 * Las filas `semilla_ek` son PROPUESTA hasta que un admin las confirma.
 *
 * TODO (pendiente de OK visual): maqueta «EK1 · Admin › Agentes por rol»; aquí van los tokens v2 de la app.
 */
@Component({
  selector: 'app-admin-agentes-rol',
  imports: [ReactiveFormsModule, Badge, Icon, ErrorState, Skeleton, TranslatePipe],
  templateUrl: './agentes-rol.html',
  styleUrl: './agentes-rol.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminAgentesRol implements OnInit {
  private service = inject(AgentePersonalService);
  private toast = inject(ToastService);
  private fb = inject(FormBuilder);
  protected i18n = inject(I18nService);

  roles = signal<RolConAgentes[]>([]);
  costos = signal<Map<number, number> | null>(null);
  cargando = signal(true);
  loadError = signal<unknown>(null);
  rolId = signal<number | null>(null);
  entregables = signal<AgenteEntregable[]>([]);
  cargandoEntregables = signal(false);
  ocupado = signal(false);

  rol = computed(() => this.roles().find((r) => r.id === this.rolId()) ?? null);
  plantilla = computed(() => this.rol()?.plantilla ?? null);
  costoRol = computed(() => {
    const m = this.costos();
    const id = this.rolId();
    if (!m || id === null) return null;
    return m.get(id) ?? 0;
  });
  nombreRol = (id: number | null) => this.roles().find((r) => r.id === id)?.nombre ?? '—';

  readonly detectores = DETECTORES;
  readonly detectorLabel = DETECTOR_LABEL;
  readonly frecuencias = FRECUENCIAS;
  readonly tipoLabel = TIPO_INFORME_LABEL;
  readonly diasOpciones = [1, 2, 3, 4, 5, 6, 7];
  readonly diaCorto = DIAS_CORTOS;
  horaCorta = horaCorta;
  frecuenciaTexto = frecuenciaTexto;

  // Ajustes de plantilla (tope + hora editable por la persona)
  tope = new FormControl(0.5, { nonNullable: true, validators: [Validators.min(0), Validators.max(100)] });
  puedeHora = new FormControl(true, { nonNullable: true });

  // Formulario de entregable
  editando = signal<AgenteEntregable | 'nuevo' | null>(null);
  form = this.fb.nonNullable.group({
    nombre: ['', [Validators.required, Validators.maxLength(120)]],
    frecuencia: ['diaria' as Frecuencia],
    dias: [[1, 2, 3, 4, 5, 6] as number[]],
    diaMes: [1],
    hora_limite: ['17:00'],
    detector: ['manual' as Detector],
    espera_rol_id: [null as number | null],
  });
  errorForm = signal('');

  async ngOnInit() {
    await this.cargar();
  }

  async cargar() {
    this.cargando.set(true);
    this.loadError.set(null);
    try {
      this.roles.set(await this.service.rolesConAgentes());
      // El costo es informativo: si la RLS lo bloquea se muestra «—» (no se amplían permisos).
      this.costos.set(await this.service.costoMesPorRol().catch(() => null));
      if (this.rolId() === null && this.roles().length) await this.elegirRol(this.roles()[0].id);
      else if (this.rolId() !== null) await this.elegirRol(this.rolId()!);
    } catch (e) {
      this.loadError.set(e);
    } finally {
      this.cargando.set(false);
    }
  }

  async elegirRol(id: number) {
    this.rolId.set(id);
    this.editando.set(null);
    const p = this.plantilla();
    this.tope.setValue(Number(p?.tope_diario_usd ?? 0.5));
    this.puedeHora.setValue(p?.persona_puede_cambiar_hora ?? true);
    this.cargandoEntregables.set(true);
    try {
      this.entregables.set(await this.service.entregablesDeRol(id));
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudieron cargar los entregables'));
      this.entregables.set([]);
    } finally {
      this.cargandoEntregables.set(false);
    }
  }

  /** Corre una escritura admin con candado y recarga el rol; `false` si falló (ya avisó). */
  private async escribir(fn: () => Promise<void>, errorTitulo: string, exito: string): Promise<boolean> {
    if (this.ocupado()) return false;
    this.ocupado.set(true);
    try {
      await fn();
      this.toast.success(this.i18n.t(exito));
      return true;
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t(errorTitulo));
      return false;
    } finally {
      this.ocupado.set(false);
    }
  }

  private async recargarRol() {
    this.roles.set(await this.service.rolesConAgentes());
    const id = this.rolId();
    if (id !== null) this.entregables.set(await this.service.entregablesDeRol(id));
  }

  async guardarPlantilla() {
    const id = this.rolId();
    const tope = Number(this.tope.value);
    if (id === null || !this.plantilla() || this.tope.invalid || isNaN(tope)) return;
    const ok = await this.escribir(
      () => this.service.plantillaGuardar(id, { tope_diario_usd: tope, persona_puede_cambiar_hora: this.puedeHora.value }),
      'No se pudo guardar la plantilla',
      'Plantilla guardada',
    );
    if (ok) await this.recargarRol();
  }

  async confirmarPlantilla() {
    const id = this.rolId();
    if (id === null) return;
    const ok = await this.escribir(() => this.service.plantillaConfirmar(id), 'No se pudo confirmar la plantilla', 'Plantilla confirmada');
    if (ok) await this.recargarRol();
  }

  // ── Entregables ──
  nuevoEntregable() {
    this.errorForm.set('');
    this.form.reset({ nombre: '', frecuencia: 'diaria', dias: [1, 2, 3, 4, 5, 6], diaMes: 1, hora_limite: '17:00', detector: 'manual', espera_rol_id: null });
    this.editando.set('nuevo');
  }

  editarEntregable(e: AgenteEntregable) {
    this.errorForm.set('');
    this.form.reset({
      nombre: e.nombre,
      frecuencia: e.frecuencia,
      dias: e.frecuencia === 'mensual' ? [1, 2, 3, 4, 5, 6] : [...(e.dias ?? [])],
      diaMes: e.frecuencia === 'mensual' ? (e.dias?.[0] ?? 1) : 1,
      hora_limite: horaCorta(e.hora_limite),
      detector: e.detector,
      espera_rol_id: e.espera_rol_id,
    });
    this.editando.set(e);
  }

  alternarDia(d: number) {
    const dias = this.form.controls.dias.value;
    this.form.controls.dias.setValue(dias.includes(d) ? dias.filter((x) => x !== d) : [...dias, d].sort((a, b) => a - b));
  }

  async guardarEntregable() {
    const id = this.rolId();
    const v = this.form.getRawValue();
    if (id === null) return;
    if (this.form.controls.nombre.invalid) { this.errorForm.set('Escribe el nombre del entregable.'); return; }
    if (!horaValida(v.hora_limite)) { this.errorForm.set('Escribe una hora límite válida.'); return; }
    let dias = v.dias;
    if (v.frecuencia === 'mensual') {
      const d = Math.trunc(Number(v.diaMes));
      if (!(d >= 1 && d <= 31)) { this.errorForm.set('El día del mes debe estar entre 1 y 31.'); return; }
      dias = [d];
    } else if (v.frecuencia === 'por_evento') {
      dias = [];
    } else if (dias.length === 0) {
      this.errorForm.set('Elige al menos un día.');
      return;
    }
    this.errorForm.set('');
    const actual = this.editando();
    const ok = await this.escribir(
      () => this.service.entregableGuardar({
        id: actual && actual !== 'nuevo' ? actual.id : undefined,
        rol_id: id,
        nombre: v.nombre.trim(),
        frecuencia: v.frecuencia,
        dias,
        hora_limite: v.hora_limite,
        detector: v.detector,
        espera_rol_id: v.espera_rol_id,
        activo: actual && actual !== 'nuevo' ? actual.activo : true,
      }),
      'No se pudo guardar el entregable',
      'Entregable guardado',
    );
    if (ok) {
      this.editando.set(null);
      await this.recargarRol();
    }
  }

  async alternarActivo(e: AgenteEntregable) {
    const ok = await this.escribir(
      () => this.service.entregableActivo(e.id, !e.activo),
      'No se pudo cambiar el entregable',
      e.activo ? 'Entregable desactivado' : 'Entregable activado',
    );
    if (ok) await this.recargarRol();
  }

  async confirmarEntregable(e: AgenteEntregable) {
    const ok = await this.escribir(() => this.service.entregableConfirmar(e.id), 'No se pudo confirmar el entregable', 'Entregable confirmado');
    if (ok) await this.recargarRol();
  }

  /** «Lun–sáb», «Viernes», «Día 5 de cada mes», «Al ocurrir» según la frecuencia. */
  cadaCuanto(e: AgenteEntregable): string {
    if (e.frecuencia === 'por_evento') return this.i18n.t('Al ocurrir');
    if (e.frecuencia === 'mensual') return this.i18n.t('Día {n} de cada mes', { n: e.dias?.[0] ?? 1 });
    return diasTexto(e.dias ?? [], (s) => this.i18n.t(s));
  }

  /** «Lun–vie · 18:00» de un reporte de la plantilla, traducido. */
  reporteDias(d: number[]): string {
    return diasTexto(d, (s) => this.i18n.t(s));
  }

  private readonly autonomiaTexto: Record<string, string> = {
    recordar: 'Recordar', avisar: 'Avisar', preguntar: 'Preguntar a otros agentes y personas', insistir: 'Insistir',
    responder_con_hechos: 'Responder con datos permitidos', reportes: 'Armar reportes',
    tareas: 'Crear tareas', requisiciones: 'Crear requisiciones', mensajes: 'Escribir mensajes', reuniones: 'Crear reuniones',
    inventario: 'Inventario', conduces: 'Conduces', dinero: 'Dinero', aprobar: 'Aprobar', borrar: 'Borrar',
  };

  autonomiaEtiqueta(clave: string): string {
    return this.autonomiaTexto[clave] ?? clave;
  }

  usd(n: number | null): string {
    return n === null ? '—' : `US$${n.toFixed(2)}`;
  }

  /** Claves de autonomía con su etiqueta humana (solo lectura). */
  readonly autonomiaGrupos: { clave: 'solo' | 'borrador' | 'nunca'; titulo: string; marca: string; variante: 'success' | 'warning' | 'danger' }[] = [
    { clave: 'solo', titulo: 'Lo hace solo', marca: 'Sí', variante: 'success' },
    { clave: 'borrador', titulo: 'Solo como borrador (la persona confirma)', marca: 'OK', variante: 'warning' },
    { clave: 'nunca', titulo: 'Nunca', marca: 'No', variante: 'danger' },
  ];
}
