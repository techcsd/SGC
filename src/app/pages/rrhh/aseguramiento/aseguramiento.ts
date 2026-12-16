import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import JSZip from 'jszip';
import { PersonalDocumentosService } from '../../../../shared/services/personal-documentos.service';
import {
  AseguramientoFila, AseguramientoSolicitudEstado, ASEGURAMIENTO_ESTADO_LABEL,
} from '../../../../shared/models/personal-obra.model';
import { ToastService } from '../../../../shared/services/toast.service';
import { TelemetryService } from '../../../../shared/services/telemetry.service';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { ExportExcel, ExportColumn } from '../../../../shared/components/export-excel/export-excel';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { formatFechaDisplay } from '../../../../shared/utils/fecha.util';

const FILTROS: { id: string; label: string; estados: AseguramientoSolicitudEstado[] | null }[] = [
  { id: 'abiertas', label: 'Por atender', estados: ['por_asegurar', 'faltan_datos', 'baja_pendiente'] },
  { id: 'enviado', label: 'Enviadas', estados: ['enviado'] },
  { id: 'asegurado', label: 'Aseguradas', estados: ['asegurado'] },
  { id: 'cerradas', label: 'Rechazadas / de baja', estados: ['rechazado', 'dado_de_baja'] },
  { id: 'todas', label: 'Todas', estados: null },
];

/**
 * EJ6 — RRHH › Aseguramiento: la bandeja de las solicitudes de póliza (altas y bajas) que antes llegaban por WhatsApp.
 * Muestra SOLO datos de aseguramiento (nombre, documento, cargo, obra, fecha de nacimiento, tarifa) y los documentos ligados
 * (cédula, contrato firmado): no abre todo Personal de obra.
 */
@Component({
  selector: 'app-rrhh-aseguramiento',
  imports: [FormDrawer, ExportExcel, TranslatePipe],
  templateUrl: './aseguramiento.html',
  styleUrl: './aseguramiento.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RrhhAseguramiento implements OnInit {
  private svc = inject(PersonalDocumentosService);
  private toast = inject(ToastService);
  private telemetry = inject(TelemetryService);
  protected i18n = inject(I18nService);

  readonly FILTROS = FILTROS;
  readonly ESTADO_LABEL = ASEGURAMIENTO_ESTADO_LABEL;
  formatFecha = formatFechaDisplay;

  filas = signal<AseguramientoFila[]>([]);
  cargando = signal(true);
  error = signal('');
  filtro = signal('abiertas');
  buscar = signal('');
  abierta = signal<AseguramientoFila | null>(null);
  trabajando = signal(false);
  urls = signal<{ cedula?: string; contrato?: string; poliza?: string }>({});

  // Formularios del drawer
  poliza = signal('');
  aseguradora = signal('');
  vence = signal('');
  polizaArchivo = signal<File | null>(null);
  nota = signal('');
  faltaTexto = signal('');

  visibles = computed(() => {
    const f = FILTROS.find((x) => x.id === this.filtro());
    const q = this.buscar().trim().toLowerCase();
    return this.filas().filter((r) =>
      (!f?.estados || f.estados.includes(r.estado)) &&
      (!q || r.nombre.toLowerCase().includes(q) || (r.documento ?? '').toLowerCase().includes(q)));
  });
  conteo = (id: string) => {
    const f = FILTROS.find((x) => x.id === id);
    return this.filas().filter((r) => !f?.estados || f.estados.includes(r.estado)).length;
  };
  vencenPronto = computed(() => this.filas().filter((r) => r.estado === 'asegurado' && r.vence && new Date(r.vence).getTime() - Date.now() < 30 * 86_400_000).length);

  readonly exportCols: ExportColumn[] = [
    { key: 'nombre', label: 'Nombre', value: (r) => (r as AseguramientoFila).nombre },
    { key: 'documento', label: 'Documento', value: (r) => (r as AseguramientoFila).documento ?? '' },
    { key: 'cargo', label: 'Cargo', value: (r) => (r as AseguramientoFila).cargo ?? '' },
    { key: 'obra', label: 'Obra', value: (r) => (r as AseguramientoFila).obra ?? '' },
    { key: 'nac', label: 'Fecha de nacimiento', value: (r) => (r as AseguramientoFila).fecha_nacimiento ?? '' },
    { key: 'tarifa', label: 'Tarifa por hora', value: (r) => (r as AseguramientoFila).tarifa_hora ?? '' },
    { key: 'tipo', label: 'Tipo', value: (r) => ((r as AseguramientoFila).tipo === 'alta' ? 'Alta' : 'Baja') },
    { key: 'estado', label: 'Estado', value: (r) => ASEGURAMIENTO_ESTADO_LABEL[(r as AseguramientoFila).estado] },
    { key: 'poliza', label: 'Póliza', value: (r) => (r as AseguramientoFila).poliza_numero ?? '' },
    { key: 'aseguradora', label: 'Aseguradora', value: (r) => (r as AseguramientoFila).aseguradora ?? '' },
    { key: 'vence', label: 'Vence', value: (r) => (r as AseguramientoFila).vence ?? '' },
  ];

  async ngOnInit() { await this.cargar(); }

  async cargar() {
    this.cargando.set(true);
    this.error.set('');
    try {
      this.filas.set(await this.svc.bandeja(null, null));
    } catch (e: unknown) {
      const raw = e instanceof Error ? e.message : String(e);
      this.telemetry.reportCaught(`aseguramiento_bandeja: ${raw}`, { pantalla: 'rrhh-aseguramiento' });
      this.error.set(this.i18n.t('No se pudo cargar la bandeja de aseguramiento. Ya avisamos a Tecnología.'));
    } finally {
      this.cargando.set(false);
    }
  }

  async abrir(r: AseguramientoFila) {
    this.abierta.set(r);
    this.poliza.set(r.poliza_numero ?? ''); this.aseguradora.set(r.aseguradora ?? ''); this.vence.set(r.vence ?? '');
    this.polizaArchivo.set(null); this.nota.set(''); this.faltaTexto.set('');
    this.urls.set({});
    const [cedula, contrato, poliza] = await Promise.all([
      r.cedula_path ? this.svc.urlDe('personal-obra', r.cedula_path).catch(() => undefined) : undefined,
      r.contrato_firmado_path ? this.svc.urlDe('personal-obra', r.contrato_firmado_path).catch(() => undefined) : undefined,
      r.pdf_path ? this.svc.urlDe('aseguramiento-docs', r.pdf_path).catch(() => undefined) : undefined,
    ]);
    this.urls.set({ cedula, contrato, poliza });
  }
  cerrar() { this.abierta.set(null); }

  private async ejecutar(accion: () => Promise<void>, ok: string) {
    if (this.trabajando()) return;
    this.trabajando.set(true);
    try {
      await accion();
      this.toast.success(this.i18n.t(ok));
      this.cerrar();
      await this.cargar();
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo guardar'));
    } finally {
      this.trabajando.set(false);
    }
  }

  marcarEnviado() {
    const r = this.abierta(); if (!r) return;
    void this.ejecutar(() => this.svc.actualizarAseguramiento({ id: r.id, estado: 'enviado', nota: this.nota() }), 'Marcada como enviada');
  }
  marcarAsegurado() {
    const r = this.abierta(); if (!r) return;
    if (!this.poliza().trim() || !this.aseguradora().trim()) { this.toast.warning(this.i18n.t('Faltan datos'), this.i18n.t('Escribe el número de póliza y la aseguradora.')); return; }
    void this.ejecutar(async () => {
      const f = this.polizaArchivo();
      const pdfPath = f ? await this.svc.subirPoliza(r.id, f) : null;
      await this.svc.actualizarAseguramiento({ id: r.id, estado: 'asegurado', poliza: this.poliza(), aseguradora: this.aseguradora(), vence: this.vence() || null, pdfPath, nota: this.nota() });
    }, 'Persona asegurada');
  }
  marcarDadoDeBaja() {
    const r = this.abierta(); if (!r) return;
    void this.ejecutar(() => this.svc.actualizarAseguramiento({ id: r.id, estado: 'dado_de_baja', nota: this.nota() }), 'Baja registrada');
  }
  rechazar() {
    const r = this.abierta(); if (!r) return;
    if (!this.nota().trim()) { this.toast.warning(this.i18n.t('Falta el motivo'), this.i18n.t('Escribe por qué se rechaza.')); return; }
    void this.ejecutar(() => this.svc.actualizarAseguramiento({ id: r.id, estado: 'rechazado', nota: this.nota() }), 'Solicitud rechazada');
  }
  pedirFaltante() {
    const r = this.abierta(); if (!r) return;
    if (!this.faltaTexto().trim()) { this.toast.warning(this.i18n.t('Falta el texto'), this.i18n.t('Escribe qué le falta al ingeniero.')); return; }
    void this.ejecutar(() => this.svc.pedirFaltante(r.id, this.faltaTexto()), 'Se le pidió al ingeniero');
  }
  alElegirPoliza(ev: Event) {
    const input = ev.target as HTMLInputElement;
    this.polizaArchivo.set(input.files?.[0] ?? null);
  }

  /** Paquete para la aseguradora: un .zip con una carpeta por persona (datos + cédula + contrato firmado). Queda registro de quién lo bajó. */
  async descargarPaquete() {
    const lista = this.visibles().filter((r) => r.tipo === 'alta' && ['por_asegurar', 'enviado'].includes(r.estado));
    if (!lista.length) { this.toast.warning(this.i18n.t('Nada que descargar'), this.i18n.t('No hay altas por asegurar en esta vista.')); return; }
    this.trabajando.set(true);
    try {
      const zip = new JSZip();
      for (const r of lista) {
        const carpeta = zip.folder(r.nombre.replace(/[^\p{L}\p{N} _-]+/gu, '').trim() || r.id)!;
        carpeta.file('datos.txt', [
          `Nombre: ${r.nombre}`, `Documento: ${r.documento ?? '—'}`, `Cargo: ${r.cargo ?? '—'}`, `Obra: ${r.obra ?? '—'}`,
          `Fecha de nacimiento: ${r.fecha_nacimiento ? formatFechaDisplay(r.fecha_nacimiento) : '—'}`,
          `Tarifa por hora: ${r.tarifa_hora ?? '—'}`,
        ].join('\r\n'));
        for (const [campo, nombre] of [['cedula_path', 'cedula'], ['contrato_firmado_path', 'contrato-firmado']] as const) {
          const path = r[campo];
          if (!path) continue;
          try {
            const url = await this.svc.urlDe('personal-obra', path);
            const blob = await (await fetch(url)).blob();
            carpeta.file(`${nombre}.${(path.split('.').pop() || 'jpg').toLowerCase()}`, blob);
          } catch { /* el archivo que no se pudo bajar se omite; el datos.txt sigue */ }
        }
      }
      const out = await zip.generateAsync({ type: 'blob' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(out);
      a.download = `paquete-aseguradora-${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      URL.revokeObjectURL(a.href);
      await this.svc.registrarDescarga(lista.map((r) => r.id));
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo armar el paquete'));
    } finally {
      this.trabajando.set(false);
    }
  }
}
