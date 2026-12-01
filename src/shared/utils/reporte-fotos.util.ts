// ED19 — resuelve URLs firmadas de las fotos de un reporte sin que un fallo rompa nada:
// cada foto se firma por separado; las que fallan se devuelven aparte para ofrecer «Reintentar».

export interface FotoRef {
  id: string;
  storage_path: string;
}

export interface FotosResueltas {
  /** URL firmada por id de foto (solo las que se pudieron firmar). */
  urls: Record<string, string>;
  /** ids de fotos cuya URL no se pudo obtener. */
  fallidas: string[];
}

export async function resolverFotoUrls(
  fotos: FotoRef[],
  firmar: (path: string) => Promise<string>,
): Promise<FotosResueltas> {
  const urls: Record<string, string> = {};
  const fallidas: string[] = [];
  await Promise.all(
    fotos.map(async (f) => {
      try {
        const u = await firmar(f.storage_path);
        if (!u) throw new Error('URL vacía');
        urls[f.id] = u;
      } catch {
        fallidas.push(f.id);
      }
    }),
  );
  return { urls, fallidas };
}

/** URLs en el orden original de `fotos`, omitiendo las que no se pudieron firmar. */
export function urlsEnOrden(fotos: FotoRef[], urls: Record<string, string>): string[] {
  return fotos.map((f) => urls[f.id]).filter((u): u is string => !!u);
}
