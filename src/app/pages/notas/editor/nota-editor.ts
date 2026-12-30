import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  effect,
  ElementRef,
  viewChild,
  OnInit,
  OnDestroy,
} from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { Icon } from '../../../../shared/ui/icon/icon';
import { ImagenEditorConfig, RichEditor } from '../../../../shared/ui/rich-editor/rich-editor';
import { descargarUrl } from '../../../../shared/utils/descargar-archivo.util';
import { NotasService, DirectorioUsuario } from '../../../../shared/services/notas.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { UserService } from '../../../core/services/user.service';
import { JiraService } from '../../../../shared/services/jira.service';
import { AppVersionesService } from '../../../../shared/services/app-versiones.service';
import {
  Nota,
  NotaCompartido,
  NotaChecklistItem,
  NotaPermiso,
  NotaChecklistRefTipo,
  TareaVinculable,
  NOTA_COLORES,
} from '../../../../shared/models/nota.model';

import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
/**
 * AD9 — Editor de nota en PÁGINA COMPLETA con barra de herramientas tipo Word,
 * checklist "de verdad" (ítems clicables, reordenables, vinculables a una Tarea)
 * y "Compartir con…" desde la creación. Autosave (patrón U9). Reemplaza al drawer.
 *
 * El cuerpo se guarda como HTML en `notas.contenido` (contenteditable + execCommand,
 * sin sintaxis manual). El checklist vive en `sgc.nota_checklist_items`.
 */
@Component({
  selector: 'app-nota-editor',
  imports: [Icon, TranslatePipe, RichEditor],
  templateUrl: './nota-editor.html',
  styleUrl: './nota-editor.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotaEditor implements OnInit, OnDestroy {
  private notasSvc = inject(NotasService);
  protected i18n = inject(I18nService);
  private toast = inject(ToastService);
  private userService = inject(UserService);
  private jira = inject(JiraService);
  private versionesSvc = inject(AppVersionesService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  readonly COLORES = NOTA_COLORES;
  /** BP5 — solo Tecnología ve la acción "Mover a Dev notes". */
  readonly esDesarrollador = this.userService.esDesarrollador;
  private bodyRef = viewChild<ElementRef<HTMLDivElement>>('body');

  // Estado de la nota.
  notaId = signal<string | null>(null);
  ownerId = signal<string | null>(null);
  titulo = signal('');
  contenido = signal('');
  color = signal<string | null>(null);
  pinned = signal(false);
  archivada = signal(false);
  soloLectura = signal(false); // compartida-ver

  checklist = signal<NotaChecklistItem[]>([]);
  compartidos = signal<NotaCompartido[]>([]);
  directorio = signal<DirectorioUsuario[]>([]);
  tareas = signal<TareaVinculable[]>([]);
  // BP5 (F10) — el checklist enlaza tarea, issue o versión (ref_tipo). Issues/versiones
  // solo se cargan para Tecnología (son objetos de dev).
  issues = signal<{ id: string; label: string }[]>([]);
  versiones = signal<{ id: string; label: string }[]>([]);
  linkTipo = signal<NotaChecklistRefTipo>('tarea');

  nuevoItemTexto = signal('');
  compartirUsuario = signal<string | null>(null);
  compartirPermiso = signal<NotaPermiso>('ver');
  linkingItemId = signal<string | null>(null); // ítem cuyo selector de tarea está abierto

  loading = signal(true);
  /** EO-H1 — dev note abierta por quien no es de Tecnología: solo lectura, con el render de Markdown. */
  esDevNote = signal(false);
  readonly imagenesDevNote: ImagenEditorConfig = {
    resolverUrl: (src) => this.notasSvc.resolverImagenNota(src),
    subir: () => Promise.reject(new Error('solo lectura')),
    copiarAlPortapapeles: async () => undefined,
    descargar: async (url, nombre) => { await descargarUrl(url, nombre); },
    confirmarQuitar: async () => false,
    quitar: () => undefined,
  };
  private redirigiendo = false;
  guardando = signal(false);
  guardadoOk = signal(false);

  // BP2 — El cuerpo se pinta en el <div #body>, que vive dentro del @else de
  // @if(loading()). El queueMicrotask anterior corría antes de que el <div>
  // existiera → el HTML nunca se asignaba y la nota se veía vacía; peor: una
  // tecla en ese cuerpo vacío disparaba onBodyInput → autosave → la nota se
  // sobrescribía con basura. Ahora hidratamos cuando el elemento EXISTE (effect)
  // y bloqueamos onBodyInput/exec hasta que eso ocurra.
  private contenidoParaHidratar = signal<string | null>(null);
  private bodyHidratado = false;

  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastUpdatedAt: string | null = null;
  private destroyed = false;

  constructor() {
    // Pinta el cuerpo la primera vez que el <div #body> aparece en el DOM y ya
    // hay contenido cargado. Idempotente por el guard `bodyHidratado`.
    effect(() => {
      const el = this.bodyRef()?.nativeElement;
      const pending = this.contenidoParaHidratar();
      if (el && pending !== null && !this.bodyHidratado) {
        el.innerHTML = pending;
        this.bodyHidratado = true;
      }
    });
  }

  esNueva = computed(() => this.notaId() === null);
  /** Dueño de la nota persistida (guardar_nota solo deja al owner cambiar el ámbito). */
  esOwner = computed(() => {
    const owner = this.ownerId();
    return this.esNueva() || owner === (this.userService.profile()?.id ?? null);
  });
  checklistProgreso = computed(() => {
    const items = this.checklist();
    const done = items.filter((i) => i.done).length;
    return { done, total: items.length };
  });

  async ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id');
    // Directorio + tareas para los selectores (no bloquean el render).
    void this.cargarSelectores();
    if (id && id !== 'nueva') {
      await this.cargar(id);
    } else {
      // Nota nueva: el cuerpo nace vacío y el usuario escribe libremente.
      this.bodyHidratado = true;
      this.loading.set(false);
    }
  }

  ngOnDestroy() {
    this.destroyed = true;
    // CS3 — había un guardado pendiente (debounce de 800ms) y se cancelaba sin
    // más: el último cambio se perdía en silencio al cerrar rápido. Lo volcamos
    // antes de evaluar si la nota quedó vacía (si no, correrían en carrera).
    const pendiente = this.saveTimer !== null;
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    (async () => {
      if (pendiente) await this.guardar().catch(() => { /* best-effort */ });
      // Descarta una nota totalmente vacía creada al vuelo (sin título/cuerpo/checklist/compartidos).
      await this.descartarSiVacia();
    })();
  }

  private async cargarSelectores() {
    try {
      const [dir, tar] = await Promise.all([
        this.notasSvc.getDirectorio(),
        this.notasSvc.getTareasVinculables(),
      ]);
      this.directorio.set(dir.filter((u) => u.id !== this.userService.profile()?.id));
      this.tareas.set(tar);
      // BP5 (F10) — issues + versiones vinculables (solo Tecnología las gestiona).
      if (this.esDesarrollador()) {
        this.jira.listar().then((is) => this.issues.set(is.map((i) => ({ id: i.id, label: i.titulo }))))
          .catch(() => { /* opcional */ });
        this.versionesSvc.getHistorial().then((vs) => this.versiones.set(
          vs.map((v) => ({ id: v.id, label: `${v.plataforma === 'movil' ? 'App' : 'Web'} ${v.version}` })),
        )).catch(() => { /* opcional */ });
      }
    } catch {
      /* selectores opcionales */
    }
  }

  private async cargar(id: string) {
    this.loading.set(true);
    this.bodyHidratado = false;
    this.contenidoParaHidratar.set(null);
    try {
      // AH18 — traer la nota DIRECTO por id (RLS decide acceso). Evita el bug de
      // "no muestra nada / da error" que causaba traer todas-mis-notas y filtrar
      // cuando el perfil aún no estaba cargado (carrera) o en casos borde.
      const miId = this.userService.profile()?.id ?? null;
      const nota = await this.notasSvc.getNota(id, miId);
      const permiso: NotaPermiso =
        !nota || (miId && nota.owner_id === miId) ? 'editar' : nota.mi_permiso ?? 'ver';
      if (!nota) {
        this.toast.error(this.i18n.t('Nota no encontrada'), 'Puede que ya no exista o no tengas acceso.');
        this.router.navigate(['/notas']);
        return;
      }
      // EO-H1 — una dev note es Markdown: este editor (HTML) la reescribiría al autoguardar.
      if (nota.ambito === 'dev') {
        if (this.userService.esDesarrollador()) {
          this.redirigiendo = true;
          void this.router.navigate(['/tecnologia/dev-notes'], { queryParams: { id: nota.id }, replaceUrl: true });
          return;
        }
        this.esDevNote.set(true);
      }
      this.notaId.set(nota.id);
      this.ownerId.set(nota.owner_id);
      this.titulo.set(nota.titulo ?? '');
      this.contenido.set(nota.contenido ?? '');
      this.color.set(nota.color);
      this.pinned.set(nota.pinned);
      this.archivada.set(nota.archivada);
      this.lastUpdatedAt = nota.updated_at;
      this.soloLectura.set(permiso === 'ver' || this.esDevNote());
      // Dispara la hidratación del cuerpo (el effect la aplica cuando el <div> exista).
      this.contenidoParaHidratar.set(nota.contenido ?? '');
      // Renderiza el cuerpo YA; checklist/compartidos cargan después sin bloquearlo.
      this.loading.set(false);
      await Promise.all([this.recargarChecklist(), this.recargarCompartidos()]);
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo abrir la nota');
    } finally {
      // En el redirect no se pinta nada editable mientras el router cambia de pantalla.
      if (!this.redirigiendo) this.loading.set(false);
    }
  }

  private async recargarChecklist() {
    const id = this.notaId();
    if (!id) return;
    try {
      this.checklist.set(await this.notasSvc.getChecklist(id));
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo cargar el checklist');
    }
  }

  private async recargarCompartidos() {
    const id = this.notaId();
    if (!id || this.soloLectura()) return;
    try {
      this.compartidos.set(await this.notasSvc.getCompartidos(id));
    } catch {
      /* solo el dueño puede leerlos */
    }
  }

  // ── Asegura que exista la nota (para checklist/compartir/autosave) ─────────
  private async ensureNota(): Promise<string | null> {
    if (this.notaId()) return this.notaId();
    const id = crypto.randomUUID();
    try {
      const res = await this.notasSvc.guardarNota(
        {
          id,
          titulo: this.titulo().trim(),
          contenido: this.contenido(),
          color: this.color(),
          pinned: this.pinned(),
          archivada: this.archivada(),
        },
        null,
      );
      this.notaId.set(res.nota.id);
      this.ownerId.set(res.nota.owner_id);
      this.lastUpdatedAt = res.nota.updated_at;
      // Reement URL sin recargar para que el detalle tenga id estable.
      this.router.navigate(['/notas', res.nota.id], { replaceUrl: true });
      return res.nota.id;
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo crear la nota');
      return null;
    }
  }

  // ── Barra de herramientas (contenteditable) ────────────────────────────────
  exec(cmd: string, value?: string) {
    if (this.soloLectura() || !this.bodyHidratado) return;
    this.bodyRef()?.nativeElement.focus();
    document.execCommand(cmd, false, value);
    this.onBodyInput();
  }

  onBodyInput() {
    // Nunca leer el <div> antes de que el HTML cargado se haya pintado en él:
    // hacerlo capturaría un cuerpo vacío y borraría la nota en el autosave (BP2).
    if (!this.bodyHidratado) return;
    const html = this.bodyRef()?.nativeElement.innerHTML ?? '';
    this.contenido.set(html);
    this.programarGuardado();
  }

  onTitulo(value: string) {
    this.titulo.set(value);
    this.programarGuardado();
  }

  setColor(c: string | null) {
    if (this.soloLectura()) return;
    this.color.set(this.color() === c ? null : c);
    this.programarGuardado();
  }

  togglePin() {
    if (this.soloLectura()) return;
    this.pinned.update((v) => !v);
    this.programarGuardado();
  }

  toggleArchivar() {
    if (this.soloLectura()) return;
    this.archivada.update((v) => !v);
    this.programarGuardado();
  }

  // ── Autosave (debounce, patrón U9) ─────────────────────────────────────────
  private programarGuardado() {
    if (this.soloLectura()) return;
    this.guardadoOk.set(false);
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.guardar(), 800);
  }

  async guardar() {
    if (this.soloLectura() || this.guardando()) return;
    // CO16 — la bandera va antes del primer await (ensureNota también es async).
    this.guardando.set(true);
    try {
      const id = await this.ensureNota();
      if (!id) return;
      const res = await this.notasSvc.guardarNota(
        {
          id,
          titulo: this.titulo().trim(),
          contenido: this.contenido(),
          color: this.color(),
          pinned: this.pinned(),
          archivada: this.archivada(),
        },
        this.lastUpdatedAt,
      );
      this.lastUpdatedAt = res.nota.updated_at;
      this.guardadoOk.set(true);
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo guardar la nota');
    } finally {
      this.guardando.set(false);
    }
  }

  // ── Checklist ───────────────────────────────────────────────────────────────
  async agregarItem() {
    const texto = this.nuevoItemTexto().trim();
    if (!texto || this.soloLectura()) return;
    const id = await this.ensureNota();
    if (!id) return;
    try {
      const orden = (this.checklist().at(-1)?.orden ?? 0) + 1;
      const item = await this.notasSvc.addChecklistItem(id, texto, orden);
      this.checklist.update((l) => [...l, item]);
      this.nuevoItemTexto.set('');
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo agregar el ítem');
    }
  }

  async toggleItem(item: NotaChecklistItem) {
    if (this.soloLectura()) return;
    const next = !item.done;
    this.checklist.update((l) => l.map((i) => (i.id === item.id ? { ...i, done: next } : i)));
    try {
      await this.notasSvc.updateChecklistItem(item.id, { done: next });
    } catch (e: unknown) {
      this.checklist.update((l) => l.map((i) => (i.id === item.id ? { ...i, done: !next } : i)));
      this.toast.errorFrom(e, 'No se pudo actualizar el ítem');
    }
  }

  async editarTextoItem(item: NotaChecklistItem, texto: string) {
    if (this.soloLectura() || texto === item.texto) return;
    this.checklist.update((l) => l.map((i) => (i.id === item.id ? { ...i, texto } : i)));
    try {
      await this.notasSvc.updateChecklistItem(item.id, { texto });
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo guardar el texto');
    }
  }

  async quitarItem(item: NotaChecklistItem) {
    if (this.soloLectura()) return;
    this.checklist.update((l) => l.filter((i) => i.id !== item.id));
    try {
      await this.notasSvc.removeChecklistItem(item.id);
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo quitar el ítem');
      await this.recargarChecklist();
    }
  }

  async moverItem(item: NotaChecklistItem, dir: -1 | 1) {
    if (this.soloLectura()) return;
    const list = [...this.checklist()];
    const idx = list.findIndex((i) => i.id === item.id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= list.length) return;
    [list[idx], list[swap]] = [list[swap], list[idx]];
    const reordered = list.map((i, n) => ({ ...i, orden: n + 1 }));
    this.checklist.set(reordered);
    try {
      await this.notasSvc.reordenarChecklist(reordered.map((i) => ({ id: i.id, orden: i.orden })));
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo reordenar');
      await this.recargarChecklist();
    }
  }

  abrirVincular(item: NotaChecklistItem) {
    this.linkingItemId.set(this.linkingItemId() === item.id ? null : item.id);
  }

  async vincularTarea(item: NotaChecklistItem, tareaId: string) {
    this.linkingItemId.set(null);
    try {
      await this.notasSvc.linkChecklistItem(item.id, tareaId ? 'tarea' : null, tareaId || null);
      await this.recargarChecklist();
      if (tareaId) this.toast.success(this.i18n.t('Vinculado a la tarea'), 'El ítem se marcará solo cuando la tarea se complete.');
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo vincular');
    }
  }

  /** BP5 (F10) — vincula el ítem a un issue o una versión (ref_tipo). */
  async vincularRef(item: NotaChecklistItem, tipo: NotaChecklistRefTipo, refId: string) {
    this.linkingItemId.set(null);
    if (!refId) return;
    try {
      await this.notasSvc.linkChecklistItem(item.id, tipo, refId);
      await this.recargarChecklist();
      this.toast.success(tipo === 'issue' ? 'Vinculado al issue' : 'Vinculado a la versión');
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo vincular');
    }
  }

  async desvincularTarea(item: NotaChecklistItem) {
    try {
      await this.notasSvc.linkChecklistItem(item.id, null, null);
      await this.recargarChecklist();
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo desvincular');
    }
  }

  // ── Compartir ────────────────────────────────────────────────────────────────
  async agregarCompartido() {
    const usuarioId = this.compartirUsuario();
    if (!usuarioId || this.soloLectura()) return;
    const id = await this.ensureNota();
    if (!id) return;
    try {
      await this.notasSvc.compartir(id, usuarioId, this.compartirPermiso());
      this.compartirUsuario.set(null);
      await this.recargarCompartidos();
      this.toast.success(this.i18n.t('Nota compartida'));
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo compartir');
    }
  }

  async cambiarPermiso(c: NotaCompartido, permiso: NotaPermiso) {
    const id = this.notaId();
    if (!id) return;
    try {
      await this.notasSvc.cambiarPermiso(id, c.usuario_id, permiso);
      await this.recargarCompartidos();
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo cambiar el permiso');
    }
  }

  async quitarCompartido(c: NotaCompartido) {
    const id = this.notaId();
    if (!id) return;
    try {
      await this.notasSvc.quitarCompartido(id, c.usuario_id);
      await this.recargarCompartidos();
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo quitar');
    }
  }

  private async descartarSiVacia() {
    const id = this.notaId();
    if (!id || this.soloLectura()) return;
    const vacia =
      !this.titulo().trim() &&
      !this.textoPlano(this.contenido()).trim() &&
      this.checklist().length === 0 &&
      this.compartidos().length === 0;
    if (vacia) {
      try {
        await this.notasSvc.eliminarNota(id);
      } catch {
        /* best-effort */
      }
    }
  }

  private textoPlano(html: string): string {
    return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
  }

  // ── BP5 — Mover esta nota general a "Dev notes" (ambito='dev') ──────────────
  // Solo Tecnología + dueño. Tras moverla deja de verse en /notas (filtra
  // ambito='general') y aparece en /tecnologia/dev-notes.
  async moverADevNotes() {
    if (this.soloLectura() || !this.esDesarrollador() || !this.esOwner()) return;
    const id = this.notaId();
    if (!id) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    try {
      const res = await this.notasSvc.guardarNota(
        {
          id,
          titulo: this.titulo().trim(),
          contenido: this.contenido(),
          color: this.color(),
          pinned: this.pinned(),
          archivada: this.archivada(),
          ambito: 'dev',
        },
        this.lastUpdatedAt,
      );
      this.lastUpdatedAt = res.nota.updated_at;
      this.toast.success(this.i18n.t('Movida a Dev notes'));
      this.router.navigate(['/tecnologia/dev-notes']);
    } catch (e: unknown) {
      this.toast.errorFrom(e, 'No se pudo mover a Dev notes');
    }
  }

  volver() {
    this.router.navigate(['/notas']);
  }
}
