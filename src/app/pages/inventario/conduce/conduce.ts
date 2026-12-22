import { Component, ChangeDetectionStrategy, computed, inject, signal, viewChild, OnInit } from '@angular/core';
import { identificacionVehiculo } from '../../../../shared/models/vehiculo.model';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Location } from '@angular/common';
import { SalidasService, ConduceRutaInfo, ConduceItemLibre, OdooSyncSalida } from '../../../../shared/services/salidas.service';
import { VehiculosService } from '../../../../shared/services/vehiculos.service';
import { Vehiculo } from '../../../../shared/models/vehiculo.model';
import { ToastService } from '../../../../shared/services/toast.service';
import { SupabaseService } from '../../../../app/core/services/supabase.service';
import {
  SalidaInventario,
  SalidaFirma,
  SALIDA_ESTADO_LABELS,
  MOTIVOS_SALIDA,
  conduceNumero,
} from '../../../../shared/models/salida.model';
import { UserService } from '../../../../app/core/services/user.service';
import { DatosPruebaService } from '../../../../shared/services/datos-prueba.service';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { formatFechaDisplay, formatFechaHoraDisplay, todayIso } from '../../../../shared/utils/fecha.util';
import { humanizeError } from '../../../../shared/utils/friendly-error.util';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { SignaturePad } from '../../../../shared/ui/signature-pad/signature-pad';
import { Lightbox } from '../../../../shared/ui/lightbox/lightbox';
import { Icon } from '../../../../shared/ui/icon/icon';
import { comprimirImagen } from '../../../../shared/utils/comprimir-imagen.util';
import { esUuid } from '../../../../shared/utils/uuid.util';
import { UserPicker, UserPickerSelection } from '../../../../shared/ui/user-picker/user-picker';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { ConduceQrService } from '../../../../shared/services/conduce-qr.service';
import { ConducePdfService } from '../../../../shared/services/conduce-pdf.service';
import { OdooApiService } from '../../../../shared/services/odoo-api.service';
import type { OdooConduceDetalle } from '../../../../shared/models/odoo.model';
import { cantidadesVista, clasificarFallo, conDatosDeOdoo, fuenteConduce } from '../../../../shared/utils/conduce-odoo.util';
import { motivoOdooLegible } from '../../../../shared/utils/motivo-odoo.util';
import { descargarBlob, nombreArchivoSeguro } from '../../../../shared/utils/descargar-archivo.util';

type MotivoFaltante = 'no_llego' | 'de_menos' | 'danado';

/** Recepción por excepción: la línea llega completa salvo que se marque `falla`. */
interface ItemCierre {
  detalle_id: string;
  nombre: string;
  cantidad: number;
  falla: boolean;
  /** Cuánto faltó (solo aplica si `falla`). Se guarda cantidad_recibida = cantidad − faltante. */
  faltante: number;
  motivo: MotivoFaltante | null;
  /** Foto de la línea dañada (opcional, recomendada): se sube al confirmar el cierre. */
  fotoFalta: File | null;
  fotoFaltaPreview: string | null;
}

/** AC7 — firma canónica del conduce ya resuelta con su URL firmada para pintarla. */
type FirmaConUrl = SalidaFirma & { url: string | null };

@Component({
  selector: 'app-conduce',
  imports: [Skeleton, SignaturePad, RouterLink, Lightbox, Icon, UserPicker, TranslatePipe],
  templateUrl: './conduce.html',
  styleUrl: './conduce.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:keydown.arrowleft)': 'onArrowLeft($event)',
    '(document:keydown.arrowright)': 'onArrowRight($event)',
  },
})
export class Conduce implements OnInit {
  readonly idVehiculo = identificacionVehiculo;
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private location = inject(Location);
  private salidasService = inject(SalidasService);
  private conduceQr = inject(ConduceQrService);
  private conducePdf = inject(ConducePdfService);
  private odooApi = inject(OdooApiService);
  /** DS-34/#74 — QR para recibir/firmar/cerrar (solo si el flag conduce_qr_activo está encendido). */
  qrDataUrl = signal<string | null>(null);
  private supabase = inject(SupabaseService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private userService = inject(UserService);
  private datosPrueba = inject(DatosPruebaService);
  private datosPruebaView = inject(DatosPruebaViewService);
  // AT10 — solo admin puede marcar/desmarcar un conduce como dato de prueba.
  esAdmin = computed(() => this.userService.roles().includes('admin'));
  marcandoPrueba = signal(false);
  // DS-12 — estado de sincronización con Odoo (traslado A/B) + «Reintentar» (Tecnología/admin).
  odooSync = signal<OdooSyncSalida | null>(null);

  // Odoo como fuente única: nombre del almacén y cantidades de los pickings A/B, EN VIVO. SGC solo es respaldo y se etiqueta como tal.
  odooVivo = signal<OdooConduceDetalle | null>(null);
  private odooVivoFallo = signal<'sin_acceso' | 'error' | null>(null);
  consultandoOdooVivo = signal(false);
  /** Prueba o anulado: no se consulta ni se rotula la fuente. */
  private sinOdoo = computed(() => !!this.salida()?.es_prueba || this.salida()?.estado === 'anulado');
  private odooVivoSeq = 0;
  fuenteDatos = computed(() => fuenteConduce(this.odooVivo(), this.odooVivoFallo(), this.sinOdoo()));
  almacenOrigen = computed(() => {
    const d = this.odooVivo();
    return d?.almacen.origen_nombre === 'odoo'
      ? { nombre: d.almacen.nombre, deOdoo: true }
      : { nombre: this.salida()?.bodega?.nombre ?? null, deOdoo: false };
  });
  cantidades(item: { articulo_id: string; cantidad: number; cantidad_recibida: number | null }) {
    return cantidadesVista(item, this.odooVivo());
  }
  /** Tooltip de una cantidad que Odoo contradice: el valor que tenía SGC. */
  tituloSgc(valor: number | null): string {
    return `${this.i18n.t('SGC')}: ${valor ?? '—'}`;
  }
  /** Consulta a Odoo; nunca bloquea la pantalla: ante una falla se muestran los datos de SGC con la etiqueta «Sin confirmar en Odoo». */
  async cargarOdooVivo(id: string) {
    if (this.sinOdoo()) return; // prueba (nunca va a Odoo) o anulado
    const seq = ++this.odooVivoSeq; // una respuesta tardía no pisa a una más nueva
    this.consultandoOdooVivo.set(true);
    this.odooVivoFallo.set(null);
    try {
      const d = await this.odooApi.detalleConduce(id);
      if (seq === this.odooVivoSeq) this.odooVivo.set(d);
    } catch (e) {
      if (seq === this.odooVivoSeq) {
        this.odooVivo.set(null);
        this.odooVivoFallo.set(clasificarFallo(e));
      }
    } finally {
      if (seq === this.odooVivoSeq) this.consultandoOdooVivo.set(false);
    }
  }
  reintentandoOdoo = signal(false);
  puedeReintentarOdoo = computed(() => this.esAdmin() || this.userService.esTecnologia());
  /** EB-13 — motivo legible + acción siguiente; un conduce sin publicar nunca queda mudo. */
  motivoOdoo(o: { odoo_sync_estado: string; odoo_sync_error?: string | null }) {
    if (o.odoo_sync_estado === 'sincronizado') return null;
    return motivoOdooLegible(o.odoo_sync_estado, o.odoo_sync_error, (k) => this.i18n.t(k));
  }
  odooSyncEtiqueta: Record<string, string> = { pendiente: 'Pendiente', sincronizado: 'Sincronizado', incierto: 'Por verificar', error: 'Con error' };

  formatFecha = formatFechaDisplay;
  // AT22 — los hitos del conduce (recepción/entrega/firmas) son timestamptz: se
  // muestran con fecha + hora exacta (12h a.m./p.m.), no solo la fecha.
  formatTimestamp = formatFechaHoraDisplay;
  readonly hoy = todayIso();
  readonly numeroConduce: string;
  readonly ESTADO_LABELS = SALIDA_ESTADO_LABELS;

  salida = signal<SalidaInventario | null>(null);
  // La columna Talla solo se muestra si algún renglón la tiene (EPP) — así el
  // conduce de materiales normales queda limpio.
  mostrarTalla = computed(() => (this.salida()?.detalle_salidas ?? []).some((d) => !!d.talla));
  loading = signal(true);
  error = signal('');
  // AE5 — ruta/parada en la que viaja este conduce (para mostrar "su ruta").
  rutaInfo = signal<ConduceRutaInfo | null>(null);
  // AF23 — fase del ciclo de vida del conduce (Transporte v2).
  fase = signal<string | null>(null);
  readonly FASE_META: Record<string, { label: string; badge: string }> = {
    emitido: { label: 'Emitido', badge: 'info' },
    en_transito: { label: 'En tránsito', badge: 'warning' },
    entregado: { label: 'Entregado', badge: 'success' },
    confirmado: { label: 'Confirmado', badge: 'success' },
    pendiente_firma: { label: 'Pendiente de firma', badge: 'warning' },
    pendiente_firma_despachante: { label: 'Pendiente de firma del despachante', badge: 'warning' },
  };
  faseMeta = computed(() => {
    const f = this.fase();
    return f ? (this.FASE_META[f] ?? { label: f, badge: 'neutral' }) : null;
  });
  // Delivery evidence (photo + receiver signature) captured by the mobile app.
  entregaFotoUrl = signal<string | null>(null);
  entregaFirmaUrl = signal<string | null>(null);
  // Evidence photo taken when the salida itself was captured in the field.
  salidaFotoUrl = signal<string | null>(null);
  // AY1 — foto capturada por el receptor al confirmar la recepción.
  recepcionFotoUrl = signal<string | null>(null);
  /** Fotos de líneas dañadas ya firmadas, por detalle_id (AT11: lo capturado se ve). */
  fotosFaltante = signal<Record<string, string>>({});
  // AC7 — firmas canónicas del conduce (emisor entrega / receptor recibe), con su URL firmada.
  firmaEmisor = signal<FirmaConUrl | null>(null);
  firmaReceptor = signal<FirmaConUrl | null>(null);
  // AS5 — foto de evidencia en grande (lightbox).
  fotoLightbox = signal<string | null>(null);
  // AU4 — items libres (material no catalogado) que viajan en este conduce.
  itemsLibres = signal<ConduceItemLibre[]>([]);

  // ── Cierre de conduce por el chofer (paridad app de campo) ──
  mostrarCierre = signal(false);
  itemsCierre = signal<ItemCierre[]>([]);
  /** false = "Recibí todo completo"; true = el receptor marcará líneas con faltante. */
  hayFaltantes = signal(false);
  lineasConFalla = computed(() => this.itemsCierre().filter((it) => it.falla));
  // Emisor = quien entrega (chofer/almacén). Se prellena con el usuario actual.
  emisorNombre = signal('');
  emisorCedula = signal('');
  emisorRolDesc = signal('');
  // Receptor = quien recibe en obra (puede no estar registrado → nombre libre).
  receptor = signal('');
  receptorCedula = signal('');
  notasCierre = signal('');
  fotoCierreFile = signal<File | null>(null);
  fotoCierrePreview = signal<string | null>(null);
  guardandoCierre = signal(false);
  cierreError = signal('');
  private firmaEmisorPad = viewChild<SignaturePad>('firmaEmisorPad');
  private firmaPad = viewChild<SignaturePad>('firmaPad');

  puedeCerrar = computed(() => this.salida()?.estado === 'despachado');

  // AS3 — despachante ("Entregado por"). AS2 — pendiente de firma remota.
  despachanteNombre = computed(() => this.salida()?.despachante_nombre?.trim() || null);
  firmaDespachantePendiente = computed(
    () => !!this.salida()?.despachante_usuario_id && !this.firmaEmisor(),
  );

  // ── AT8 — quién ya entregó/firmó, para que el CONFIRMADOR no re-firme por el emisor ──
  // El chofer ya entregó y firmó en su dispositivo (o el despachante firmó en remoto):
  // el emisor está resuelto y se muestra en solo-lectura; el confirmador solo llena lo suyo.
  emisorResuelto = computed(() => !!this.firmaEmisor());
  // Hay un despachante en registro pero SIN firma digital (AS1 libre / entrega sin firma):
  // se explica por qué falta la firma, no se le pide al confirmador que la haga.
  emisorSinFirma = computed(
    () => !this.firmaEmisor() && !!this.despachanteNombre() && !this.firmaDespachantePendiente(),
  );
  // Entrega en mostrador: nadie firmó como emisor y no hay despachante en registro →
  // quien entrega en persona firma aquí, en el mismo dispositivo (escenario legítimo (i)).
  emisorEnMostrador = computed(() => !this.firmaEmisor() && !this.despachanteNombre());
  // AV3 — atajo "Recordarle al despachante" (re-push manual de la firma pendiente).
  recordando = signal(false);

  // AQ10 — Eliminar (anular) conduce: solo mientras pendiente (despachado, sin
  // recibir) y solo el emisor o un admin (el servidor lo reimpone). El botón es
  // solo UX; anular_conduce valida server-side.
  puedeAnular = computed(() => {
    const s = this.salida();
    const p = this.userService.profile();
    if (!s || !p) return false;
    if (s.estado !== 'despachado' || s.recibido_por) return false;
    return this.userService.roles().includes('admin') || s.creado_por === p.id;
  });
  mostrarAnular = signal(false);
  motivoAnulacion = signal('');
  anulando = signal(false);
  anularError = signal('');

  // ── AY12 — paridad web: iniciar ruta + transferir conduce ─────────────────
  private vehiculosService = inject(VehiculosService);
  puedeGestionarTransporte = computed(
    () => this.userService.roles().includes('admin') || this.userService.hasModulo('flota') || this.userService.hasModulo('inventario'),
  );
  /** Iniciar ruta: cuando el conduce aún no tiene ruta y no está entregado. */
  puedeIniciarRuta = computed(() => {
    const s = this.salida();
    return !!s && this.puedeGestionarTransporte() && !s.ruta_id && s.estado !== 'entregado' && s.estado !== 'anulado';
  });
  /** BR3 — Transferir / asignar: mientras no esté entregado/anulado. Antes exigía
   *  `!!s.conductor_id` → un conduce SIN chofer (p. ej. emitido desde una requisición,
   *  captura 3) no mostraba el botón: por eso "en la web no deja transferir". Ahora un
   *  admin/inventario/flota puede ASIGNAR el conduce a un chofer aunque no tenga uno. */
  puedeTransferir = computed(() => {
    const s = this.salida();
    return !!s && this.puedeGestionarTransporte() && s.estado !== 'entregado' && s.estado !== 'anulado';
  });
  // CM4 — regla única del servidor: si puede=false, el botón sale APAGADO con el motivo
  // debajo (nunca un toast rojo después de llenar el diálogo).
  transferChk = signal<{ puede: boolean; motivo: string | null } | null>(null);
  transferBloqueado = computed(() => this.transferChk()?.puede === false);
  transferMotivo = computed(() => this.transferChk()?.motivo ?? null);
  private async cargarTransferChk(id: string) {
    try { this.transferChk.set(await this.salidasService.puedeTransferir(id)); } catch { /* best-effort */ }
  }
  vehiculosPicker = signal<Vehiculo[]>([]);
  conductoresPicker = signal<{ id: string; nombre: string }[]>([]);
  iniciarRutaOpen = signal(false);
  transferirOpen = signal(false);
  selVehiculo = signal<string | null>(null);
  selConductor = signal<string | null>(null);
  transferirNotas = signal('');
  transporteBusy = signal(false);

  // ── CK4 — "Entregar a": asignar/cambiar quién recibe después de crear el conduce ──
  /** Puede asignar/cambiar receptor: flota elevada o el creador, mientras no se haya
   *  confirmado la recepción ni anulado (mismo predicado que el servidor). */
  puedeAsignarReceptor = computed(() => {
    const s = this.salida();
    return !!s && !s.recibido_en && s.estado !== 'anulado'
      && (this.userService.esFlotaElevado() || s.creado_por === this.userService.profile()?.id);
  });
  /** Nombre del receptor actual (firma pendiente o receptor ya firmado), o null. */
  receptorActual = computed(() => {
    const s = this.salida();
    return s?.firma_pendiente_nombre || s?.entrega_receptor || null;
  });
  receptorOpen = signal(false);
  receptoresPicker = signal<{ id: string; nombre: string; detalle: string | null; vinculado: boolean }[]>([]);
  selReceptor = signal<string | null>(null);
  receptorOtroMode = signal(false); // elevados: buscar un usuario fuera de la obra (forzar)
  receptorOtroId = signal<string | null>(null);
  receptorBusy = signal(false);
  /** CK4 — flota elevada (para ofrecer "Buscar otro usuario" fuera de la obra). */
  esElevado = computed(() => this.userService.esFlotaElevado());

  // ── CT8 — "Cambiar" despachante (Raykler: corregir error humano de quién despachó) ──
  /** Mismo universo de permiso que "Entregar a": flota elevada o el creador del conduce. */
  puedeCambiarDespachante = computed(() => {
    const s = this.salida();
    return !!s && s.estado !== 'anulado' && (this.userService.esFlotaElevado() || s.creado_por === this.userService.profile()?.id);
  });
  despachanteOpen = signal(false);
  despachantesPicker = signal<{ tipo: 'usuario' | 'empleado'; id: string; nombre: string; detalle: string | null }[]>([]);
  selDespachante = signal<string | null>(null); // "usuario:<id>" | "empleado:<id>"
  despachanteMotivo = signal('');
  despachanteBusy = signal(false);

  // DM-23 — reporte de Soporte 1e56426e (Raykler): "anterior/siguiente" sobre la
  // MISMA lista filtrada desde la que se abrió el conduce (ids recibidos por
  // Router state desde Conduces/conduces.ts, que ya persiste filtros). Si se
  // entra directo (notificación, URL), no hay lista → los botones no se muestran.
  private readonly listaIds: string[] = (history.state?.['ids'] as string[] | undefined) ?? [];
  readonly listaTotal = this.listaIds.length;
  posicionActual = computed(() => this.listaIds.indexOf(this.route.snapshot.paramMap.get('id') ?? ''));
  hayListaNav = computed(() => this.listaIds.length > 1 && this.posicionActual() !== -1);
  idAnterior = computed(() => (this.posicionActual() > 0 ? this.listaIds[this.posicionActual() - 1] : null));
  idSiguiente = computed(() =>
    this.posicionActual() !== -1 && this.posicionActual() < this.listaIds.length - 1
      ? this.listaIds[this.posicionActual() + 1]
      : null,
  );
  buscandoPendiente = signal(false);

  constructor() {
    const id = this.route.snapshot.paramMap.get('id') ?? '';
    this.numeroConduce = conduceNumero(id);
  }

  /** DM-23 — navega a otro conduce preservando la lista (para que el siguiente
   *  "anterior/siguiente" siga funcionando). Se redirige por `/dashboard` con
   *  `skipLocationChange` porque este componente no reacciona a cambios de
   *  `:id` en la misma ruta (solo lee `route.snapshot` una vez, en el
   *  constructor) — forzar un ciclo de destrucción/creación es más simple y
   *  seguro que convertir 20+ señales a una suscripción de `paramMap`. */
  private async navegarAConduce(id: string) {
    await this.router.navigateByUrl('/dashboard', { skipLocationChange: true });
    await this.router.navigate(['/inventario/salidas', id, 'conduce'], { state: { ids: this.listaIds } });
  }

  irAnterior() {
    const id = this.idAnterior();
    if (id) void this.navegarAConduce(id);
  }

  irSiguiente() {
    const id = this.idSiguiente();
    if (id) void this.navegarAConduce(id);
  }

  onArrowLeft(ev: Event) {
    if (this.mostrarCierre() || this.isTypingTarget(ev)) return;
    this.irAnterior();
  }

  onArrowRight(ev: Event) {
    if (this.mostrarCierre() || this.isTypingTarget(ev)) return;
    this.irSiguiente();
  }

  private isTypingTarget(ev: Event): boolean {
    const tag = (ev.target as HTMLElement | null)?.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  /** DM-23 — "Siguiente pendiente para mí": el próximo conduce, entre los que
   *  esperan algo de esta persona (por firmar o por confirmar entrega), que no
   *  sea el actual. Prioriza por firmar (acción más urgente) y luego por fecha. */
  async irSiguientePendiente() {
    this.buscandoPendiente.set(true);
    try {
      const actual = this.route.snapshot.paramMap.get('id');
      const [porFirmar, pendEntrega] = await Promise.all([
        this.salidasService.getConducesPorFirmar().catch(() => []),
        this.salidasService.getPendientesEntrega().catch(() => []),
      ]);
      const candidato =
        porFirmar.find((r) => r.id !== actual) ?? pendEntrega.find((r) => r.id !== actual);
      if (!candidato) {
        this.toast.success(this.i18n.t('Sin pendientes'), 'No tienes otros conduces pendientes por firmar o confirmar.');
        return;
      }
      await this.navegarAConduce(candidato.id);
    } finally {
      this.buscandoPendiente.set(false);
    }
  }

  motivoLabel(motivo: string): string {
    return MOTIVOS_SALIDA.find((m) => m.value === motivo)?.label ?? motivo;
  }

  /** BO7/F5.6 — código citable de la requisición de procedencia (REQ-XXXXXX). */
  reqCodigo(folio: number | null | undefined): string {
    return folio != null ? 'REQ-' + String(folio).padStart(6, '0') : 'requisición';
  }

  async ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) {
      this.error.set('Salida no especificada.');
      this.loading.set(false);
      return;
    }
    try {
      const s = await this.salidasService.getById(id);
      this.salida.set(s);
      void this.cargarOdooVivo(id); // no bloqueante
      this.salidasService.getOdooSync(id).then((o) => this.odooSync.set(o)).catch(() => {});
      if (s.estado !== 'anulado') this.conduceQr.qrDataUrl(id).then((q) => this.qrDataUrl.set(q)).catch(() => {});
      void this.cargarTransferChk(id); // CM4 — estado real del botón transferir
      await this.loadEvidencia(s);
      // AU4 — items libres (no bloqueante).
      this.salidasService.getItemsLibres(id).then((il) => this.itemsLibres.set(il)).catch(() => {});
      // AE5 — traza de la ruta/parada (no bloqueante).
      try {
        this.rutaInfo.set(await this.salidasService.getRutaInfo(id));
      } catch {
        /* la traza de ruta es complementaria */
      }
      // AF23 — fase del ciclo de vida (no bloqueante).
      this.salidasService.getFase(id).then((f) => this.fase.set(f));
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? humanizeError(e).mensaje : 'Error al cargar la salida.');
    } finally {
      this.loading.set(false);
    }
  }

  /** Resolve the private storage paths to time-limited signed URLs. Delivery
   *  evidence lives in the `conduces` bucket; the salida capture photo in
   *  `inventario`. */
  private async loadEvidencia(s: SalidaInventario) {
    const sign = async (bucket: string, path: string | null): Promise<string | null> => {
      if (!path) return null;
      const { data } = await this.supabase.client.storage.from(bucket).createSignedUrl(path, 3600);
      return data?.signedUrl ?? null;
    };
    this.entregaFotoUrl.set(await sign('conduces', s.entrega_foto_path));
    this.entregaFirmaUrl.set(await sign('conduces', s.entrega_firma_path));
    this.salidaFotoUrl.set(await sign('inventario', s.foto_path));
    // AY1 — foto capturada por el receptor al confirmar (bucket inventario).
    this.recepcionFotoUrl.set(await sign('inventario', s.recepcion_foto_path ?? null));
    const fotosFalta: Record<string, string> = {};
    for (const d of s.detalle_salidas ?? []) {
      const url = await sign('conduces', d.faltante_foto_path ?? null);
      if (url) fotosFalta[d.id] = url;
    }
    this.fotosFaltante.set(fotosFalta);

    // AC7 — firmas canónicas (emisor/receptor) desde salida_firmas.
    this.firmaEmisor.set(null);
    this.firmaReceptor.set(null);
    try {
      const firmas = await this.salidasService.getFirmas(s.id);
      for (const f of firmas) {
        const withUrl: FirmaConUrl = { ...f, url: await sign('conduces', f.firma_path) };
        if (f.rol === 'emisor') this.firmaEmisor.set(withUrl);
        else this.firmaReceptor.set(withUrl);
      }
    } catch {
      // Conduces legacy sin salida_firmas: se cae al render de entrega_firma_path.
    }
  }

  // ── AQ10 — Eliminar (anular) conduce ──
  abrirAnular() {
    this.motivoAnulacion.set('');
    this.anularError.set('');
    this.mostrarAnular.set(true);
  }
  cerrarAnular() {
    if (this.anulando()) return;
    this.mostrarAnular.set(false);
  }
  async confirmarAnular() {
    const s = this.salida();
    if (!s) return;
    this.anulando.set(true);
    this.anularError.set('');
    try {
      await this.salidasService.anularConduce(s.id, this.motivoAnulacion().trim() || null);
      this.toast.success(this.i18n.t('Conduce {n} eliminado.', { n: this.numeroConduce }), 'Se repuso su stock y se canceló la ruta vinculada.');
      this.mostrarAnular.set(false);
      this.router.navigate(['/inventario/conduces']);
    } catch (e: unknown) {
      this.anularError.set(e instanceof Error ? humanizeError(e).mensaje : 'No se pudo eliminar el conduce.');
    } finally {
      this.anulando.set(false);
    }
  }

  async reintentarOdoo() {
    const s = this.salida();
    if (!s || this.reintentandoOdoo()) return;
    this.reintentandoOdoo.set(true);
    try {
      await this.salidasService.reintentarOdooSync(s.id);
      this.toast.success(this.i18n.t('Reintento programado'));
      this.odooSync.set(await this.salidasService.getOdooSync(s.id));
      void this.cargarOdooVivo(s.id);
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo reintentar'), humanizeError(e).mensaje);
    } finally {
      this.reintentandoOdoo.set(false);
    }
  }

  // ── AY12 — Iniciar ruta / Transferir conduce (paridad web) ────────────────
  private async recargarSalida() {
    const s = this.salida();
    if (!s) return;
    const fresca = await this.salidasService.getById(s.id);
    this.salida.set(fresca);
    void this.cargarOdooVivo(s.id);
    await this.loadEvidencia(fresca);
    this.salidasService.getOdooSync(s.id).then((o) => this.odooSync.set(o)).catch(() => {});
    this.salidasService.getFase(s.id).then((f) => this.fase.set(f)).catch(() => {});
    this.salidasService.getRutaInfo(s.id).then((r) => this.rutaInfo.set(r)).catch(() => {});
  }

  async abrirIniciarRuta() {
    this.selVehiculo.set(null);
    this.iniciarRutaOpen.set(true);
    if (this.vehiculosPicker().length === 0) {
      try {
        const vs = await this.vehiculosService.getAll();
        this.vehiculosPicker.set(
          this.datosPruebaView.visibles(vs).filter((v) => v.activo && v.estado !== 'baja' && v.estado !== 'alquilada'),
        );
      } catch { /* opcional */ }
    }
  }

  async confirmarIniciarRuta() {
    const s = this.salida();
    if (!s || this.transporteBusy()) return;
    this.transporteBusy.set(true);
    try {
      await this.salidasService.iniciarRuta(s.id, this.selVehiculo());
      this.toast.success(this.i18n.t('Ruta iniciada'), 'El conduce quedó en ruta.');
      this.iniciarRutaOpen.set(false);
      await this.recargarSalida();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo iniciar la ruta'), e instanceof Error ? e.message : undefined);
    } finally {
      this.transporteBusy.set(false);
    }
  }

  async abrirTransferir() {
    this.selConductor.set(null);
    this.transferirNotas.set('');
    this.transferirOpen.set(true);
    if (this.conductoresPicker().length === 0) {
      try {
        this.conductoresPicker.set(await this.salidasService.getConductoresPicker());
      } catch { /* opcional */ }
    }
  }

  async confirmarTransferir() {
    const s = this.salida();
    const cond = this.selConductor();
    if (!s || this.transporteBusy()) return;
    // CK6 — nunca mandar "undefined"/vacío a un parámetro uuid: pedir que elija de la lista.
    if (!esUuid(cond)) { this.toast.error(this.i18n.t('Elige un chofer de la lista'), 'Selecciona a quién transferir el conduce.'); return; }
    this.transporteBusy.set(true);
    try {
      await this.salidasService.ofrecerTransferencia(s.id, cond, this.transferirNotas().trim() || null);
      this.toast.success(this.i18n.t('Transferencia ofrecida'), 'El chofer receptor debe aceptarla en su dispositivo.');
      this.transferirOpen.set(false);
      await this.recargarSalida();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo transferir'), e instanceof Error ? e.message : undefined);
    } finally {
      this.transporteBusy.set(false);
    }
  }

  // ── CK4 — asignar/cambiar receptor ──
  async abrirAsignarReceptor() {
    const s = this.salida();
    if (!s) return;
    this.selReceptor.set(s.firma_pendiente_usuario_id ?? null);
    this.receptorOtroMode.set(false);
    this.receptorOtroId.set(null);
    this.receptorOpen.set(true);
    if (this.receptoresPicker().length === 0) {
      try {
        this.receptoresPicker.set(
          await this.salidasService.getReceptoresDisponibles(s.proyecto_id ?? null, s.bodega_id ?? null),
        );
      } catch { /* opcional */ }
    }
  }

  onReceptorOtro(sel: UserPickerSelection) {
    this.receptorOtroId.set(sel.usuario_id);
  }

  async confirmarAsignarReceptor() {
    const s = this.salida();
    if (!s || this.receptorBusy()) return;
    const otro = this.receptorOtroMode();
    const id = otro ? this.receptorOtroId() : this.selReceptor();
    if (!esUuid(id)) { this.toast.error(this.i18n.t('Elige a quién recibe'), 'Selecciona un usuario de la lista.'); return; }
    this.receptorBusy.set(true);
    try {
      // "otro" = usuario fuera de la obra → forzar (el servidor solo lo permite a elevados).
      await this.salidasService.asignarReceptor(s.id, id!, otro);
      this.toast.success(this.i18n.t('Receptor asignado'), 'Se avisó a quien debe confirmar la entrega.');
      this.receptorOpen.set(false);
      await this.recargarSalida();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo asignar'), e instanceof Error ? e.message : undefined);
    } finally {
      this.receptorBusy.set(false);
    }
  }

  // ── CT8 — "Cambiar" despachante ──
  async abrirCambiarDespachante() {
    const s = this.salida();
    if (!s) return;
    this.selDespachante.set(
      s.despachante_usuario_id ? `usuario:${s.despachante_usuario_id}`
        : s.despachante_empleado_id ? `empleado:${s.despachante_empleado_id}` : null,
    );
    this.despachanteMotivo.set('');
    this.despachanteOpen.set(true);
    if (this.despachantesPicker().length === 0) {
      try {
        this.despachantesPicker.set(await this.salidasService.getDespachantes(s.bodega_id ?? null, s.proyecto_id ?? null));
      } catch { /* opcional */ }
    }
  }

  async confirmarCambiarDespachante() {
    const s = this.salida();
    if (!s || this.despachanteBusy()) return;
    const sel = this.selDespachante();
    if (!sel) { this.toast.error(this.i18n.t('Elige quién despachó'), 'Selecciona a la persona de la lista.'); return; }
    const [tipo, id] = sel.split(':');
    if (this.firmaEmisor() && !this.despachanteMotivo().trim()) {
      this.toast.error(this.i18n.t('Falta el motivo'), 'El despachante anterior ya firmó: da un motivo para cambiarlo.');
      return;
    }
    this.despachanteBusy.set(true);
    try {
      await this.salidasService.cambiarDespachante(
        s.id,
        { usuarioId: tipo === 'usuario' ? id : null, empleadoId: tipo === 'empleado' ? id : null },
        this.despachanteMotivo().trim() || null,
      );
      this.toast.success(this.i18n.t('Despachante cambiado'), 'Se avisó a la persona nueva (y a la anterior, si aplica).');
      this.despachanteOpen.set(false);
      await this.recargarSalida();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo cambiar el despachante'), e instanceof Error ? e.message : undefined);
    } finally {
      this.despachanteBusy.set(false);
    }
  }

  // ── Cierre de conduce ──
  abrirCierre() {
    const s = this.salida();
    if (!s) return;
    // Emisor = usuario actual (chofer/almacén) por defecto; editable.
    this.emisorNombre.set(this.userService.profile()?.nombre ?? '');
    this.emisorCedula.set('');
    this.emisorRolDesc.set('');
    // CK4 — si hay receptor designado ("Entregar a"), precarga su nombre (editable si
    // firma otra persona en su nombre). Si no, cae al responsable de la obra como antes.
    this.receptor.set(s.firma_pendiente_nombre || s.responsable || '');
    this.receptorCedula.set('');
    this.notasCierre.set('');
    this.quitarFotoCierre();
    this.cierreError.set('');
    this.itemsCierre.set(
      (s.detalle_salidas ?? []).map((d) => ({
        detalle_id: d.id,
        nombre: d.articulo?.nombre ?? '—',
        cantidad: d.cantidad,
        falla: false,
        faltante: 0,
        motivo: null,
        fotoFalta: null,
        fotoFaltaPreview: null,
      })),
    );
    this.hayFaltantes.set(false);
    this.mostrarCierre.set(true);
  }

  cancelarCierre() {
    this.mostrarCierre.set(false);
  }

  /** AV3 — recuerda al despachante que firme (re-push manual). */
  async recordarDespachante() {
    const s = this.salida();
    if (!s || this.recordando()) return;
    this.recordando.set(true);
    try {
      const nombre = await this.salidasService.recordarDespachante(s.id);
      if (nombre === null) {
        // Ya firmó entre medio → recarga salida + firmas para desbloquear la entrega.
        this.toast.success(this.i18n.t('El despachante ya firmó'), 'Ya puedes registrar la entrega.');
        const fresca = await this.salidasService.getById(s.id);
        this.salida.set(fresca);
        await this.loadEvidencia(fresca);
      } else {
        this.toast.info(this.i18n.t('Se le recordó a {n}', { n: nombre }), 'Te avisaremos cuando firme el conduce.');
      }
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo enviar el recordatorio'), e instanceof Error ? e.message : undefined);
    } finally {
      this.recordando.set(false);
    }
  }

  private patchItem(i: number, cambio: Partial<ItemCierre>) {
    this.itemsCierre.update((list) => list.map((it, idx) => (idx === i ? { ...it, ...cambio } : it)));
  }

  toggleFalla(i: number) {
    const it = this.itemsCierre()[i];
    if (!it) return;
    if (it.falla) this.quitarFotoFalta(i);
    this.patchItem(i, it.falla ? { falla: false, faltante: 0, motivo: null } : { falla: true, faltante: 1 });
  }

  setFaltante(i: number, valor: string) {
    const it = this.itemsCierre()[i];
    if (!it) return;
    const n = Number(valor);
    const acotado = isNaN(n) ? 0 : Math.min(Math.max(n, 0), it.cantidad);
    this.patchItem(i, { faltante: acotado });
  }

  setMotivo(i: number, motivo: MotivoFaltante) {
    if (motivo !== 'danado') this.quitarFotoFalta(i); // la foto solo aplica a «Dañado»
    this.patchItem(i, { motivo });
  }

  /** Foto de evidencia de una línea dañada (comprimida igual que la foto del cierre). */
  async onFotoFalta(i: number, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    const it = this.itemsCierre()[i];
    if (!file || !it) return;
    const comprimida = await comprimirImagen(file);
    if (it.fotoFaltaPreview) URL.revokeObjectURL(it.fotoFaltaPreview);
    this.patchItem(i, { fotoFalta: comprimida, fotoFaltaPreview: URL.createObjectURL(comprimida) });
  }

  quitarFotoFalta(i: number) {
    const it = this.itemsCierre()[i];
    if (!it) return;
    if (it.fotoFaltaPreview) URL.revokeObjectURL(it.fotoFaltaPreview);
    this.patchItem(i, { fotoFalta: null, fotoFaltaPreview: null });
  }

  async onFotoCierre(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const comprimida = await comprimirImagen(file);
    const prev = this.fotoCierrePreview();
    if (prev) URL.revokeObjectURL(prev);
    this.fotoCierreFile.set(comprimida);
    this.fotoCierrePreview.set(URL.createObjectURL(comprimida));
  }

  quitarFotoCierre() {
    const prev = this.fotoCierrePreview();
    if (prev) URL.revokeObjectURL(prev);
    this.fotoCierreFile.set(null);
    this.fotoCierrePreview.set(null);
  }

  async confirmarCierre() {
    const s = this.salida();
    if (!s || this.guardandoCierre()) return;
    // AV3 — belt-and-suspenders: no cerrar si falta la firma del despachante
    // (el server igual lo rechaza con DR456; esto evita el intento en vano).
    if (this.firmaDespachantePendiente()) {
      this.cierreError.set('Falta la firma del despachante. No puedes registrar la entrega hasta que firme el conduce desde su sesión.');
      return;
    }
    const emisor = this.emisorNombre().trim();
    const receptor = this.receptor().trim();
    const emisorPad = this.firmaEmisorPad();
    const receptorPad = this.firmaPad();
    // AT8 — el confirmador SOLO firma como emisor en la entrega en mostrador (nadie
    // firmó antes). Si el chofer/despachante ya firmó, ese bloque va en solo-lectura
    // y no se le pide nada más que su parte (receptor).
    const necesitaFirmaEmisor = this.emisorEnMostrador();
    if (necesitaFirmaEmisor) {
      if (!emisor) {
        this.cierreError.set('Indica quién entrega el material.');
        return;
      }
      if (!emisorPad || emisorPad.isEmpty()) {
        this.cierreError.set('Falta la firma de quien entrega.');
        return;
      }
    }
    if (!receptor) {
      this.cierreError.set('Indica quién recibe el material.');
      return;
    }
    if (this.hayFaltantes()) {
      const fallas = this.lineasConFalla();
      if (!fallas.length) {
        this.cierreError.set('Marca al menos una línea con faltante o elige "Recibí todo completo".');
        return;
      }
      if (fallas.some((it) => it.faltante <= 0 || !it.motivo)) {
        this.cierreError.set('En cada línea con faltante indica cuánto faltó y el motivo.');
        return;
      }
    }
    if (!receptorPad || receptorPad.isEmpty()) {
      this.cierreError.set('Falta la firma de quien recibe.');
      return;
    }
    this.guardandoCierre.set(true);
    this.cierreError.set('');
    try {
      // AC7/AT8 — firma del EMISOR SOLO en entrega en mostrador (si ya firmó antes,
      // no se re-firma: se conserva la firma original del chofer/despachante).
      if (necesitaFirmaEmisor && emisorPad) {
        const emisorBlob = await emisorPad.toBlob();
        if (emisorBlob) {
          const emisorPath = await this.salidasService.subirEvidenciaConduce(s.id, 'firma-emisor', emisorBlob, 'png');
          await this.salidasService.firmarConduce(s.id, 'emisor', emisor, emisorPath, {
            cedula: this.emisorCedula().trim() || null,
            rolDesc: this.emisorRolDesc().trim() || null,
            usuarioId: this.userService.profile()?.id ?? null,
          });
        }
      }

      // AC7 — firma del RECEPTOR (quien recibe). Se reutiliza también como firma
      // legacy `entrega_firma_path` para compatibilidad con la vista existente.
      let firmaPath: string | null = null;
      const receptorBlob = await receptorPad.toBlob();
      if (receptorBlob) {
        firmaPath = await this.salidasService.subirEvidenciaConduce(s.id, 'firma-receptor', receptorBlob, 'png');
        await this.salidasService.firmarConduce(s.id, 'receptor', receptor, firmaPath, {
          cedula: this.receptorCedula().trim() || null,
        });
      }

      let fotoPath: string | null = null;
      const foto = this.fotoCierreFile();
      if (foto) fotoPath = await this.salidasService.subirEvidenciaConduce(s.id, 'foto', foto, 'jpg');

      // Recepción por excepción: "todo completo" no manda líneas; con faltantes se
      // mandan TODAS las líneas (las que fallaron con su motivo, el resto completas).
      const completo = !this.hayFaltantes();
      const items: { detalle_id: string; cantidad_recibida: number; faltante_motivo: string | null; faltante_foto_path: string | null }[] = [];
      if (!completo) {
        for (const it of this.itemsCierre()) {
          let fotoFaltaPath: string | null = null;
          if (it.falla && it.motivo === 'danado' && it.fotoFalta) {
            fotoFaltaPath = await this.salidasService.subirEvidenciaConduce(s.id, 'foto-faltante', it.fotoFalta, 'jpg');
          }
          items.push({
            detalle_id: it.detalle_id,
            cantidad_recibida: it.falla ? it.cantidad - it.faltante : it.cantidad,
            faltante_motivo: it.falla ? it.motivo : null,
            faltante_foto_path: fotoFaltaPath,
          });
        }
      }
      await this.salidasService.entregarConduce(
        s.id,
        items,
        receptor,
        firmaPath,
        fotoPath,
        this.notasCierre().trim() || null,
        completo,
      );

      // Recargar la salida + evidencia para reflejar el cierre.
      const fresca = await this.salidasService.getById(s.id);
      this.salida.set(fresca);
      await this.loadEvidencia(fresca);
      void this.guardarPdfFirmado(fresca); // DS-28 — no bloquea el cierre
      this.mostrarCierre.set(false);
      this.toast.success(this.i18n.t('Conduce entregado'), 'Se registró la entrega con su evidencia.');
    } catch (e: unknown) {
      this.cierreError.set(e instanceof Error ? humanizeError(e).mensaje : 'No se pudo registrar la entrega.');
    } finally {
      this.guardandoCierre.set(false);
    }
  }

  readonly descargandoPdf = signal(false);

  /** EB-9 — «Descargar PDF»: genera el PDF en memoria y lo guarda como archivo (no abre pestaña vacía). */
  async descargarPdf() {
    const s = this.salida();
    if (!s || this.descargandoPdf()) return;
    this.descargandoPdf.set(true);
    try {
      const firmas = [this.firmaEmisor(), this.firmaReceptor()].filter((f): f is FirmaConUrl => !!f);
      const blob = await this.conducePdf.generarBlob(conDatosDeOdoo(s, this.odooVivo()), firmas);
      descargarBlob(blob, nombreArchivoSeguro(`conduce-${conduceNumero(s.id)}`, 'pdf'));
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo generar el PDF'), e instanceof Error ? e.message : undefined);
    } finally {
      this.descargandoPdf.set(false);
    }
  }

  imprimir() {
    window.print();
    // DS-28 — conduces ya cerrados sin PDF guardado: se genera al imprimir.
    const s = this.salida();
    if (s && !s.pdf_firmado_path) void this.guardarPdfFirmado(s);
  }

  /** DS-28 — genera el PDF firmado y lo guarda en el servidor (solo conduces cerrados; best-effort). */
  private async guardarPdfFirmado(s: SalidaInventario) {
    if (s.estado !== 'entregado' && s.estado !== 'entregado_incompleto') return;
    const firmas = [this.firmaEmisor(), this.firmaReceptor()].filter((f): f is FirmaConUrl => !!f);
    // El PDF firmado se guarda y no se regenera: se consulta Odoo justo antes (lo cargado al abrir puede estar viejo).
    await this.cargarOdooVivo(s.id);
    const path = await this.conducePdf.guardarFirmado(conDatosDeOdoo(s, this.odooVivo()), firmas);
    if (path) this.salida.update((x) => (x ? { ...x, pdf_firmado_path: path } : x));
  }

  /** AT10 — marca/desmarca este conduce como dato de prueba (solo admin). Usa el
   *  marcado de MOVIMIENTO para que el stock se revierta al marcar test y se
   *  re-aplique al volver a real; deja de notificar, puntuar y salir en KPIs. */
  async marcarPrueba(valor: boolean) {
    const s = this.salida();
    if (!s || this.marcandoPrueba()) return;
    if (valor && !confirm(this.i18n.t('¿Marcar este conduce como dato de prueba? Se revertirá su movimiento de stock y dejará de aparecer en listados, KPIs y notificaciones (salvo con el toggle de datos de prueba).'))) return;
    this.marcandoPrueba.set(true);
    try {
      await this.datosPrueba.marcarMovimiento('salidas_inventario', s.id, valor);
      this.salida.set({ ...s, es_prueba: valor });
      this.toast.success(valor ? 'Conduce marcado como prueba' : 'Conduce vuelto a real', valor ? 'Se revirtió su movimiento de stock.' : 'Se re-aplicó su movimiento de stock.');
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo cambiar el estado de prueba'), e instanceof Error ? e.message : undefined);
    } finally {
      this.marcandoPrueba.set(false);
    }
  }

  /** Go back to wherever the user came from (Salidas, the Conduces list, or the
   *  engineer's Entregas page). Falls back to the dashboard on a direct hit. */
  volver() {
    if (window.history.length > 1) {
      this.location.back();
    } else {
      this.router.navigate(['/dashboard']);
    }
  }
}
