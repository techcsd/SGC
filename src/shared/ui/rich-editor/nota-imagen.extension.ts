import Image from '@tiptap/extension-image';
import type { Editor } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';

/**
 * CS2/CT2 — imagen pegada/arrastrada en una nota. Reusa el nodo `image` estándar
 * (así el Markdown sigue siendo `![alt](src)`, sin tocar `tiptap-markdown`) pero
 * con un `NodeView` casero: el `src` que se guarda es `nota-img:<ruta>` (nunca
 * una URL firmada, que caduca) y este NodeView la resuelve a una URL mostrable
 * al vuelo. Miniatura acotada (CT2: antes ocupaba varias pantallas de alto),
 * barra de acciones siempre visible (antes solo al hover — Xaviel no la vio),
 * visor a pantalla completa, y «Quitar» con confirmación que también funciona
 * con `Supr`/`Backspace` sobre la imagen seleccionada.
 *
 * DG7 — «Quitar» ya NO borra el archivo al instante: pide confirmación con el
 * `confirm-dialog` de la app (vía `confirmarQuitar`, que el consumidor conecta a
 * un diálogo Angular; si no se provee, cae a `window.confirm` — p. ej. en los
 * tests de este archivo o en `markdown-roundtrip.spec.ts`, que no montan UI), y
 * tras confirmar avisa a `onQuitar(src, deshacer)`: el consumidor archiva la
 * ruta en `sgc.nota_imagenes_quitadas` (papelera de 30 días; el borrado real del
 * archivo lo hace solo el cron) y puede ofrecer «Deshacer» llamando a `deshacer`.
 */
export interface NotaImagenOptions {
  resolverUrl: (src: string) => Promise<string>;
  copiarAlPortapapeles: (url: string) => Promise<void>;
  descargar: (url: string, nombre: string) => void | Promise<void>;
  /** Pide confirmación antes de quitar. `true` = sigue adelante. */
  confirmarQuitar: (src: string) => Promise<boolean>;
  /** Se llama tras confirmar Y quitar el nodo del documento (ya no está en el
   *  editor). `deshacer()` reinserta la imagen en la MISMA posición. */
  onQuitar: (src: string, deshacer: () => void) => void;
  /** EA6 — aviso al usuario (toast) sin tocar el DOM de los botones de icono. */
  notificar: (tipo: 'ok' | 'error', titulo: string, detalle?: string) => void;
}

const MENSAJE_CONFIRMAR_QUITAR = '¿Quitar esta imagen de la nota?';

/**
 * DG7 — único punto de entrada para quitar una imagen (botón «Quitar», visor a
 * pantalla completa, atajo Supr/Backspace con la imagen seleccionada): pide
 * confirmación y, si se confirma, ejecuta `remover()` (quita el nodo del
 * documento) y avisa a `onQuitar`.
 *
 * `deshacer` es `editor.commands.undo()` — NO se reimplementa una pila de
 * deshacer propia. `remover()` es una transacción normal del editor (no se le
 * pone `addToHistory: false`), así que ya entra sola al historial nativo de
 * ProseMirror: `Ctrl+Z` la revierte sin que esta extensión intercepte esa
 * tecla, y el botón «Deshacer» del toast (10 s, lo arma el consumidor) solo
 * necesita invocar el mismo `undo()` para devolver la imagen exactamente a su
 * posición. Si el usuario sigue editando antes de esos 10 s, `undo()` revierte
 * ese cambio más reciente en su lugar — mismo comportamiento esperable de
 * cualquier deshacer de editor, y evita mantener un snapshot de posición aparte.
 */
async function solicitarQuitar(
  editor: Editor,
  options: NotaImagenOptions,
  src: string,
  remover: () => void,
): Promise<void> {
  const ok = await options.confirmarQuitar(src);
  if (!ok) return;
  remover();
  options.onQuitar(src, () => editor.commands.undo());
}

export const NotaImagen = Image.extend<NotaImagenOptions>({
  addOptions() {
    return {
      ...this.parent?.(),
      inline: false,
      HTMLAttributes: {},
      resolverUrl: async (src: string) => src,
      copiarAlPortapapeles: async () => { throw new Error('No configurado.'); },
      descargar: () => {},
      confirmarQuitar: async () => confirm(MENSAJE_CONFIRMAR_QUITAR),
      onQuitar: () => {},
      notificar: () => {},
    };
  },

  // CT2/DG7 — Supr/Backspace con la imagen seleccionada (NodeSelection de este
  // tipo) pasan por el mismo `solicitarQuitar` que el botón «Quitar».
  addKeyboardShortcuts() {
    const quitarSiSeleccionada = (): boolean => {
      const { selection } = this.editor.state;
      if (!(selection instanceof NodeSelection) || selection.node.type.name !== this.name) return false;
      const src = (selection.node.attrs['src'] as string) ?? '';
      void solicitarQuitar(this.editor, this.options, src, () => {
        this.editor.commands.deleteSelection();
      });
      return true; // swallow Supr/Retroceso mientras se decide (evita borrar texto alrededor)
    };
    return { Delete: quitarSiSeleccionada, Backspace: quitarSiSeleccionada };
  },

  addNodeView() {
    return ({ node, editor, getPos }) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'nota-img';
      wrapper.contentEditable = 'false';

      const img = document.createElement('img');
      img.alt = (node.attrs['alt'] as string) ?? '';
      img.className = 'nota-img__img';
      img.title = 'Ver a pantalla completa';
      // EA5 — accesible por teclado (Enter/Espacio abre) y con cursor de zoom.
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', 'Ver imagen a pantalla completa');
      img.style.cursor = 'zoom-in';
      wrapper.appendChild(img);

      const estado = document.createElement('div');
      estado.className = 'nota-img__estado';
      estado.textContent = 'Subiendo imagen…';
      wrapper.appendChild(estado);

      // DB2 — la barra va DEBAJO de la miniatura (la barra flotante de CT2 tapaba
      // media captura de teléfono) con iconos SVG (AW12) + nombre · tamaño.
      const barra = document.createElement('div');
      barra.className = 'nota-img__barra';
      const meta = document.createElement('span');
      meta.className = 'nota-img__meta';
      barra.appendChild(meta);
      const SVGS: Record<string, string> = {
        full: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
        copiar: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
        quitar: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>',
      };
      const mkBtn = (clave: keyof typeof SVGS, aria: string, clase = ''): HTMLButtonElement => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `nota-img__btn ${clase}`.trim();
        b.setAttribute('aria-label', aria);
        b.title = aria;
        b.innerHTML = SVGS[clave];
        return b;
      };
      const btnFull = mkBtn('full', 'Pantalla completa');
      const btnCopiar = mkBtn('copiar', 'Copiar imagen');
      const btnQuitar = mkBtn('quitar', 'Quitar', 'nota-img__btn--danger');
      barra.append(btnFull, btnCopiar, btnQuitar);
      wrapper.appendChild(barra);
      // EA6 — región viva (lectores de pantalla) para el feedback de «Copiar»; los
      // botones de icono NUNCA cambian su contenido (el SVG no se reemplaza).
      const vivo = document.createElement('span');
      vivo.setAttribute('aria-live', 'polite');
      vivo.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;';
      wrapper.appendChild(vivo);

      let urlActual = '';
      const rutaOriginal = (node.attrs['src'] as string) ?? '';
      const nombreArchivo = decodeURIComponent(rutaOriginal.split('/').pop() ?? 'imagen')
        .replace(/^nota-img:/, '').slice(0, 40);
      meta.textContent = nombreArchivo;
      img.dataset['ruta'] = rutaOriginal;

      this.options
        .resolverUrl(rutaOriginal)
        .then((url: string) => {
          urlActual = url;
          img.src = url;
          img.onload = () => {
            estado.remove();
            if (img.naturalWidth) meta.textContent = `${nombreArchivo} · ${img.naturalWidth}×${img.naturalHeight}`;
          };
          // EC8 — si la firma venció (1 h) la miniatura falla: se vuelve a pedir UNA vez antes de rendirse.
          let reintentada = false;
          img.onerror = () => {
            if (reintentada) { estado.textContent = 'No se pudo cargar la imagen.'; return; }
            reintentada = true;
            this.options.resolverUrl(rutaOriginal)
              .then((u: string) => { urlActual = u; img.src = u; })
              .catch(() => { estado.textContent = 'No se pudo cargar la imagen.'; });
          };
        })
        .catch(() => {
          estado.textContent = 'No se pudo cargar la imagen.';
        });

      // EA6 — feedback sin tocar el SVG: título/clase temporales + aria-live. Solo un
      // botón de TEXTO (el del visor, `esTexto`) puede cambiar su etiqueta.
      const feedback = (btn: HTMLButtonElement, msg: string, esTexto: boolean) => {
        vivo.textContent = msg;
        const tituloOriginal = btn.title;
        const etiquetaOriginal = esTexto ? btn.textContent : null;
        btn.classList.add('nota-img__btn--ok');
        btn.title = msg;
        if (esTexto) btn.textContent = msg;
        setTimeout(() => {
          btn.classList.remove('nota-img__btn--ok');
          btn.title = tituloOriginal;
          if (esTexto && etiquetaOriginal !== null) btn.textContent = etiquetaOriginal;
          vivo.textContent = '';
        }, 1800);
      };
      // EC8 — la firma de Storage vence: copiar/descargar/pantalla completa piden una URL FRESCA en el momento de la acción
      // (nunca reutilizan la que se firmó al pintar la nota; vencida respondía InvalidJWT y se guardaba ese JSON como «imagen»).
      const urlFresca = async (ruta = rutaOriginal, previa = urlActual): Promise<string> => {
        try { return await this.options.resolverUrl(ruta); } catch { return previa; }
      };
      const copiar = async (btn: HTMLButtonElement, esTexto = false) => {
        if (!urlActual) return;
        const url = await urlFresca();
        try {
          await this.options.copiarAlPortapapeles(url);
          feedback(btn, 'Imagen copiada', esTexto);
        } catch {
          await this.options.descargar(url, 'imagen');
          this.options.notificar('error', 'No se pudo copiar la imagen', 'Tu navegador no dejó copiar la imagen; se descargó.');
          feedback(btn, 'Se descargó la imagen', esTexto);
        }
      };

      // DG7 — botón «Quitar» Y el «Quitar» del visor a pantalla completa (bQuitar,
      // más abajo) comparten esta misma función, que a su vez delega en el único
      // `solicitarQuitar` de la extensión.
      const quitar = () => {
        void solicitarQuitar(editor, this.options, rutaOriginal, () => {
          if (typeof getPos !== 'function') return;
          const pos = getPos();
          editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
        });
      };

      // ── CT2 — visor a pantalla completa (overlay propio: el NodeView vive
      // fuera del árbol de componentes Angular, así que no puede reusar
      // <app-lightbox> directamente). Esc y clic fuera cierran. ──
      const abrirPantallaCompleta = () => {
        if (!urlActual) return;
        // DB2 — visor con flechas: navega entre TODAS las imágenes ya cargadas de
        // la nota (las consecutivas se ven como galería en la miniatura).
        const todas = Array.from(editor.view.dom.querySelectorAll<HTMLImageElement>('.nota-img__img'))
          .filter((i) => !!i.src);
        let idx = Math.max(0, todas.indexOf(img));

        const overlay = document.createElement('div');
        overlay.className = 'nota-img-visor';
        // EA5 — posición/z-index inline: el visor no depende de que la hoja global (::ng-deep) esté aplicada.
        overlay.style.cssText = 'position:fixed;inset:0;z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;background:rgba(10,14,20,0.92);';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', 'Imagen a pantalla completa');
        overlay.tabIndex = -1;
        const imgFull = document.createElement('img');
        imgFull.className = 'nota-img-visor__img';
        const rutaDe = (i: HTMLImageElement) => i.dataset['ruta'] ?? rutaOriginal;
        let reintentoFull = -1;
        // EC8 — la imagen grande también puede traer una firma vencida: se vuelve a pedir una vez por imagen.
        imgFull.onerror = () => {
          if (reintentoFull === idx) return;
          reintentoFull = idx;
          void this.options.resolverUrl(rutaDe(todas[idx] ?? img)).then((u: string) => { imgFull.src = u; }).catch(() => undefined);
        };
        const contador = document.createElement('span');
        contador.className = 'nota-img-visor__contador';
        const pintar = () => {
          const actual = todas[idx] ?? img;
          imgFull.src = actual.src;
          imgFull.alt = actual.alt;
          reintentoFull = -1;
          contador.textContent = todas.length > 1 ? `${idx + 1} / ${todas.length}` : '';
        };
        const mover = (delta: number) => {
          if (todas.length < 2) return;
          idx = (idx + delta + todas.length) % todas.length;
          pintar();
        };
        pintar();

        const barra = document.createElement('div');
        barra.className = 'nota-img-visor__barra';
        const mk = (texto: string, clase = '') => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = `nota-img-visor__btn ${clase}`.trim();
          b.textContent = texto;
          return b;
        };
        const bCopiar = mk('Copiar');
        const bDescargar = mk('Descargar');
        const bQuitar = mk('Quitar', 'nota-img-visor__btn--danger');
        const bCerrar = mk('Cerrar');
        barra.append(contador, bCopiar, bDescargar, bQuitar, bCerrar);

        const mkFlecha = (lado: 'prev' | 'next') => {
          const f = document.createElement('button');
          f.type = 'button';
          f.className = `nota-img-visor__flecha nota-img-visor__flecha--${lado}`;
          f.setAttribute('aria-label', lado === 'prev' ? 'Imagen anterior' : 'Imagen siguiente');
          f.innerHTML = lado === 'prev'
            ? '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>'
            : '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>';
          f.addEventListener('click', (e) => { e.stopPropagation(); mover(lado === 'prev' ? -1 : 1); });
          return f;
        };
        overlay.append(imgFull, barra);
        if (todas.length > 1) overlay.append(mkFlecha('prev'), mkFlecha('next'));
        document.body.appendChild(overlay);
        overlay.focus();

        const cerrar = () => {
          overlay.remove();
          document.removeEventListener('keydown', onKey);
          img.focus({ preventScroll: true });
        };
        const onKey = (e: KeyboardEvent) => {
          if (e.key === 'Escape') cerrar();
          if (e.key === 'ArrowLeft') mover(-1);
          if (e.key === 'ArrowRight') mover(1);
        };
        document.addEventListener('keydown', onKey);
        overlay.addEventListener('click', (e) => { if (e.target === overlay) cerrar(); });
        bCerrar.addEventListener('click', cerrar);
        bCopiar.addEventListener('click', () => void copiar(bCopiar, true));
        bDescargar.addEventListener('click', () => {
          void urlFresca(rutaDe(todas[idx] ?? img), imgFull.src).then((u) => this.options.descargar(u, 'imagen'));
        });
        bQuitar.addEventListener('click', () => { cerrar(); quitar(); });
      };

      img.addEventListener('click', abrirPantallaCompleta);
      img.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrirPantallaCompleta(); }
      });
      btnFull.addEventListener('click', (e) => { e.preventDefault(); abrirPantallaCompleta(); });
      btnCopiar.addEventListener('click', (e) => { e.preventDefault(); void copiar(btnCopiar); });
      btnQuitar.addEventListener('click', (e) => { e.preventDefault(); quitar(); });

      // EA5 — ProseMirror NO debe interceptar clics/teclas dentro de la imagen y su barra
      // (si no, el mousedown selecciona el nodo y el clic no llega al manejador).
      return {
        dom: wrapper,
        stopEvent: (e: Event) => e.target instanceof Node && wrapper.contains(e.target),
        ignoreMutation: () => true,
      };
    };
  },
});
