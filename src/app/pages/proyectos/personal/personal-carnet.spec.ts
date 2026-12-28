import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { PersonalCarnet } from './personal-carnet';
import { PersonalObra } from '../../../../shared/models/personal-obra.model';

function crear(): PersonalCarnet {
  TestBed.configureTestingModule({});
  const f = TestBed.createComponent(PersonalCarnet);
  const p = {
    id: 'x', nombre: 'Mesie', apellido: 'Bonjour', nacionalidad: 'haitiano', tipo_documento: 'cedula',
    documento_numero: '3089423985484', carnet_numero: 'CSD-000009', cargo: { nombre: 'Albañil', codigo: 'ALB' },
    proyecto: { nombre: 'Riviera Bay TEST' },
  } as unknown as PersonalObra;
  f.componentRef.setInput('personal', p);
  return f.componentInstance;
}

describe('PersonalCarnet — impresión (EI9)', () => {
  it('carta: una hoja carta con frente y dorso lado a lado, sin banda azul ni relleno de teléfono', () => {
    const html = crear().construirHtmlImpresion('carta', '', 'data:image/png;base64,AAAA');
    expect(html).toContain('@page { size: letter; margin: 12mm; }');
    expect(html).toContain('class="par"');
    expect(html).not.toContain('CONSTRUCTORA SD</b>'); // sin banda azul
    expect(html).not.toContain('(809) 000-0000'); // EI-H5
    expect(html).not.toContain('llama al');
  });

  it('vuelca el HTML de impresión si EI_DUMP_PRINT está definido (para medir páginas con Playwright)', () => {
    const dir = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.['EI_DUMP_PRINT'];
    if (!dir) return;
    const c = crear();
    for (const m of ['carta', 'cr80', 'lote'] as const) writeFileSync(`${dir}/carnet-${m}.html`, c.construirHtmlImpresion(m, '', ''));
  });

  it('CR80: dos páginas exactas del tamaño del carnet, sin márgenes', () => {
    const html = crear().construirHtmlImpresion('cr80', '', '');
    expect(html).toContain('@page { size: 85.6mm 53.98mm; margin: 0; }');
    expect((html.match(/class="pagina"/g) ?? []).length).toBe(2);
  });

  it('lote: 4 pares (8 caras) en una hoja', () => {
    const html = crear().construirHtmlImpresion('lote', '', '');
    expect((html.match(/class="par"/g) ?? []).length).toBe(4);
  });

  it('con teléfono configurado sí imprime la frase; escapa texto de usuario', () => {
    const c = crear();
    expect(c.construirHtmlImpresion('carta', '', '', '809-555-0100')).toContain('llama al 809-555-0100');
    TestBed.resetTestingModule();
    const html = (() => {
      const f = TestBed.createComponent(PersonalCarnet);
      f.componentRef.setInput('personal', { nombre: '<b>x</b>', apellido: '', nacionalidad: 'otro', carnet_numero: 'C1' } as unknown as PersonalObra);
      return f.componentInstance.construirHtmlImpresion('carta', '', '');
    })();
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('EL1 — carnets de varias personas', () => {
  it('4 pares por hoja carta: 5 personas × 1 copia = 2 hojas; cada persona con su número', async () => {
    const { construirHtmlLotePersonas } = await import('./carnet-html.util');
    const mk = (n: number) => ({
      persona: { id: `p${n}`, nombre: `Persona${n}`, apellido: 'X', nacionalidad: 'dominicano', carnet_numero: `CSD-00000${n}`, proyecto: { nombre: 'Obra' } } as unknown as PersonalObra,
      foto: '', qr: 'data:image/png;base64,AAAA',
    });
    const html = construirHtmlLotePersonas([1, 2, 3, 4, 5].map(mk));
    expect((html.match(/class="hoja-carnets"/g) ?? []).length).toBe(2);
    expect((html.match(/class="par"/g) ?? []).length).toBe(5);
    expect(html).toContain('CSD-000005');
  });

  it('copias: 2 personas × 3 copias = 6 pares en 2 hojas', async () => {
    const { construirHtmlLotePersonas } = await import('./carnet-html.util');
    const mk = (n: number) => ({ persona: { id: `p${n}`, nombre: `P${n}`, nacionalidad: 'dominicano', carnet_numero: `CSD-00000${n}` } as unknown as PersonalObra, foto: '', qr: '' });
    const html = construirHtmlLotePersonas([mk(1), mk(2)], '', 3);
    expect((html.match(/class="par"/g) ?? []).length).toBe(6);
    expect((html.match(/class="hoja-carnets"/g) ?? []).length).toBe(2);
  });
});

describe('EM4 — 8 carnets por hoja a doble cara', () => {
  const mk = (n: number) => ({
    persona: { id: `p${n}`, nombre: `P${n}`, nacionalidad: 'dominicano', carnet_numero: `CSD-${n}` } as unknown as PersonalObra, foto: '', qr: '',
  });
  const paginas = (html: string) => new DOMParser().parseFromString(html, 'text/html').querySelectorAll('.pagina8');

  it('17 carnets = 3 hojas (frente y dorso alternados)', async () => {
    const { construirHtmlHoja8 } = await import('./carnet-html.util');
    const p = paginas(construirHtmlHoja8(Array.from({ length: 17 }, (_, i) => mk(i + 1))));
    expect([...p].map((x) => x.classList.contains('frente'))).toEqual([true, false, true, false, true, false]);
    expect(p[4].querySelectorAll('.card').length).toBe(1);
  });

  it('cada dorso queda en la misma fila y en la columna espejo de su frente', async () => {
    const { construirHtmlHoja8 } = await import('./carnet-html.util');
    const [frente, dorso] = paginas(construirHtmlHoja8([mk(1), mk(2), mk(3)]));
    const pos = (pag: Element) => [...pag.querySelectorAll<HTMLElement>('.celda')].map((c) =>
      [c.textContent?.match(/CSD-\d+/)?.[0], c.getAttribute('style')]);
    expect(pos(frente)).toEqual([['CSD-1', 'grid-row:1;grid-column:1'], ['CSD-2', 'grid-row:1;grid-column:2'], ['CSD-3', 'grid-row:2;grid-column:1']]);
    expect(pos(dorso)).toEqual([['CSD-1', 'grid-row:1;grid-column:2'], ['CSD-2', 'grid-row:1;grid-column:1'], ['CSD-3', 'grid-row:2;grid-column:2']]);
  });
});
