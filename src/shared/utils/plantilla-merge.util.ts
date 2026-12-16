// AZ1 — Resolver GENÉRICO de variables de plantillas de Legal.
// Mapea las variables ({{token}}) que el sistema YA conoce (empresa, empleado, obra,
// contexto) a sus valores reales, para que el paso de merge (renderizar) no muestre
// {{placeholders}} crudos. Lo que no se puede resolver queda vacío → la UI lo pide
// como pendiente (decisión AZ1: pedir los faltantes en el paso Firma).
//
// Es deliberadamente amplio (varios alias por dato) para servir a TODAS las plantillas,
// no solo al Contrato de Trabajo: nombre_empleado/nombre_contratista, obra/proyecto/
// lugar_trabajo, ciudad/lugar_firma, etc. Ver plantillas_documento.campos por plantilla.

import { numeroALetras, fechaEnLetras } from './numero-a-letras.util';

const MESES_ES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];

/** EJ6 — «de nacionalidad haitiana»: concuerda con «nacionalidad» (femenino), sin importar el sexo de la persona. */
export function nacionalidadEnFemenino(n: string | null | undefined): string {
  const t = (n ?? '').trim().toLowerCase();
  if (!t) return '';
  if (t === 'otro') return 'otra';
  if (/(o)$/.test(t)) return t.slice(0, -1) + 'a';
  return t;
}

/** EJ6 — monto entero en letras MAYÚSCULAS, sin la palabra «pesos» (el Word ya la trae): 350 → TRESCIENTOS CINCUENTA. */
export function montoEnLetrasMayusculas(n: number | string | null | undefined): string {
  if (n == null || n === '') return '';
  const v = Number(n);
  if (!Number.isFinite(v)) return '';
  return numeroALetras(Math.trunc(v), false).toUpperCase();
}

/** Contexto disponible al resolver (todo opcional; lo que falte queda pendiente). */
export interface MergeContext {
  empresa?: {
    razon_social?: string | null;
    nombre_comercial?: string | null;
    rnc?: string | null;
    representante?: string | null;
    ciudad?: string | null;
    direccion?: string | null;
    telefono?: string | null;
    gerente_general?: string | null; // CF7
  } | null;
  persona?: {
    nombre?: string | null;
    apellido?: string | null;
    documento_numero?: string | null;
    cargo?: string | null;
    telefono?: string | null;
    nacionalidad?: string | null;   // CF7
    domicilio?: string | null;      // CF7
    tarifa_hora?: number | null;    // CF7
    fecha_nacimiento?: string | null; // EJ6
  } | null;
  /** EJ6 — encargado de cuadrilla (Recibo de descargo maestro). */
  maestro?: { nombre?: string | null; documento?: string | null } | null;
  obra?: { nombre?: string | null; ubicacion?: string | null; cliente?: string | null } | null;
  /** Fecha ISO (yyyy-mm-dd) a usar para fecha/fecha_firma. */
  hoyIso?: string;
}

function nombreCompleto(p?: MergeContext['persona']): string {
  if (!p) return '';
  return `${p.nombre ?? ''} ${p.apellido ?? ''}`.trim();
}

/**
 * Construye el diccionario de valores AUTO-resueltos (clave → valor) a partir del
 * contexto. Solo incluye claves con valor real; las ausentes se dejan fuera para que
 * el llamador sepa cuáles siguen pendientes. Las claves de fecha se dejan en ISO: el
 * motor `renderizar` las formatea a fecha larga es-DO cuando el campo es tipo 'fecha'.
 */
export function construirValoresAuto(ctx: MergeContext): Record<string, string> {
  const out: Record<string, string> = {};
  const set = (key: string, val: string | null | undefined) => {
    const v = (val ?? '').toString().trim();
    if (v) out[key] = v;
  };

  const emp = ctx.empresa;
  const razon = emp?.razon_social || emp?.nombre_comercial || 'Constructora S&D';
  // Empresa
  set('empresa', razon);
  set('razon_social', emp?.razon_social);
  set('rnc_empresa', emp?.rnc);
  set('rnc', emp?.rnc);
  set('representante_empresa', emp?.representante);
  set('representante', emp?.representante);
  set('ciudad', emp?.ciudad);
  set('lugar_firma', emp?.ciudad);
  set('direccion_empresa', emp?.direccion);

  // Empleado / persona de la ficha
  const nom = nombreCompleto(ctx.persona);
  set('nombre_empleado', nom);
  set('nombre_contratista', nom);
  set('cedula_empleado', ctx.persona?.documento_numero);
  set('id_contratista', ctx.persona?.documento_numero);
  set('no_documento', ctx.persona?.documento_numero);
  set('cargo', ctx.persona?.cargo);

  // Obra / proyecto
  const obra = ctx.obra?.nombre;
  set('lugar_trabajo', obra);
  set('obra', obra);
  set('proyecto', obra);
  set('proyecto_nombre', obra);
  set('ubicacion', ctx.obra?.ubicacion);
  set('ubicacion_proyecto', ctx.obra?.ubicacion);

  // Fechas de contexto
  const hoy = ctx.hoyIso;
  set('fecha_firma', hoy);
  set('fecha', hoy);

  // ── CF7 — claves del asistente de espacios del Word de Sonia ────────────────
  set('empresa_razon_social', emp?.razon_social || razon);
  set('empresa_rnc', emp?.rnc);
  set('empresa_domicilio', emp?.direccion);
  set('empresa_ciudad', emp?.ciudad);
  set('empresa_gerente_general', emp?.gerente_general);
  set('empresa_representante', emp?.representante);
  set('trabajador_nombre', nom);
  set('trabajador_documento', ctx.persona?.documento_numero);
  set('trabajador_nacionalidad', ctx.persona?.nacionalidad);
  set('trabajador_domicilio', ctx.persona?.domicilio);
  set('trabajador_cargo', ctx.persona?.cargo);
  const tarifa = ctx.persona?.tarifa_hora;
  if (tarifa != null && Number.isFinite(tarifa)) {
    set('trabajador_tarifa_hora', String(tarifa));
    set('trabajador_tarifa_hora_letras', numeroALetras(tarifa, true));
  }
  set('obra_cliente', ctx.obra?.cliente);
  set('obra_nombre', obra);
  if (hoy) set('fecha_letras', fechaEnLetras(hoy));

  // ── EJ6 — claves de las 4 plantillas legales 2026 ───────────────────────────────────────────────
  set('trabajador_nacionalidad_doc', nacionalidadEnFemenino(ctx.persona?.nacionalidad));
  if (tarifa != null && Number.isFinite(tarifa)) set('tarifa_hora_letras', montoEnLetrasMayusculas(tarifa));
  set('maestro_nombre', ctx.maestro?.nombre);
  set('maestro_documento', ctx.maestro?.documento);
  set('fecha_nacimiento', ctx.persona?.fecha_nacimiento);
  if (hoy && /^\d{4}-\d{2}-\d{2}/.test(hoy)) {
    const [y, m, d] = hoy.slice(0, 10).split('-').map(Number);
    set('dia_num', String(d));
    set('dia_letras', numeroALetras(d, false));
    set('mes_nombre', MESES_ES[m - 1]);
    // «Dos Mil ______» → lo que va después de «dos mil»: 2026 → «veintiséis»
    set('anio_sufijo', y > 2000 ? numeroALetras(y - 2000, false) : String(y));
  }
  // Líneas del Word que repiten el empleador como destinatario / notario de la empresa vienen de Configuración legal.
  set('testigos_ciudad', emp?.ciudad);

  return out;
}


/**
 * EJ6 — ordena los valores según los `huecos` de la plantilla (clave por cada `____` del Word, en orden).
 * Clave vacía → null (se deja la raya). Si el sistema no tiene el valor → null (queda en blanco para llenar a mano).
 */
export function valoresParaHuecos(huecos: string[], valores: Record<string, string>): (string | null)[] {
  return huecos.map((k) => (k && valores[k] ? valores[k] : null));
}

/** EJ6 — claves que el sistema debía llenar y no tiene (para pedirlas una vez y guardarlas en la ficha). */
export function clavesFaltantes(huecos: string[], valores: Record<string, string>, aMano: ReadonlySet<string>): string[] {
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const k of huecos) {
    if (!k || vistos.has(k)) continue;
    vistos.add(k);
    if (!valores[k] && !aMano.has(k)) out.push(k);
  }
  return out;
}
