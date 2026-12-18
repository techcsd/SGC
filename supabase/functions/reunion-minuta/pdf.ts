// reunion-minuta/pdf.ts — EK4 — PDF de la minuta (acta aprobada). Texto corrido, carta vertical, paginado.
import { PDFDocument, StandardFonts, rgb } from "npm:pdf-lib@1.17.1";

export interface DatosMinuta {
  titulo: string;
  fecha: string; // ya formateada (DD/MM/YYYY)
  obra: string | null;
  organizador: string;
  participantes: string[];
  resumen: string;
  acuerdos: { texto: string; responsable: string | null; fecha: string | null }[];
  decisiones: string[];
  riesgos: string[];
  preguntasAbiertas: string[];
  aprobadaPor: string | null;
}

/** Helvetica solo dibuja WinAnsi: se normaliza lo demás (flechas, emojis, comillas raras) para no romper el PDF. */
export function limpiarWinAnsi(t: string): string {
  return String(t ?? "")
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2192/g, "->").replace(/\u2022/g, "-").replace(/\u00A0/g, " ")
    .replace(/[^\x09\x0A\x20-\x7E\u00A1-\u00FF]/g, "")
    .replace(/[ \t]+/g, " ");
}

export async function construirPdfMinuta(d: DatosMinuta): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 612, H = 792, M = 54, ANCHO = W - M * 2;
  const oscuro = rgb(0.12, 0.15, 0.18), muted = rgb(0.4, 0.45, 0.5), acento = rgb(1, 0.37, 0);
  let page = doc.addPage([W, H]);
  let y = H - M;

  const nueva = () => { page = doc.addPage([W, H]); y = H - M; };
  const lineas = (texto: string, f: typeof font, size: number, ancho: number): string[] => {
    const out: string[] = [];
    for (const parrafo of limpiarWinAnsi(texto).split("\n")) {
      let actual = "";
      for (const palabra of parrafo.split(" ")) {
        const prueba = actual ? `${actual} ${palabra}` : palabra;
        if (f.widthOfTextAtSize(prueba, size) > ancho && actual) { out.push(actual); actual = palabra; } else actual = prueba;
      }
      out.push(actual);
    }
    return out;
  };
  const escribir = (texto: string, opts: { size?: number; negrita?: boolean; color?: ReturnType<typeof rgb>; sangria?: number; despues?: number } = {}) => {
    const size = opts.size ?? 10.5, f = opts.negrita ? bold : font, sang = opts.sangria ?? 0;
    for (const l of lineas(texto, f, size, ANCHO - sang)) {
      if (y < M + size) nueva();
      page.drawText(l, { x: M + sang, y: y - size, size, font: f, color: opts.color ?? oscuro });
      y -= size * 1.4;
    }
    y -= opts.despues ?? 0;
  };
  const seccion = (titulo: string, items: string[]) => {
    if (!items.length) return;
    escribir(titulo, { size: 12, negrita: true, color: acento, despues: 2 });
    for (const it of items) escribir(`- ${it}`, { sangria: 8, despues: 1 });
    y -= 6;
  };

  escribir("MINUTA DE REUNION", { size: 9, negrita: true, color: acento });
  escribir(d.titulo, { size: 17, negrita: true, despues: 2 });
  escribir(`Fecha: ${d.fecha}${d.obra ? `   |   Obra: ${d.obra}` : ""}`, { color: muted });
  escribir(`Organiza: ${d.organizador}`, { color: muted });
  if (d.participantes.length) escribir(`Participantes: ${d.participantes.join(", ")}`, { color: muted });
  y -= 10;

  if (d.resumen.trim()) { escribir("Resumen", { size: 12, negrita: true, color: acento, despues: 2 }); escribir(d.resumen, { despues: 8 }); }
  if (d.acuerdos.length) {
    seccion("Acuerdos", d.acuerdos.map((a) => `${a.texto}${a.responsable ? ` (Responsable: ${a.responsable})` : " (Sin responsable)"}${a.fecha ? ` - para el ${a.fecha}` : ""}`));
  }
  seccion("Decisiones", d.decisiones);
  seccion("Riesgos", d.riesgos);
  seccion("Preguntas abiertas", d.preguntasAbiertas);
  if (d.aprobadaPor) escribir(`Acta aprobada por ${d.aprobadaPor}.`, { size: 9, color: muted });

  const paginas = doc.getPages();
  paginas.forEach((p, i) => p.drawText(`Constructora SD - Minuta - pagina ${i + 1} de ${paginas.length}`, { x: M, y: 28, size: 8, font, color: muted }));
  return await doc.save();
}
