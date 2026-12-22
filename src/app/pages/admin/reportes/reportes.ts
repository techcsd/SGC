import { tamanoLegible } from '../../../../shared/utils/reporte-adjunto.util';
import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ReportesUsuarioService } from '../../../../shared/services/reportes-usuario.service';
import { UserService } from '../../../core/services/user.service';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { LightboxService } from '../../../../shared/ui/lightbox/lightbox.service';
import {
  ReporteUsuario,
  ReporteFoto,
  ReporteAdjunto,
  ReporteEstado,
  ReporteTipo,
  ReporteIaResumen,
  REPORTE_TIPO_LABELS,
  REPORTE_ESTADO_LABELS,
} from '../../../../shared/models/reporte-usuario.model';
import { NotasService } from '../../../../shared/services/notas.service';
import { formatFechaMedia, formatFechaHumana } from '../../../../shared/utils/fecha.util';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { Paginator } from '../../../../shared/ui/paginator/paginator';
import { Icon } from '../../../../shared/ui/icon/icon';

import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { localeActual } from '../../../../shared/i18n/locale.util';
@Component({
  selector: 'app-admin-reportes',
  imports: [ReactiveFormsModule, FormDrawer, Skeleton, Paginator, TranslatePipe, Icon],
  templateUrl: './reportes.html',
  styleUrl: './reportes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminReportes implements OnInit {
  private reportesService = inject(ReportesUsuarioService);
  protected i18n = inject(I18nService);
  private userService = inject(UserService);
  private lightbox = inject(LightboxService);

  readonly TIPO_LABELS = REPORTE_TIPO_LABELS;
  readonly ESTADO_LABELS = REPORTE_ESTADO_LABELS;

  formatFecha = formatFechaMedia; // U9
  formatFechaHora = formatFechaHumana; // U9

  reportes = signal<ReporteUsuario[]>([]);
  loading = signal(true);
  error = signal('');
  saving = signal(false);
  saveError = signal('');

  // ── Filters ──────────────────────────────────────────────
  filterEstado = signal<'all' | ReporteEstado>('all');
  filterTipo = signal<'all' | ReporteTipo>('all');
  /** EL2 — «Solo con voz». */
  filterVoz = signal(false);
  searchQuery = signal('');

  // ── Pagination ───────────────────────────────────────────
  page = signal(1);
  readonly PAGE_SIZE = 20;

  // ── Drawer ───────────────────────────────────────────────
  drawerOpen = signal(false);
  selected = signal<ReporteUsuario | null>(null);
  /** Resolved signed URLs for the selected report's photos, keyed by foto id. */
  fotoUrls = signal<Map<string, string>>(new Map());

  form = new FormGroup({
    estado: new FormControl<ReporteEstado>('abierto', { nonNullable: true, validators: [Validators.required] }),
    respuesta_admin: new FormControl(''),
  });

  currentUserId = computed(() => this.userService.profile()?.id ?? null);

  /** The reports this admin is actively working on right now — surfaced separately for visibility. */
  misEnProgreso = computed(() =>
    this.reportes().filter((r) => r.estado === 'en_progreso' && r.asignado_a === this.currentUserId()),
  );

  filtered = computed(() => {
    const estado = this.filterEstado();
    const tipo = this.filterTipo();
    const q = this.searchQuery().toLowerCase().trim();
    return this.reportes().filter((r) => {
      if (estado !== 'all' && r.estado !== estado) return false;
      if (tipo !== 'all' && r.tipo !== tipo) return false;
      if (this.filterVoz() && r.origen !== 'voz') return false;
      const masDe = this.filterMasDeHoras();
      if (masDe > 0 && Date.now() - new Date(r.created_at).getTime() < masDe * 3600_000) return false;
      // EM3 — también por código: «RP-61», «rp-00061» o «61».
      const qNum = q.replace(/\D/g, '');
      const porCodigo = !!qNum && /^(rp)?[-\s]?\d+$/.test(q) && Number(r.codigo.replace(/\D/g, '')) === Number(qNum);
      if (q && !porCodigo && !r.codigo.toLowerCase().includes(q) && !r.asunto.toLowerCase().includes(q) && !(r.usuario?.nombre ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  });

  paginated = computed(() => {
    const start = (this.page() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  drawerTitle = computed(() => {
    const r = this.selected();
    return r ? `${r.codigo} · ${r.asunto}` : this.i18n.t('Reporte');
  });

  private route = inject(ActivatedRoute);
  /** EM11.6 — «más de N horas sin responder» (llega por ?mas_de=48h desde Mi agente). */
  filterMasDeHoras = signal(0);

  async ngOnInit() {
    const qp = this.route.snapshot.queryParamMap;
    const est = qp.get('estado');
    if (est && ['abierto', 'en_progreso', 'resuelto', 'descartado'].includes(est)) this.filterEstado.set(est as ReporteEstado);
    const masDe = Number((qp.get('mas_de') ?? '').replace(/\D/g, ''));
    if (masDe > 0) this.filterMasDeHoras.set(masDe);
    await this.load();
    // EM17 — ?id= abre el detalle del reporte al llegar.
    const id = qp.get('id');
    const r = id ? this.reportes().find((x) => x.id === id || x.codigo === id) : undefined;
    if (r) this.openDetail(r);
  }

  private async load() {
    this.loading.set(true);
    this.error.set('');
    try {
      this.reportes.set(await this.reportesService.getAll());
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al cargar los reportes.');
    } finally {
      this.loading.set(false);
    }
  }

  onSearch(value: string) {
    this.searchQuery.set(value);
    this.page.set(1);
  }

  onFilterEstado(value: string) {
    this.filterEstado.set(value as 'all' | ReporteEstado);
    this.page.set(1);
  }

  onFilterVoz(on: boolean) {
    this.filterVoz.set(on);
    this.page.set(1);
  }

  onFilterTipo(value: string) {
    this.filterTipo.set(value as 'all' | ReporteTipo);
    this.page.set(1);
  }

  async tomar(r: ReporteUsuario) {
    const adminId = this.currentUserId();
    if (!adminId) return;
    this.reportes.update((list) =>
      list.map((x) => (x.id === r.id ? { ...x, estado: 'en_progreso', asignado_a: adminId } : x)),
    );
    try {
      await this.reportesService.tomar(r.id, adminId);
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al tomar el reporte.');
      await this.load();
    }
  }

  // CX4 — toda la fila/tarjeta abre el detalle; accesible por teclado (Enter/Espacio).
  onRowKeydown(e: KeyboardEvent, r: ReporteUsuario) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      this.openDetail(r);
    }
  }

  openDetail(r: ReporteUsuario) {
    this.selected.set(r);
    this.saveError.set('');
    this.form.reset({ estado: r.estado, respuesta_admin: r.respuesta_admin ?? '' });
    this.fotoUrls.set(new Map());
    this.iaResumen.set(r.ia_resumen ?? null);
    this.iaError.set('');
    this.vozUrl.set(null);
    this.vozVelocidad.set(1);
    this.drawerOpen.set(true);
    void this.resolveFotoUrls(r.fotos ?? []);
    if (r.origen === 'voz' && r.voz_audio_path && !r.voz_audio_borrado_en) void this.cargarAudio(r.voz_audio_path);
  }

  // ── EL2 — nota de voz del reporte: reproductor (1×/1,5×/2×); el resumen y la transcripción salen del propio reporte ──
  vozUrl = signal<string | null>(null);
  vozError = signal('');
  vozVelocidad = signal(1);
  readonly VELOCIDADES = [1, 1.5, 2];

  private async cargarAudio(path: string) {
    this.vozError.set('');
    try {
      this.vozUrl.set(await this.reportesService.getAudioUrl(path));
    } catch {
      this.vozError.set(this.i18n.t('No se pudo cargar el audio. Inténtalo de nuevo.'));
    }
  }

  cambiarVelocidad(v: number, audio: HTMLAudioElement) {
    this.vozVelocidad.set(v);
    audio.playbackRate = v;
  }

  // ── DB6 — «Resumir para ronda» (IA) ──────────────────────────────────────────
  iaResumen = signal<ReporteIaResumen | null>(null);
  resumiendo = signal(false);
  iaError = signal('');
  guardandoNota = signal(false);
  private notasSvc = inject(NotasService);

  async resumir(forzar = false) {
    const r = this.selected();
    if (!r || this.resumiendo()) return;
    this.resumiendo.set(true);
    this.iaError.set('');
    try {
      const { resumen } = await this.reportesService.resumir(r.id, forzar);
      this.iaResumen.set(resumen);
      this.reportes.update((list) => list.map((x) => (x.id === r.id ? { ...x, ia_resumen: resumen } : x)));
    } catch (e: unknown) {
      this.iaError.set(e instanceof Error ? e.message : 'No se pudo resumir el reporte.');
    } finally {
      this.resumiendo.set(false);
    }
  }

  async copiar(texto: string | null, que: string) {
    if (!texto) return;
    try {
      await navigator.clipboard.writeText(texto);
      this.saveError.set('');
      this.iaError.set(`✓ ${que} copiado al portapapeles.`);
      setTimeout(() => { if (this.iaError().startsWith('✓')) this.iaError.set(''); }, 2500);
    } catch {
      this.iaError.set('El navegador bloqueó el portapapeles.');
    }
  }

  /** DB6 — agrega el resumen a la nota «Ronda próxima — <mes>» de Dev notes
   *  (grupo «Ronda próxima»), con el link al reporte al final. */
  async guardarEnDevNotes() {
    const r = this.selected();
    const resumen = this.iaResumen();
    const miId = this.currentUserId();
    if (!r || !resumen || !miId || this.guardandoNota()) return;
    this.guardandoNota.set(true);
    try {
      const mes = new Date().toLocaleDateString(localeActual(this.i18n.idioma()), { month: 'long', year: 'numeric' });
      const titulo = `Ronda próxima — ${mes}`;
      const notas = await this.notasSvc.getMisNotas(miId, false, 'dev');
      const existente = notas.find((n) => (n.titulo ?? '').trim() === titulo);
      const bloque = [
        `## ${r.codigo} — ${r.asunto}`,
        resumen.resumen_ronda,
        resumen.es_hotfix ? `**Parece hotfix:** ${resumen.motivo}` : '',
        `[Abrir en Administración › Reportes](/admin/reportes)`,
      ].filter(Boolean).join('\n\n');
      const contenido = existente?.contenido ? `${existente.contenido}\n\n---\n\n${bloque}` : bloque;
      const notaId = existente?.id ?? crypto.randomUUID();
      await this.notasSvc.guardarNota({
        id: notaId, titulo, contenido,
        color: existente?.color ?? null,
        pinned: existente?.pinned ?? false,
        archivada: false,
        ambito: 'dev',
        formato: 'markdown',
      });
      // Grupo «Ronda próxima» (se crea una vez; mover es idempotente).
      try {
        const grupos = await this.notasSvc.getGrupos();
        let grupo = grupos.find((g) => g.nombre === 'Ronda próxima');
        if (!grupo) grupo = await this.notasSvc.crearGrupo('Ronda próxima', null, miId);
        await this.notasSvc.moverNotaAGrupo(notaId, grupo.id);
      } catch { /* la nota ya quedó guardada; el grupo es cosmético */ }
      this.iaError.set(`✓ Guardado en Dev notes › «${titulo}».`);
      setTimeout(() => { if (this.iaError().startsWith('✓')) this.iaError.set(''); }, 3500);
    } catch (e: unknown) {
      this.iaError.set(e instanceof Error ? e.message : 'No se pudo guardar en Dev notes.');
    } finally {
      this.guardandoNota.set(false);
    }
  }

  private async resolveFotoUrls(fotos: ReporteFoto[]) {
    const entries = await Promise.all(
      fotos.map(async (f) => {
        try {
          return [f.id, await this.reportesService.getSignedUrl(f.storage_path)] as const;
        } catch {
          return [f.id, ''] as const;
        }
      }),
    );
    this.fotoUrls.set(new Map(entries));
  }

  /** DX10 — descarga un documento adjunto con su nombre original. */
  async descargarAdjunto(a: ReporteAdjunto) {
    try {
      const url = await this.reportesService.getAdjuntoUrl(a.storage_path, a.nombre_original);
      window.open(url, '_blank', 'noopener');
    } catch (e) {
      this.saveError.set(this.i18n.t('No se pudo descargar el documento') + (e instanceof Error ? ': ' + e.message : ''));
    }
  }
  readonly tamanoLegible = tamanoLegible;

  getFotoUrl(f: ReporteFoto): string {
    return this.fotoUrls().get(f.id) ?? '';
  }

  // CX5 — abre el visor de pantalla completa compartido (shared/ui/lightbox) en vez
  // de la pestaña nueva de antes; con flechas/contador si el reporte trae varias.
  verFoto(index: number) {
    const r = this.selected();
    if (!r) return;
    const urls = (r.fotos ?? []).map((f) => this.getFotoUrl(f)).filter(Boolean);
    if (!urls.length) return;
    this.lightbox.abrirGaleria(urls, index, r.asunto);
  }

  closeDrawer() {
    this.drawerOpen.set(false);
  }

  // EH7a — marcar como duplicado de otro reporte
  duplicadoDe = signal('');
  candidatosDuplicado = computed(() => {
    const r = this.selected();
    return this.reportes().filter((x) => x.id !== r?.id && x.estado !== 'descartado').slice(0, 200);
  });

  async marcarDuplicado() {
    const r = this.selected();
    const original = this.duplicadoDe();
    if (!r || !original || this.saving()) return;
    this.saving.set(true);
    this.saveError.set('');
    try {
      await this.reportesService.marcarDuplicado(r.id, original);
      this.duplicadoDe.set('');
      await this.load();
      this.drawerOpen.set(false);
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al guardar.');
    } finally {
      this.saving.set(false);
    }
  }

  async onSave() {
    if (this.saving()) return;
    const r = this.selected();
    if (!r) return;

    this.saving.set(true);
    this.saveError.set('');

    try {
      await this.reportesService.actualizarEstado(r.id, {
        estado: this.form.value.estado!,
        respuesta_admin: this.form.value.respuesta_admin?.trim() || null,
      });
      await this.load();
      this.drawerOpen.set(false);
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al guardar.');
    } finally {
      this.saving.set(false);
    }
  }

  get f() {
    return this.form.controls;
  }
}
