// EO-H1 — una dev note abierta por /notas/<id> no puede caer en el editor de notas generales (reescribiría su markdown).
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { signal } from '@angular/core';
import { describe, it, expect, vi } from 'vitest';
import { NotaEditor } from './nota-editor';
import { NotasService } from '../../../../shared/services/notas.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { UserService } from '../../../core/services/user.service';
import { JiraService } from '../../../../shared/services/jira.service';
import { AppVersionesService } from '../../../../shared/services/app-versiones.service';

const devNote = {
  id: 'n1', owner_id: 'yo', titulo: 'Ronda', contenido: '## Plan\n\n![](nota-img:a/b.png)', color: null, pinned: false, archivada: false,
  created_at: '', updated_at: 't', ambito: 'dev' as const, formato: 'markdown' as const,
};

async function montar(esDesarrollador: boolean) {
  const svc = {
    getNota: vi.fn(async () => ({ ...devNote })),
    getDirectorio: vi.fn(async () => []), getTareasVinculables: vi.fn(async () => []),
    getChecklist: vi.fn(async () => []), getCompartidos: vi.fn(async () => []),
    guardarNota: vi.fn(), eliminarNota: vi.fn(), resolverImagenNota: vi.fn(async () => ''),
  };
  const router = { navigate: vi.fn(async () => true) };
  TestBed.configureTestingModule({
    providers: [
      { provide: NotasService, useValue: svc },
      { provide: Router, useValue: router },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'n1' }) } } },
      { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), errorFrom: vi.fn() } },
      { provide: UserService, useValue: { profile: signal({ id: 'yo' }), esDesarrollador: signal(esDesarrollador) } },
      { provide: JiraService, useValue: { listar: async () => [] } },
      { provide: AppVersionesService, useValue: { getHistorial: async () => [] } },
    ],
  });
  const fx = TestBed.createComponent(NotaEditor);
  fx.detectChanges();
  await fx.whenStable();
  fx.detectChanges();
  return { fx, svc, router, el: fx.nativeElement as HTMLElement };
}

describe('NotaEditor con una dev note (EO-H1)', () => {
  it('Tecnología: redirige a Dev notes sin montar el editor ni guardar', async () => {
    const { fx, svc, router, el } = await montar(true);
    expect(router.navigate).toHaveBeenCalledWith(['/tecnologia/dev-notes'], { queryParams: { id: 'n1' }, replaceUrl: true });
    expect(el.querySelector('.nota-editor__body')).toBeNull();
    expect(el.querySelector('.nota-editor__titulo')).toBeNull();
    fx.destroy();
    expect(svc.guardarNota).not.toHaveBeenCalled();
    expect(svc.eliminarNota).not.toHaveBeenCalled();
  });

  it('el resto: solo lectura, sin contenteditable ni autoguardado', async () => {
    const { fx, svc, router, el } = await montar(false);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(el.querySelector('[contenteditable="true"].nota-editor__body')).toBeNull();
    expect(el.querySelector('app-rich-editor')).toBeTruthy();
    expect(el.querySelector<HTMLInputElement>('.nota-editor__titulo')!.disabled).toBe(true);
    await fx.componentInstance.guardar();
    fx.destroy();
    expect(svc.guardarNota).not.toHaveBeenCalled();
    expect(svc.eliminarNota).not.toHaveBeenCalled();
  });
});
