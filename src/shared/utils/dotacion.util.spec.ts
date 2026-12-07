import { bloquesActaDotacion, DotacionFila, filtrarDotacion, FILTROS_VACIOS, pendientesDeDevolver } from './dotacion.util';
import { construirPdf } from './pdf-simple.util';

const fila = (p: Partial<DotacionFila>): DotacionFila => ({
  id: Math.random().toString(36), empleado_id: 'e1', item_nombre: 'Casco', categoria: 'casco', cantidad: 1, talla: null,
  estado: 'asignado', asignado_en: '2026-12-01', devuelto_en: null, notas: null, acta_id: null,
  empleado: { nombre: 'Ana', apellido: 'Pérez', cedula: '001-1', cargo: 'Obrero', activo: true }, ...p,
});

describe('dotacion.util (EF5)', () => {
  const filas = [
    fila({ item_nombre: 'Casco blanco' }),
    fila({ item_nombre: 'Camisa', categoria: 'uniforme', talla: 'L', cantidad: 3 }),
    fila({ item_nombre: 'Botas', categoria: 'EPP', talla: '42', estado: 'devuelto' }),
    fila({ item_nombre: 'Chaleco', empleado: { nombre: 'Luis', apellido: 'Gómez', cedula: '002-2', cargo: null, activo: false } }),
  ];

  it('sin filtros devuelve todo', () => {
    expect(filtrarDotacion(filas, FILTROS_VACIOS).length).toBe(4);
  });

  it('filtra por empleado sin importar tildes ni mayúsculas', () => {
    expect(filtrarDotacion(filas, { ...FILTROS_VACIOS, texto: 'perez' }).length).toBe(3);
    expect(filtrarDotacion(filas, { ...FILTROS_VACIOS, texto: 'GOMEZ' }).length).toBe(1);
  });

  it('filtra por ítem, talla, estado y categoría (se combinan)', () => {
    expect(filtrarDotacion(filas, { ...FILTROS_VACIOS, item: 'cami' }).length).toBe(1);
    expect(filtrarDotacion(filas, { ...FILTROS_VACIOS, talla: 'l' }).length).toBe(1);
    expect(filtrarDotacion(filas, { ...FILTROS_VACIOS, estado: 'devuelto' }).length).toBe(1);
    expect(filtrarDotacion(filas, { ...FILTROS_VACIOS, categoria: 'uniforme', talla: 'L' }).length).toBe(1);
    expect(filtrarDotacion(filas, { ...FILTROS_VACIOS, categoria: 'uniforme', talla: 'M' }).length).toBe(0);
  });

  it('pendientes de devolver = asignado a un empleado inactivo', () => {
    const p = pendientesDeDevolver(filas);
    expect(p.length).toBe(1);
    expect(p[0].item_nombre).toBe('Chaleco');
  });

  it('el acta lleva líneas y firmas, y genera un PDF válido', () => {
    const b = bloquesActaDotacion({
      empleado: 'Ana Pérez', cedula: '001-1', cargo: 'Obrero', fecha: '04/12/2026', entregadoPor: 'Corianny', recibidoPor: null, notas: null,
      lineas: [{ item: 'Casco', categoria: 'casco', cantidad: 1, talla: null }, { item: 'Camisa', categoria: 'uniforme', cantidad: 3, talla: 'L' }],
    });
    const txt = b.map((x) => ('texto' in x ? x.texto : 'cols' in x ? x.cols.join('|') : '')).join('\n');
    expect(txt).toContain('Camisa|uniforme|3|L');
    expect(txt).toContain('Recibe: Ana Pérez');
    const pdf = new TextDecoder('latin1').decode(construirPdf(b, 'Acta'));
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
  });
});
