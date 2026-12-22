import { describe, it, expect } from 'vitest';
import {
  sumarDias, sumarMeses, inicioSemana, diaSemanaLunes, matrizMes, rangoVista, navegar, aLocal, hoyLocal,
  instanteInicioDia, spanDeEvento, eventoTocaDia, eventosDelDia, layoutDia, esEntrega, colocarSolapes, filtrarPorCapas,
  formatoHora, textoHace, rutaRegistro, listaDias,
} from './calendario.util';
import { CalendarioEventoModel } from '../models/calendario.model';

const ev = (p: Partial<CalendarioEventoModel>): CalendarioEventoModel => ({
  id: 'e', capa: 'google', titulo: 'T', inicio: '2026-12-18T14:00:00Z', fin: '2026-12-18T15:00:00Z', todo_el_dia: false,
  lugar: null, enlace: null, estado: null, ref_tabla: null, ref_id: null, privado: false, subtipo: null, ...p,
});

describe('fechas puras', () => {
  it('suma días y meses sin pasar por new Date(string)', () => {
    expect(sumarDias('2026-12-31', 1)).toBe('2027-01-01');
    expect(sumarDias('2026-03-01', -1)).toBe('2026-02-28');
    expect(sumarMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(sumarMeses('2026-12-18', 1)).toBe('2027-01-18');
    expect(sumarMeses('2026-01-18', -1)).toBe('2025-12-18');
  });
  it('semana empieza en lunes', () => {
    expect(diaSemanaLunes('2026-12-18')).toBe(4); // viernes
    expect(inicioSemana('2026-12-18')).toBe('2026-12-14');
    expect(inicioSemana('2026-12-20')).toBe('2026-12-14'); // domingo
    expect(inicioSemana('2026-12-14')).toBe('2026-12-14');
  });
  it('convierte a hora de Santo Domingo (UTC-4) y cruza la medianoche', () => {
    expect(aLocal('2026-12-18T14:00:00Z')).toEqual({ fecha: '2026-12-18', min: 600 });
    expect(aLocal('2026-12-19T02:30:00Z')).toEqual({ fecha: '2026-12-18', min: 22 * 60 + 30 });
    expect(aLocal('2026-12-18T03:59:00Z')).toEqual({ fecha: '2026-12-17', min: 23 * 60 + 59 });
    expect(hoyLocal(Date.parse('2026-12-18T02:00:00Z'))).toBe('2026-12-17');
  });
  it('instante de inicio de día local = 04:00Z', () => {
    expect(instanteInicioDia('2026-12-18')).toBe('2026-12-18T04:00:00.000Z');
  });
});

describe('rangos y matriz', () => {
  it('matriz de mes: diciembre 2026 empieza el martes (5 filas, lunes primero)', () => {
    const m = matrizMes('2026-12-18');
    expect(m.length).toBe(5);
    expect(m[0][0]).toEqual({ fecha: '2026-11-30', delMes: false });
    expect(m[0][1]).toEqual({ fecha: '2026-12-01', delMes: true });
    expect(m[4][6].fecha).toBe('2027-01-03');
    expect(m.every((f) => f.length === 7)).toBe(true);
  });
  it('matriz de mes con 6 filas y con 4 filas (feb 2027 empieza lunes)', () => {
    expect(matrizMes('2026-08-10').length).toBe(6); // ago-2026 empieza sábado
    expect(matrizMes('2027-02-10').length).toBe(4);
  });
  it('rango por vista', () => {
    expect(rangoVista('dia', '2026-12-18')).toMatchObject({ diaDesde: '2026-12-18', diaHasta: '2026-12-18', desde: '2026-12-18T04:00:00.000Z', hasta: '2026-12-19T04:00:00.000Z' });
    expect(rangoVista('semana', '2026-12-18')).toMatchObject({ diaDesde: '2026-12-14', diaHasta: '2026-12-20' });
    expect(rangoVista('mes', '2026-12-18')).toMatchObject({ diaDesde: '2026-11-30', diaHasta: '2027-01-03' });
    expect(rangoVista('agenda', '2026-12-18')).toMatchObject({ diaDesde: '2026-12-18', diaHasta: '2026-12-31' });
  });
  it('navegar', () => {
    expect(navegar('dia', '2026-12-18', 1)).toBe('2026-12-19');
    expect(navegar('semana', '2026-12-18', -1)).toBe('2026-12-11');
    expect(navegar('mes', '2026-12-31', 1)).toBe('2027-01-31');
    expect(navegar('agenda', '2026-12-18', 1)).toBe('2027-01-01');
  });
  it('listaDias es inclusiva', () => {
    expect(listaDias('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  });
});

describe('eventos por día', () => {
  it('evento nocturno que cruza medianoche toca dos días', () => {
    const e = ev({ inicio: '2026-12-19T01:00:00Z', fin: '2026-12-19T09:00:00Z' }); // 18-dic 21:00 → 19-dic 05:00 local
    expect(eventoTocaDia(e, '2026-12-17')).toBe(false);
    expect(eventoTocaDia(e, '2026-12-18')).toBe(true);
    expect(eventoTocaDia(e, '2026-12-19')).toBe(true);
    expect(eventoTocaDia(e, '2026-12-20')).toBe(false);
  });
  it('termina justo a medianoche: no ocupa el día siguiente', () => {
    const e = ev({ inicio: '2026-12-18T20:00:00Z', fin: '2026-12-19T04:00:00Z' }); // 16:00 → 00:00 local
    expect(spanDeEvento(e).hasta).toBe('2026-12-18');
    expect(eventoTocaDia(e, '2026-12-19')).toBe(false);
  });
  it('todo el día: fin exclusivo de Google, medianoche UTC o local', () => {
    const utc = ev({ todo_el_dia: true, inicio: '2026-12-18T00:00:00Z', fin: '2026-12-19T00:00:00Z' });
    expect(spanDeEvento(utc)).toMatchObject({ desde: '2026-12-18', hasta: '2026-12-18' });
    const local = ev({ todo_el_dia: true, inicio: '2026-12-18T04:00:00Z', fin: '2026-12-21T04:00:00Z' });
    expect(spanDeEvento(local)).toMatchObject({ desde: '2026-12-18', hasta: '2026-12-20' });
    expect(eventoTocaDia(local, '2026-12-21')).toBe(false);
    const sinFin = ev({ todo_el_dia: true, inicio: '2026-12-18T04:00:00Z', fin: null });
    expect(spanDeEvento(sinFin).hasta).toBe('2026-12-18');
  });
  it('eventosDelDia pone los de todo el día primero', () => {
    const a = ev({ id: 'a', inicio: '2026-12-18T13:00:00Z' });
    const b = ev({ id: 'b', todo_el_dia: true, inicio: '2026-12-18T04:00:00Z', fin: '2026-12-19T04:00:00Z' });
    expect(eventosDelDia([a, b], '2026-12-18').map((e) => e.id)).toEqual(['b', 'a']);
  });
});

describe('solapes', () => {
  const seg = (id: string, ini: number, fin: number) => ({ ev: ev({ id }), ini, fin });
  it('dos eventos solapados se reparten en 2 columnas, el siguiente sin solape vuelve a 1', () => {
    const r = colocarSolapes([seg('a', 600, 660), seg('b', 630, 690), seg('c', 720, 780)]);
    const por = Object.fromEntries(r.map((s) => [s.ev.id, s]));
    expect([por['a'].col, por['a'].cols]).toEqual([0, 2]);
    expect([por['b'].col, por['b'].cols]).toEqual([1, 2]);
    expect([por['c'].col, por['c'].cols]).toEqual([0, 1]);
  });
  it('encadenados A-B, B-C comparten el grupo; C reutiliza la columna libre', () => {
    const r = colocarSolapes([seg('a', 600, 660), seg('b', 640, 720), seg('c', 665, 700)]);
    const por = Object.fromEntries(r.map((s) => [s.ev.id, s]));
    expect(por['a'].cols).toBe(2);
    expect(por['c'].col).toBe(0);
    expect(por['b'].col).toBe(1);
  });
  it('EM8: las entregas del agente no entran a la cuadrícula', () => {
    const ent = { ...ev({ inicio: '2026-12-18T20:00:00Z', fin: null }), capa: 'agente', subtipo: 'entregable' } as CalendarioEventoModel;
    expect(esEntrega(ent)).toBe(true);
    expect(layoutDia([ent], '2026-12-18')).toEqual([]);
  });
  it('layoutDia ignora los de todo el día y da alto mínimo a los cortos', () => {
    const corto = ev({ id: 'x', inicio: '2026-12-18T14:00:00Z', fin: '2026-12-18T14:05:00Z' });
    const dia = ev({ id: 'd', todo_el_dia: true, inicio: '2026-12-18T04:00:00Z', fin: '2026-12-19T04:00:00Z' });
    const r = layoutDia([corto, dia], '2026-12-18');
    expect(r.length).toBe(1);
    expect(r[0].ini).toBe(600);
    expect(r[0].fin).toBe(630);
  });
  it('un evento que cruza medianoche se recorta al día', () => {
    const e = ev({ inicio: '2026-12-19T01:00:00Z', fin: '2026-12-19T09:00:00Z' });
    expect(layoutDia([e], '2026-12-18')[0]).toMatchObject({ ini: 21 * 60, fin: 1440 });
    expect(layoutDia([e], '2026-12-19')[0]).toMatchObject({ ini: 0, fin: 300 });
  });
});

describe('presentación y rutas', () => {
  it('filtra por capas', () => {
    const l = [ev({ id: 'g', capa: 'google' }), ev({ id: 's', capa: 'sgc' }), ev({ id: 'a', capa: 'agente' })];
    expect(filtrarPorCapas(l, new Set(['sgc', 'agente'])).map((e) => e.id)).toEqual(['s', 'a']);
    expect(filtrarPorCapas(l, new Set()).length).toBe(0);
  });
  it('formatea horas 12h', () => {
    expect(formatoHora(0)).toBe('12:00 AM');
    expect(formatoHora(8 * 60 + 5)).toBe('8:05 AM');
    expect(formatoHora(12 * 60)).toBe('12:00 PM');
    expect(formatoHora(16 * 60 + 30)).toBe('4:30 PM');
  });
  it('texto «hace»', () => {
    expect(textoHace(0)).toEqual({ clave: 'hace un momento' });
    expect(textoHace(null)).toEqual({ clave: 'hace un momento' });
    expect(textoHace(5)).toEqual({ clave: 'hace {n} min', n: 5 });
    expect(textoHace(130)).toEqual({ clave: 'hace {n} h', n: 2 });
    expect(textoHace(3000)).toEqual({ clave: 'hace {n} d', n: 2 });
  });
  it('rutas al registro: solo las conocidas, nunca para Google', () => {
    expect(rutaRegistro({ capa: 'sgc', ref_tabla: 'reuniones', ref_id: 'abc' })).toEqual(['/reuniones', 'abc']);
    expect(rutaRegistro({ capa: 'sgc', ref_tabla: 'reuniones', ref_id: null })).toBeNull();
    expect(rutaRegistro({ capa: 'sgc', ref_tabla: 'tareas', ref_id: 't1' })).toEqual(['/tareas', 'mis-tareas']);
    expect(rutaRegistro({ capa: 'sgc', ref_tabla: 'vehiculos_mantenimientos', ref_id: 'x' })).toBeNull();
    expect(rutaRegistro({ capa: 'google', ref_tabla: 'reuniones', ref_id: 'abc' })).toBeNull();
  });
});
