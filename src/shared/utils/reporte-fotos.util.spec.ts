import { resolverFotoUrls, urlsEnOrden } from './reporte-fotos.util';

const fotos = [
  { id: 'a', storage_path: 'u/r/a.jpg' },
  { id: 'b', storage_path: 'u/r/b.jpg' },
  { id: 'c', storage_path: 'u/r/c.jpg' },
];

describe('reporte-fotos.util (ED19)', () => {
  it('firma todas las fotos', async () => {
    const r = await resolverFotoUrls(fotos, async (p) => 'https://x/' + p);
    expect(r.fallidas).toEqual([]);
    expect(urlsEnOrden(fotos, r.urls)).toEqual(['https://x/u/r/a.jpg', 'https://x/u/r/b.jpg', 'https://x/u/r/c.jpg']);
  });

  it('un fallo de la URL firmada no rompe: la foto se marca fallida y las demás siguen', async () => {
    const r = await resolverFotoUrls(fotos, async (p) => {
      if (p.endsWith('b.jpg')) throw new Error('Object not found');
      return 'https://x/' + p;
    });
    expect(r.fallidas).toEqual(['b']);
    expect(urlsEnOrden(fotos, r.urls)).toEqual(['https://x/u/r/a.jpg', 'https://x/u/r/c.jpg']);
  });

  it('una URL vacía cuenta como fallo', async () => {
    const r = await resolverFotoUrls([fotos[0]], async () => '');
    expect(r.fallidas).toEqual(['a']);
    expect(urlsEnOrden([fotos[0]], r.urls)).toEqual([]);
  });

  it('sin fotos no firma nada', async () => {
    const r = await resolverFotoUrls([], async () => { throw new Error('no debe llamarse'); });
    expect(r).toEqual({ urls: {}, fallidas: [] });
  });
});
