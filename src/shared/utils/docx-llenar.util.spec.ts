import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { contarHuecosDocx, llenarDocx, llenarHuecosXml, textoPlanoDocx } from './docx-llenar.util';

const DIR = 'assets/legal-plantillas/2026/';
const leer = (f: string) => new Uint8Array(readFileSync(DIR + f));

describe('llenarHuecosXml', () => {
  it('reemplaza en orden, escapa XML y deja la raya si el valor viene vacío', () => {
    const xml = '<w:p><w:r><w:t>Yo, ______ y ______ &amp; _____</w:t></w:r></w:p>';
    const { xml: out, huecos } = llenarHuecosXml(xml, ['Ana <1>', '', 'Luz']);
    expect(huecos).toBe(3);
    expect(out).toContain('Ana &lt;1&gt;');
    expect(out).toContain('y ______ &amp;'); // el segundo quedó con su raya
    expect(out).toContain('Luz');
  });

  it('un hueco partido en varios runs se llena una sola vez y se borran las rayas sobrantes', () => {
    const xml = '<w:p><w:r><w:t>Nombre: ___</w:t></w:r><w:r><w:t>____</w:t></w:r><w:r><w:t>__ fin</w:t></w:r></w:p>';
    const { xml: out, huecos } = llenarHuecosXml(xml, ['Juan Pérez']);
    expect(huecos).toBe(1);
    const plano = [...out.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
    expect(plano).toBe('Nombre: Juan Pérez fin');
  });

  it('dos rayas separadas por tabuladores son DOS huecos (líneas de firma)', () => {
    const xml = '<w:p><w:r><w:t>____</w:t></w:r><w:r><w:tab/></w:r><w:r><w:t>____</w:t></w:r></w:p>';
    expect(llenarHuecosXml(xml, []).huecos).toBe(2);
  });

  it('el contador sigue entre párrafos (el orden es el del documento)', () => {
    const xml = '<w:p><w:r><w:t>A ___</w:t></w:r></w:p><w:p><w:r><w:t>B ___</w:t></w:r></w:p>';
    const { xml: out } = llenarHuecosXml(xml, ['uno', 'dos']);
    expect(out).toContain('A uno');
    expect(out).toContain('B dos');
  });
});

describe('plantillas reales 2026 (EJ6)', () => {
  const ESPERADO: Record<string, number> = {
    'contrato-personal-obra-2026.docx': 36,
    'recibo-descargo-csd-2026.docx': 25,
    'recibo-descargo-maestro-2026.docx': 27,
    'carta-renuncia-2026.docx': 14,
  };

  for (const [f, n] of Object.entries(ESPERADO)) {
    it(`${f}: detecta ${n} espacios`, async () => {
      expect(await contarHuecosDocx(leer(f))).toBe(n);
    });
  }

  it('contrato: llena nombre, nacionalidad (femenino), documento, domicilio y cargo en su lugar y es un .docx válido', async () => {
    const v: (string | null)[] = Array(36).fill(null);
    v[4] = 'María Pérez'; v[5] = 'haitiana'; v[6] = '001-1234567-8'; v[7] = 'Calle 2 #5, Los Mina'; v[8] = 'Albañil';
    v[11] = 'TRESCIENTOS CINCUENTA'; v[12] = '350';
    const out = await llenarDocx(leer('contrato-personal-obra-2026.docx'), v);
    const plano = await textoPlanoDocx(out);
    expect(plano).toContain('el señor María Pérez,de nacionalidad haitiana, mayor de edad');
    expect(plano).toContain('No. 001-1234567-8, domiciliado y residente en Calle 2 #5, Los Mina');
    expect(plano).toContain('en calidad de Albañil');
    expect(plano).toContain('TRESCIENTOS CINCUENTA PESOS DOMINICANOS (RD$350.00)');
    // Los no llenados siguen con su raya y el total de espacios restantes baja justo en 7
    expect(await contarHuecosDocx(out)).toBe(36 - 7);
  });

  it('carta de renuncia: nombre y documento van en LOS DOS bloques de firma', async () => {
    const v: (string | null)[] = Array(14).fill(null);
    v[9] = 'Pedro Gil'; v[10] = '402-0000000-1'; v[12] = 'Pedro Gil'; v[13] = '402-0000000-1';
    const plano = await textoPlanoDocx(await llenarDocx(leer('carta-renuncia-2026.docx'), v));
    expect(plano.match(/Nombre: Pedro Gil/g)?.length).toBe(2);
    expect(plano.match(/No\. de Identificación: 402-0000000-1/g)?.length).toBe(2);
  });

  it('descargo maestro: nombre del maestro y su documento en el «PRIMERO»', async () => {
    const v: (string | null)[] = Array(27).fill(null);
    v[4] = 'Juan Maestro'; v[5] = '001-9999999-9';
    const plano = await textoPlanoDocx(await llenarDocx(leer('recibo-descargo-maestro-2026.docx'), v));
    expect(plano).toContain('Que entre Juan Maestro, portador del documento de identidad No. 001-9999999-9 y mi persona');
  });
});
