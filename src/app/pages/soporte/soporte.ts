import { ADJUNTO_ACCEPT, tamanoLegible, validarAdjunto } from '../../../shared/utils/reporte-adjunto.util';
import { Component, ChangeDetectionStrategy, inject, signal, computed, viewChild, OnInit, OnDestroy, DestroyRef } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ErrorVoz, ReportesUsuarioService, VozParaEnviar } from '../../../shared/services/reportes-usuario.service';
import { GrabadoraAudio } from '../../../shared/components/grabadora-audio/grabadora-audio';
import { UserService } from '../../core/services/user.service';
import { FormDrawer } from '../../../shared/components/form-drawer/form-drawer';
import { ErrorState } from '../../../shared/ui/error-state/error-state';
import { LightboxService } from '../../../shared/ui/lightbox/lightbox.service';
import { resolverFotoUrls, urlsEnOrden } from '../../../shared/utils/reporte-fotos.util';
import { ReporteAdjunto, ReporteUsuario, REPORTE_TIPO_LABELS, REPORTE_ESTADO_LABELS, ReporteTipo, ReporteVozEstado, ReporteVozEstructurado } from '../../../shared/models/reporte-usuario.model';
import { DonutChart, DonutDatum } from '../../../shared/ui/donut-chart/donut-chart';
import { BarChart, BarDatum } from '../../../shared/ui/bar-chart/bar-chart';
import { formatFechaHumana } from '../../../shared/utils/fecha.util';
import { comprimirImagen } from '../../../shared/utils/comprimir-imagen.util';
import { Skeleton } from '../../../shared/components/skeleton/skeleton';
import { Icon } from '../../../shared/ui/icon/icon';
import { BienvenidaService } from '../../../shared/services/bienvenida.service';
import { imagenesDePortapapeles } from '../../../shared/utils/clipboard-imagen.util';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../shared/i18n/i18n.service';

@Component({
  selector: 'app-soporte',
  imports: [ReactiveFormsModule, RouterLink, DonutChart, BarChart, Skeleton, Icon, TranslatePipe, FormDrawer, ErrorState, GrabadoraAudio],
  templateUrl: './soporte.html',
  styleUrl: './soporte.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Soporte implements OnInit, OnDestroy {
  private reportesService = inject(ReportesUsuarioService);
  private userService = inject(UserService);
  private bienvenida = inject(BienvenidaService);
  private lightbox = inject(LightboxService);
  protected i18n = inject(I18nService);

  formatFechaHora = formatFechaHumana; // U9

  readonly TIPO_LABELS = REPORTE_TIPO_LABELS;
  readonly ESTADO_LABELS = REPORTE_ESTADO_LABELS;
  readonly TIPOS: ReporteTipo[] = ['comentario', 'bug', 'sugerencia'];

  reportes = signal<ReporteUsuario[]>([]);
  loading = signal(true);
  error = signal<unknown>(null);
  saving = signal(false);
  saveError = signal('');
  sent = signal(false);
  /** EM3 — código del último reporte enviado (RP-00064). */
  codigoEnviado = signal('');

  // Fotos adjuntas al reporte (paridad con la app de campo).
  fotos = signal<{ file: File; preview: string }[]>([]);
  /** DX10 — documentos adjuntos (PDF/Word/Excel/CSV/TXT), máx. 5 y 10 MB c/u. */
  documentos = signal<File[]>([]);
  readonly adjuntoAccept = ADJUNTO_ACCEPT;
  readonly tamanoLegible = tamanoLegible;

  // ── Dashboard ────────────────────────────────────────────
  total = computed(() => this.reportes().length);
  resueltos = computed(() => this.reportes().filter((r) => r.estado === 'resuelto').length);

  porEstado = computed<DonutDatum[]>(() => {
    const colors: Record<string, string> = {
      abierto: '#64748b', en_progreso: '#1F4E79', resuelto: '#2D7D46', descartado: '#C0392B',
    };
    return (['abierto', 'en_progreso', 'resuelto', 'descartado'] as const)
      .map((e) => ({ label: this.ESTADO_LABELS[e], value: this.reportes().filter((r) => r.estado === e).length, color: colors[e] }))
      .filter((d) => d.value > 0);
  });

  porTipo = computed<BarDatum[]>(() => {
    const colors: Record<string, string> = { comentario: 'var(--sgc-primary)', bug: 'var(--sgc-danger)', sugerencia: 'var(--sgc-warning)' };
    return this.TIPOS.map((t) => ({ label: this.TIPO_LABELS[t], value: this.reportes().filter((r) => r.tipo === t).length, color: colors[t] })).filter(
      (d) => d.value > 0,
    );
  });

  form = new FormGroup({
    tipo: new FormControl<ReporteTipo>('comentario', { nonNullable: true, validators: [Validators.required] }),
    asunto: new FormControl('', [Validators.required, Validators.maxLength(150)]),
    descripcion: new FormControl('', [Validators.required, Validators.maxLength(2000)]),
  });

  // ── EL2 — «Cuéntalo con tu voz» ─────────────────────────────────────────────────────────────
  readonly MAX_SEGUNDOS_VOZ = 180;
  private grabadora = viewChild(GrabadoraAudio);
  vozBlob = signal<Blob | null>(null);
  vozUrl = signal<string | null>(null);
  vozDuracion = signal(0);
  vozProcesando = signal(false);
  vozAviso = signal('');
  vozTranscripcion = signal<string | null>(null);
  vozResumen = signal<ReporteVozEstructurado | null>(null);
  vozEstado = signal<ReporteVozEstado>('pendiente');

  onVozDuracion(s: number) { this.vozDuracion.set(s); }

  async onVozGrabada(blob: Blob) {
    this.limpiarVoz(false);
    this.vozBlob.set(blob);
    this.vozUrl.set(URL.createObjectURL(blob));
    this.vozProcesando.set(true);
    this.vozAviso.set('');
    try {
      // 1) voz → texto (exige consentimiento de IA: lo verifica el servidor)
      const texto = await this.reportesService.transcribirVoz(blob);
      if (!texto) {
        this.vozEstado.set('pendiente');
        this.vozAviso.set(this.i18n.t('No se entendió lo que dijiste. Puedes grabar de nuevo o enviar la nota así.'));
        return;
      }
      this.vozTranscripcion.set(texto);
      // 2) texto → reporte (la persona lo revisa y puede corregir antes de enviar)
      try {
        const r = await this.reportesService.estructurarVoz(texto);
        this.vozResumen.set(r);
        this.form.patchValue({ tipo: r.tipo, asunto: r.asunto, descripcion: r.descripcion });
      } catch {
        this.form.patchValue({ asunto: this.i18n.t('Reporte por voz'), descripcion: texto.slice(0, 1500) });
      }
      this.vozEstado.set('listo');
    } catch (e: unknown) {
      const code = e instanceof ErrorVoz ? e.code : '';
      this.vozEstado.set(code === 'sin_consentimiento_ia' ? 'sin_consentimiento' : 'pendiente');
      this.vozAviso.set(e instanceof Error ? this.i18n.t(e.message) : this.i18n.t('No pudimos convertir tu voz en texto. Envía la nota así y la completamos después.'));
    } finally {
      this.vozProcesando.set(false);
    }
  }

  regrabarVoz() {
    this.limpiarVoz(true);
  }

  private limpiarVoz(reiniciarGrabadora: boolean) {
    const u = this.vozUrl();
    if (u) URL.revokeObjectURL(u);
    this.vozBlob.set(null);
    this.vozUrl.set(null);
    this.vozDuracion.set(0);
    this.vozAviso.set('');
    this.vozTranscripcion.set(null);
    this.vozResumen.set(null);
    this.vozEstado.set('pendiente');
    if (reiniciarGrabadora) this.grabadora()?.reiniciar();
  }

  ngOnDestroy() {
    const u = this.vozUrl();
    if (u) URL.revokeObjectURL(u);
  }

  /** Replays the first-run guided tour: clear the flag and reload into the
   *  dashboard so the shell re-triggers it. */
  verGuia(): void {
    // CL3 — re-muestra la bienvenida (ventana + tour) sobre la página actual.
    this.bienvenida.verOtraVez();
  }

  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);

  async ngOnInit() {
    await this.load();
    // EM17 — un aviso «Tu reporte quedó resuelto» llega con ?id=: abre ese reporte (también si ya estabas aquí).
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((q) => this.abrirPorId(q.get('id')));
  }

  private abrirPorId(id: string | null) {
    if (!id || this.error()) return;
    const r = this.reportes().find((x) => x.id === id);
    if (r) void this.abrirDetalle(r);
    else this.saveError.set(this.i18n.t('Ese elemento ya no está.'));
  }

  // ── ED19 — detalle completo de un reporte propio (fotos, documentos, fechas, respuesta) ──
  detalleAbierto = signal(false);
  detalle = signal<ReporteUsuario | null>(null);
  detalleCargando = signal(false);
  detalleError = signal<unknown>(null);
  fotoUrls = signal<Record<string, string>>({});
  fotosFallidas = signal(0);
  descargaError = signal('');
  /** EL2 — la nota de voz del reporte abierto (URL firmada; solo la ve su autor y la administración). */
  detalleVozUrl = signal<string | null>(null);

  async abrirDetalle(r: ReporteUsuario) {
    this.detalle.set(r); // muestra de inmediato lo que ya tenemos
    this.detalleAbierto.set(true);
    this.detalleError.set(null);
    this.descargaError.set('');
    this.fotoUrls.set({});
    this.fotosFallidas.set(0);
    this.detalleVozUrl.set(null);
    this.detalleCargando.set(true);
    try {
      // Versión fresca: estado, respuesta del equipo, fotos y adjuntos al día.
      const fresco = await this.reportesService.getReporte(r.id);
      this.detalle.set(fresco);
      this.detalleCargando.set(false);
      if (fresco.origen === 'voz' && fresco.voz_audio_path && !fresco.voz_audio_borrado_en) {
        this.reportesService.getAudioUrl(fresco.voz_audio_path).then((u) => this.detalleVozUrl.set(u), () => undefined);
      }
      await this.cargarFotos();
    } catch (e: unknown) {
      this.detalleError.set(e ?? new Error('No se pudo cargar el reporte.'));
    } finally {
      this.detalleCargando.set(false);
    }
  }

  /** Firma las URLs de las fotos; un fallo no rompe la tarjeta ni el detalle: queda «Reintentar». */
  async cargarFotos() {
    const fotos = this.detalle()?.fotos ?? [];
    const r = await resolverFotoUrls(fotos, (p) => this.reportesService.getSignedUrl(p));
    this.fotoUrls.set(r.urls);
    this.fotosFallidas.set(r.fallidas.length);
  }

  verFoto(index: number) {
    const d = this.detalle();
    if (!d) return;
    const fotos = d.fotos ?? [];
    const urls = urlsEnOrden(fotos, this.fotoUrls());
    if (!urls.length) return;
    // el índice se mapea a la lista de URLs disponibles (las fallidas no ocupan lugar)
    const antes = fotos.slice(0, index).filter((f) => !!this.fotoUrls()[f.id]).length;
    this.lightbox.abrirGaleria(urls, antes, d.asunto);
  }

  fotoDisponible(id: string): boolean {
    return !!this.fotoUrls()[id];
  }

  async descargarAdjunto(a: ReporteAdjunto) {
    this.descargaError.set('');
    try {
      const url = await this.reportesService.getAdjuntoUrl(a.storage_path, a.nombre_original);
      window.open(url, '_blank', 'noopener');
    } catch {
      this.descargaError.set(this.i18n.t('No se pudo descargar el documento. Inténtalo de nuevo.'));
    }
  }

  // EH7a — editar un reporte propio mientras siga abierto y sin tomar
  editando = signal(false);
  guardandoEdicion = signal(false);
  edicionError = signal('');
  formEdicion = new FormGroup({
    asunto: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
    descripcion: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  puedeEditar = (d: ReporteUsuario) => d.estado === 'abierto' && !d.asignado_a;

  iniciarEdicion(d: ReporteUsuario) {
    this.formEdicion.setValue({ asunto: d.asunto, descripcion: d.descripcion });
    this.edicionError.set('');
    this.editando.set(true);
  }

  async guardarEdicion() {
    const d = this.detalle();
    if (!d || this.formEdicion.invalid) return;
    this.guardandoEdicion.set(true);
    this.edicionError.set('');
    try {
      const v = this.formEdicion.getRawValue();
      await this.reportesService.editarMio(d.id, v.asunto, v.descripcion);
      this.editando.set(false);
      await this.abrirDetalle(d);
      await this.load();
    } catch (e: unknown) {
      this.edicionError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo guardar el cambio.'));
    } finally {
      this.guardandoEdicion.set(false);
    }
  }

  cerrarDetalle() {
    this.editando.set(false);
    this.detalleAbierto.set(false);
  }

  private async load() {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.reportes.set(await this.reportesService.getMisReportes());
    } catch (e: unknown) {
      this.error.set(e ?? new Error('Error al cargar tus reportes.'));
    } finally {
      this.loading.set(false);
    }
  }

  onDocumentos(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    const rechazos: string[] = [];
    for (const f of files) {
      const motivo = validarAdjunto(f, this.documentos().length);
      if (motivo) {
        rechazos.push(`${f.name}: ${this.i18n.t(motivo === 'tipo' ? 'tipo no permitido (PDF, Word, Excel, CSV o TXT)' : motivo === 'tamano' ? 'supera los 10 MB' : motivo === 'cupo' ? 'máximo 5 documentos' : 'archivo vacío')}`);
        continue;
      }
      this.documentos.update((l) => [...l, f]);
    }
    this.saveError.set(rechazos.join(' · '));
  }

  quitarDocumento(i: number) {
    this.documentos.update((l) => l.filter((_, idx) => idx !== i));
  }

  async onFotos(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    await this.agregarFotos(files);
  }

  /** CS2 — pegar una captura (Ctrl+V) en cualquier parte del formulario la adjunta,
   *  sin tener que guardarla en una carpeta primero y elegirla con el picker. */
  async onPaste(event: ClipboardEvent) {
    const imgs = imagenesDePortapapeles(event);
    if (!imgs.length) return;
    event.preventDefault();
    await this.agregarFotos(imgs);
  }

  /** CS2 — arrastrar y soltar una captura en la zona de fotos. */
  onDragOver(event: DragEvent) {
    event.preventDefault();
  }
  async onDrop(event: DragEvent) {
    event.preventDefault();
    await this.agregarFotos(imagenesDePortapapeles(event));
  }

  private async agregarFotos(files: File[]) {
    for (const file of files) {
      const comprimida = await comprimirImagen(file);
      this.fotos.update((list) => [...list, { file: comprimida, preview: URL.createObjectURL(comprimida) }]);
    }
  }

  quitarFoto(i: number) {
    const f = this.fotos()[i];
    if (f) URL.revokeObjectURL(f.preview);
    this.fotos.update((list) => list.filter((_, idx) => idx !== i));
  }

  async onSave() {
    // EL2 — con una nota de voz sin transcribir, el servidor completa el reporte después: se envía con un texto provisional.
    if (this.vozBlob() && this.vozEstado() !== 'listo') {
      if (!this.form.value.asunto?.trim()) this.form.patchValue({ asunto: this.i18n.t('Reporte por voz') });
      if (!this.form.value.descripcion?.trim()) this.form.patchValue({ descripcion: this.i18n.t('Nota de voz: la transcripción se agrega en unos minutos.') });
    }
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving() || this.vozProcesando()) return;

    const usuarioId = this.userService.profile()?.id;
    if (!usuarioId) return;

    this.saving.set(true);
    this.saveError.set('');
    this.sent.set(false);

    try {
      const created = await this.reportesService.crear(
        {
          usuario_id: usuarioId,
          tipo: this.form.value.tipo!,
          asunto: this.form.value.asunto!.trim(),
          descripcion: this.form.value.descripcion!.trim(),
        },
        this.fotos().map((f) => f.file),
        this.documentos(),
        this.vozParaEnviar(),
      );
      this.reportes.update((list) => [created, ...list]);
      this.codigoEnviado.set(created.codigo ?? '');
      this.documentos.set([]);
      if (created.adjuntosFallidos?.length) {
        this.saveError.set(this.i18n.t('El reporte se envió, pero estos documentos no se pudieron subir') + ': ' + created.adjuntosFallidos.join(', '));
      }
      this.form.reset({ tipo: 'comentario', asunto: '', descripcion: '' });
      for (const f of this.fotos()) URL.revokeObjectURL(f.preview);
      this.fotos.set([]);
      this.limpiarVoz(true);
      this.sent.set(true);
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : this.i18n.t('Error al enviar tu reporte.'));
    } finally {
      this.saving.set(false);
    }
  }

  private vozParaEnviar(): VozParaEnviar | null {
    const blob = this.vozBlob();
    if (!blob) return null;
    return {
      blob, duracionS: this.vozDuracion(), transcripcion: this.vozTranscripcion(), resumen: this.vozResumen(),
      estado: this.vozEstado(),
    };
  }

  get f() {
    return this.form.controls;
  }
}
