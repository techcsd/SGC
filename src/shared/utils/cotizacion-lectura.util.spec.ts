import { describe, it, expect } from 'vitest';
import {
  buscarProveedorPorNombre,
  montosNoCuadran,
  normalizarProveedor,
  subtotalDesdeLectura,
  valoresDesdeLectura,
  CotizacionFormValores,
} from './cotizacion-lectura.util';
import { LecturaCotizacion } from '../models/solicitud.model';

const vacio: CotizacionFormValores = {
  titulo: '', proveedor: null, fecha: null, moneda: 'DOP', subtotal: null, itbis: null, total: null,
  notas: null, numero: null, vigencia: null, condiciones: null, detalle_texto: null,
};

const lecturaEndapa: LecturaCotizacion = {
  titulo: 'Endapa — 3 AP Ubiquiti + gateway + cableado',
  proveedor: 'ENDAPA SRL',
  numero: 'COT-0153',
  fecha: '2026-10-20',
  vigencia: '15 días',
  moneda: 'DOP',
  articulos: [
    { descripcion: 'AP U6', cantidad: 3, unidad: 'ud', precio: 20000 },
    { descripcion: 'Gateway', cantidad: 1, unidad: 'ud', precio: 41694.92 },
  ],
  subtotal: null,
  itbis: 18305.09,
  total: 120000.01,
  condiciones: '50% de anticipo',
  texto_detalle: 'ENDAPA SRL\n3 x AP U6 ...',
};

describe('cotizacion-lectura.util', () => {
  it('normaliza proveedor sin tildes ni SRL/SA', () => {
    expect(normalizarProveedor('  Endapa, S.R.L. ')).toBe('endapa');
    expect(normalizarProveedor('Tecnología Ágil SA')).toBe('tecnologia agil');
  });

  it('empareja un proveedor existente (caso Endapa) y no inventa cuando hay dos', () => {
    const cat = [{ id: 'a', nombre: 'Endapa' }, { id: 'b', nombre: 'Otro' }];
    expect(buscarProveedorPorNombre(cat, 'ENDAPA SRL')?.id).toBe('a');
    const dup = [{ id: 'a', nombre: 'Endapa' }, { id: 'c', nombre: 'Endapa SRL' }];
    expect(buscarProveedorPorNombre(dup, 'endapa')).toBeNull();
    expect(buscarProveedorPorNombre(cat, 'Nuevo Proveedor')).toBeNull();
  });

  it('subtotal: leído → total−itbis → suma de renglones', () => {
    expect(subtotalDesdeLectura({ ...lecturaEndapa, subtotal: 100 })).toBe(100);
    expect(subtotalDesdeLectura(lecturaEndapa)).toBe(101694.92);
    expect(subtotalDesdeLectura({ ...lecturaEndapa, total: null, itbis: null })).toBe(101694.92);
  });

  it('rellena el formulario: título corto (no el archivo), proveedor emparejado, subtotal, notas y texto', () => {
    const { valores, proveedor } = valoresDesdeLectura(
      lecturaEndapa, { ...vacio, titulo: 'Endapa cotizacion Ap Ubiquiti.pdf' }, 'Endapa cotizacion Ap Ubiquiti.pdf',
      [{ id: 'a', nombre: 'Endapa' }],
    );
    expect(valores.titulo).toBe('Endapa — 3 AP Ubiquiti + gateway + cableado');
    expect(valores.proveedor).toBe('Endapa');
    expect(proveedor?.id).toBe('a');
    expect(valores.subtotal).toBe(101694.92);
    expect(valores.notas).toContain('Vigencia: 15 días');
    expect(valores.notas).toContain('Condiciones: 50% de anticipo');
    expect(valores.detalle_texto).toContain('ENDAPA');
    expect(valores.fecha).toBe('2026-10-20');
  });

  it('proveedor nuevo: deja el texto leído sin vincular; no pisa un título que el usuario escribió', () => {
    const { valores, proveedor } = valoresDesdeLectura(lecturaEndapa, { ...vacio, titulo: 'Mi título' }, 'x.pdf', []);
    expect(proveedor).toBeNull();
    expect(valores.proveedor).toBe('ENDAPA SRL');
    expect(valores.titulo).toBe('Mi título');
  });

  it('avisa cuando los montos no cuadran (±1)', () => {
    expect(montosNoCuadran({ subtotal: 100, itbis: 18, total: 118 })).toBe(false);
    expect(montosNoCuadran({ subtotal: 100, itbis: 18, total: 118.9 })).toBe(false);
    expect(montosNoCuadran({ subtotal: 100, itbis: 18, total: 200 })).toBe(true);
    expect(montosNoCuadran({ subtotal: null, itbis: 18, total: 200 })).toBeNull();
  });
});
