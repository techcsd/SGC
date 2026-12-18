import { Injectable, inject } from '@angular/core';
import * as mammoth from 'mammoth';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { EmpresaService } from './empresa.service';
import { PersonalObraService } from './personal-obra.service';
import { SignedUrlCache } from './signed-url-cache.service';
import {
  PersonalObra, PersonalDocumento, PersonalDocCategoria, AseguramientoFila, NACIONALIDAD_LABEL,
} from '../models/personal-obra.model';
import { PlantillaDocumento, VARIABLES_CONTRATO } from '../models/plantilla-documento.model';
import { construirValoresAuto, valoresParaHuecos, clavesFaltantes } from '../utils/plantilla-merge.util';
import { llenarDocx } from '../utils/docx-llenar.util';

const BUCKET = 'personal-obra';

/** Claves que NUNCA llena el sistema solo: se escriben a mano en cada documento (montos, notario, EPP…). */
export const CLAVES_A_MANO: ReadonlySet<string> = new Set(
  VARIABLES_CONTRATO.filter((v) => v.origen === 'manual').map((v) => v.key),
);
/** Claves que, si se piden y se escriben, se guardan en la ficha de la persona (casilla «Guardar en la ficha»). */
export const CLAVES_DE_FICHA: Record<string, 'domicilio' | 'tarifa_hora'> = {
  trabajador_domicilio: 'domicilio',
  trabajador_tarifa_hora: 'tarifa_hora',
};

export interface PreparacionDoc {
  plantilla: PlantillaDocumento;
  huecos: string[];
  /** Lo que el sistema ya llenó solo. */
  auto: Record<string, string>;
  /** Lo que debía llenar el sistema y no tiene (se pide una vez). */
  faltantes: string[];
  /** Lo que se escribe a mano en este documento (montos, notario…). */
  aMano: string[];
}

/** EJ6 — genera, guarda y sigue el estado de los documentos legales del expediente; y el circuito de Aseguramiento. */
@Injectable({ providedIn: 'root' })
export class PersonalDocumentosService {
  private supabase = inject(SupabaseService);
  private empresaSvc = inject(EmpresaService);
  private personalSvc = inject(PersonalObraService);
  private signed = inject(SignedUrlCache);

  private get client() { return this.supabase.client; }

  async listar(personalId: string): Promise<PersonalDocumento[]> {
    const { data, error } = await this.client.from('personal_documentos').select('*')
      .eq('personal_id', personalId).order('generado_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as PersonalDocumento[];
  }

  /** Plantilla predeterminada de la categoría (la más reciente si hay varias). */
  private async plantillaDe(categoria: PersonalDocCategoria): Promise<PlantillaDocumento | null> {
    const { data, error } = await this.client.from('plantillas_documento').select('*')
      .eq('categoria', categoria).eq('activo', true)
      .order('es_default', { ascending: false }).order('created_at', { ascending: false }).limit(1);
    if (error) throw new Error(error.message);
    return ((data ?? [])[0] as PlantillaDocumento | undefined) ?? null;
  }

  private async maestroDe(p: PersonalObra): Promise<{ nombre: string; documento: string } | null> {
    if (!p.maestro_id) return null;
    const m = await this.personalSvc.getById(p.maestro_id).catch(() => null);
    return m ? { nombre: `${m.nombre} ${m.apellido ?? ''}`.trim(), documento: m.documento_numero ?? '' } : null;
  }

  /** Valores que el sistema resuelve solo para esta persona. */
  async valoresAuto(p: PersonalObra): Promise<Record<string, string>> {
    const [empresa, maestro] = await Promise.all([this.empresaSvc.get().catch(() => null), this.maestroDe(p)]);
    return construirValoresAuto({
      empresa,
      persona: {
        nombre: p.nombre, apellido: p.apellido, documento_numero: p.documento_numero, cargo: p.cargo?.nombre ?? null,
        telefono: p.telefono, nacionalidad: NACIONALIDAD_LABEL[p.nacionalidad] ?? p.nacionalidad,
        domicilio: p.domicilio, tarifa_hora: p.tarifa_hora, fecha_nacimiento: p.fecha_nacimiento,
      },
      maestro,
      obra: { nombre: p.proyecto?.nombre ?? null },
      hoyIso: new Date().toISOString().slice(0, 10),
    });
  }

  async preparar(p: PersonalObra, categoria: PersonalDocCategoria): Promise<PreparacionDoc> {
    const plantilla = await this.plantillaDe(categoria);
    if (!plantilla || !plantilla.docx_path || !plantilla.huecos?.length) {
      throw new Error('Esta plantilla todavía no está cargada. Avisa a Tecnología para cargar las plantillas legales.');
    }
    const auto = await this.valoresAuto(p);
    const huecos = plantilla.huecos;
    const faltantes = clavesFaltantes(huecos, auto, CLAVES_A_MANO);
    const aMano = [...new Set(huecos.filter((k) => k && !auto[k] && CLAVES_A_MANO.has(k)))];
    return { plantilla, huecos, auto, faltantes, aMano };
  }

  /**
   * Genera el .docx lleno (formato original), lo guarda en el expediente y crea el registro (estado `generado`).
   * `extra` = lo escrito a mano o pedido ahora; `guardarEnFicha` guarda domicilio/tarifa en la ficha para no volver a pedirlos.
   */
  async generar(p: PersonalObra, prep: PreparacionDoc, extra: Record<string, string>, guardarEnFicha: boolean, usuarioId: string | null): Promise<PersonalDocumento> {
    const valores = { ...prep.auto, ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v.trim())) };
    const { data: blob, error: dlErr } = await this.client.storage.from('plantillas-docx').download(prep.plantilla.docx_path!);
    if (dlErr || !blob) throw new Error('No se pudo leer la plantilla Word. Ya avisamos a Tecnología.');
    const bytes = await llenarDocx(await blob.arrayBuffer(), valoresParaHuecos(prep.huecos, valores));

    const categoria = prep.plantilla.categoria as PersonalDocCategoria;
    const path = `${p.proyecto_id}/${p.id}/legal/${categoria}-${Date.now()}.docx`;
    const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const { error: upErr } = await this.client.storage.from(BUCKET).upload(path, new Blob([bytes as BlobPart], { type: mime }), { contentType: mime });
    if (upErr) throw new Error(upErr.message);

    if (guardarEnFicha) {
      const patch: Partial<PersonalObra> = {};
      for (const [clave, campo] of Object.entries(CLAVES_DE_FICHA)) {
        const v = extra[clave]?.trim();
        if (!v) continue;
        if (campo === 'tarifa_hora') patch.tarifa_hora = Number(v.replace(/,/g, '')) || null;
        else patch.domicilio = v;
      }
      if (Object.keys(patch).length) await this.personalSvc.actualizar(p.id, patch);
    }

    const { data, error } = await this.client.from('personal_documentos').insert({
      personal_id: p.id, plantilla_id: prep.plantilla.id, plantilla_version: prep.plantilla.version ?? 1,
      categoria, estado: 'generado', valores, docx_path: path, generado_por: usuarioId, es_prueba: !!p.es_prueba,
    }).select('*').single();
    if (error) throw new Error(error.message);
    return data as PersonalDocumento;
  }

  async url(path: string): Promise<string> {
    return this.signed.signed(BUCKET, path);
  }

  /** EK3 — PDF del documento generado: se arma la página con el mismo contenido del Word y se abre el diálogo de imprimir
   *  («Guardar como PDF»). Sin librerías nuevas: mammoth (ya en el proyecto) convierte el .docx a HTML. */
  async abrirPdf(path: string, titulo: string): Promise<void> {
    const ventana = window.open('', '_blank');
    if (!ventana) throw new Error('El navegador bloqueó la ventana. Permite las ventanas emergentes y vuelve a intentar.');
    try {
      const url = await this.url(path);
      const buf = await (await fetch(url)).arrayBuffer();
      const { value } = await mammoth.convertToHtml({ arrayBuffer: buf });
      const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
      ventana.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(titulo)}</title>
<style>@page{size:letter;margin:20mm}body{font-family:"Times New Roman",serif;font-size:12pt;line-height:1.45;color:#000;max-width:170mm;margin:0 auto}p{margin:0 0 8pt;text-align:justify}table{border-collapse:collapse;width:100%}td,th{border:1px solid #000;padding:3pt}</style></head>
<body>${value}<script>window.onload=function(){setTimeout(function(){window.print();},300);};<\/script></body></html>`);
      ventana.document.close();
    } catch (e) {
      ventana.close();
      throw e;
    }
  }

  async marcarPorFirmar(id: string): Promise<void> {
    const { error } = await this.client.from('personal_documentos').update({ estado: 'por_firmar' }).eq('id', id).eq('estado', 'generado');
    if (error) throw new Error(error.message);
  }

  /** Sube la copia firmada (foto o PDF) y deja el documento en `firmado` (esto crea solo el alta/baja de aseguramiento). */
  async subirFirmado(doc: PersonalDocumento, p: PersonalObra, file: File, usuarioId: string | null): Promise<void> {
    const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
    const path = `${p.proyecto_id}/${p.id}/legal/firmado-${doc.id}.${ext}`;
    const { error: upErr } = await this.client.storage.from(BUCKET).upload(path, file, { upsert: true, contentType: file.type || 'application/octet-stream' });
    if (upErr) throw new Error(upErr.message);
    const { error } = await this.client.from('personal_documentos')
      .update({ estado: 'firmado', firmado_path: path, firmado_at: new Date().toISOString(), firmado_por: usuarioId }).eq('id', doc.id);
    if (error) throw new Error(error.message);
  }

  // ── Aseguramiento ─────────────────────────────────────────────────────────────────────────────
  async solicitarAseguramiento(personalId: string, tipo: 'alta' | 'baja' = 'alta'): Promise<string> {
    const { data, error } = await this.client.rpc('aseguramiento_solicitar', { p_personal: personalId, p_tipo: tipo });
    if (error) throw new Error(error.message);
    return data as string;
  }

  async solicitudesDe(personalId: string): Promise<SolicitudResumen[]> {
    const { data, error } = await this.client.from('personal_aseguramiento_solicitudes')
      .select('id, tipo, estado, falta_texto, poliza_numero, vence').eq('personal_id', personalId).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as SolicitudResumen[];
  }

  async responderFaltante(id: string, respuesta: string): Promise<void> {
    const { error } = await this.client.rpc('aseguramiento_responder', { p_id: id, p_respuesta: respuesta });
    if (error) throw new Error(error.message);
  }

  async bandeja(estado: string | null, buscar: string | null): Promise<AseguramientoFila[]> {
    const { data, error } = await this.client.rpc('aseguramiento_bandeja', { p_estado: estado, p_buscar: buscar });
    if (error) throw new Error(error.message);
    return (data ?? []) as AseguramientoFila[];
  }

  async actualizarAseguramiento(a: { id: string; estado: string; poliza?: string | null; aseguradora?: string | null; vence?: string | null; pdfPath?: string | null; nota?: string | null }): Promise<void> {
    const { error } = await this.client.rpc('aseguramiento_actualizar', {
      p_id: a.id, p_estado: a.estado, p_poliza: a.poliza ?? null, p_aseguradora: a.aseguradora ?? null,
      p_vence: a.vence ?? null, p_pdf_path: a.pdfPath ?? null, p_nota: a.nota ?? null,
    });
    if (error) throw new Error(error.message);
  }

  async pedirFaltante(id: string, que: string): Promise<void> {
    const { error } = await this.client.rpc('aseguramiento_pedir_faltante', { p_id: id, p_que: que });
    if (error) throw new Error(error.message);
  }

  async subirPoliza(solicitudId: string, file: File): Promise<string> {
    const ext = (file.name.split('.').pop() || 'pdf').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'pdf';
    const path = `polizas/${solicitudId}-${Date.now()}.${ext}`;
    const { error } = await this.client.storage.from('aseguramiento-docs').upload(path, file, { contentType: file.type || 'application/pdf' });
    if (error) throw new Error(error.message);
    return path;
  }

  async urlDe(bucket: string, path: string): Promise<string> {
    return this.signed.signed(bucket, path);
  }

  async registrarDescarga(ids: string[]): Promise<void> {
    await this.client.rpc('aseguramiento_registrar_descarga', { p_ids: ids });
  }
}

export interface SolicitudResumen {
  id: string; tipo: string; estado: string; falta_texto: string | null; poliza_numero: string | null; vence: string | null;
}
