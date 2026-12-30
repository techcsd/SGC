// EO-H1 — Dev notes abre la nota pedida por ?id= (destino del redirect desde /notas/<id>).
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { describe, it, expect, vi } from 'vitest';
import { DevNotes } from './dev-notes';
import { NotasService } from '../../../../shared/services/notas.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { UserService } from '../../../core/services/user.service';

const nota = (id: string, updated_at: string) => ({
  id, owner_id: 'yo', titulo: id, contenido: '', color: null, pinned: false, archivada: false,
  created_at: '', updated_at, ambito: 'dev' as const, formato: 'markdown' as const, tags: [],
});

describe('DevNotes ?id= (EO-H1)', () => {
  it('abre la nota pedida y no la más reciente', async () => {
    localStorage.removeItem('sgc.devnotes.ultima-id');
    const svc = {
      getMisNotas: vi.fn(async () => [nota('reciente', '2026-12-29'), nota('pedida', '2026-01-01')]),
      getCompartidasConmigo: vi.fn(async () => []), getGrupos: vi.fn(async () => []),
      getDirectorioDesarrolladores: vi.fn(async () => []), getCompartidos: vi.fn(async () => []),
      getImagenesQuitadas: vi.fn(async () => []),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: NotasService, useValue: svc },
        { provide: Router, useValue: { navigate: vi.fn(async () => true) } },
        { provide: ActivatedRoute, useValue: { queryParams: of({ id: 'pedida' }), snapshot: { queryParamMap: convertToParamMap({ id: 'pedida' }) } } },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), errorFrom: vi.fn() } },
        { provide: UserService, useValue: { profile: signal({ id: 'yo' }), esDesarrollador: signal(true) } },
      ],
    });
    const fx = TestBed.createComponent(DevNotes); // sin detectChanges: solo la lógica de carga
    await fx.componentInstance.ngOnInit();
    expect(fx.componentInstance.activa()?.id).toBe('pedida');
    fx.componentInstance.ngOnDestroy();
  });
});
