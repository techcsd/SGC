import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** EM6 — todo modal / toast / panel COMPARTIDO declara entrada y salida (animate.enter / animate.leave). */
const COMPARTIDOS = [
  'src/shared/components/form-drawer/form-drawer.html',
  'src/shared/components/confirm-dialog/confirm-dialog.html',
  'src/shared/components/toast/toast.html',
  'src/shared/components/buscador-maestro/buscador-maestro.html',
  'src/shared/components/shell/shell.html',
];

describe('entrada/salida de componentes compartidos (EM6)', () => {
  for (const f of COMPARTIDOS) {
    it(`${f} declara animate.enter y animate.leave`, () => {
      const html = readFileSync(join(process.cwd(), f), 'utf8');
      expect(html).toMatch(/animate\.enter/);
      expect(html).toMatch(/animate\.leave/);
    });
  }
});
