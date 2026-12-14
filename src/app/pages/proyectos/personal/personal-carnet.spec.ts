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
