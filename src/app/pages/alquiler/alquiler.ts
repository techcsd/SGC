import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import {
  AlquilerService, AlquilerContrato, AlquilerReporte, AlquilerCliente, AlquilerEstadoCuenta, NuevoContrato, AlquilerUso, AlquilerLectura } from '../../../shared/services/alquiler.service';
import { ToastService } from '../../../shared/services/toast.service';
import { FormDrawer } from '../../../shared/components/form-drawer/form-drawer';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { humanizeError } from '../../../shared/utils/friendly-error.util';
import { Icon } from '../../../shared/ui/icon/icon';
import { UserService } from '../../core/services/user.service';
import { MOMENTOS_LECTURA, momentoDeLectura, momentoSugerido, MomentoLectura } from '../../../shared/utils/alquiler-momentos.util';
import { estadoCuentaHtml } from '../../../shared/utils/alquiler-estado-cuenta.util';

const hoy = () => new Date().toLocaleDateString('en-CA');
const primeroDeMes = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toLocaleDateString('en-CA'); };

interface Maquina { id: string; placa: string | null; tipo: string; marca: string | null; modelo: string | null }

/** EM10 — Alquiler de maquinaria: contratos, reportes diarios, aprobación y estado de cuenta. */
@Component({
  selector: 'app-alquiler',
  imports: [FormsModule, FormDrawer, TranslatePipe, Icon, DecimalPipe, DatePipe],
  templateUrl: './alquiler.html',
  styleUrl: './alquiler.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Alquiler implements OnInit {
  private service = inject(AlquilerService);
  private toast = inject(ToastService);
  private route = inject(ActivatedRoute);
  private users = inject(UserService);
  protected i18n = inject(I18nService);

  cargando = signal(true);
  // Quien solo opera o supervisa no ve las acciones de gestión (el servidor las rechaza igual).
  gestor = signal(false);
  contratos = signal<AlquilerContrato[]>([]);
  filtro = signal<'activo' | 'cerrado'>('activo');
  seleccionadoId = signal<string | null>(null);
  reportes = signal<AlquilerReporte[]>([]);
  uso = signal<AlquilerUso | null>(null);
  lecturas = signal<AlquilerLectura[]>([]);
  cuenta = signal<AlquilerEstadoCuenta | null>(null);
  ocupado = signal(false);

  visibles = computed(() => this.contratos().filter((c) => c.estado === this.filtro()));
  seleccionado = computed(() => this.contratos().find((c) => c.id === this.seleccionadoId()) ?? null);
  porRevisar = computed(() => this.reportes().filter((r) => r.estado === 'por_revisar').length);
  horasMes = computed(() => {
    const desde = primeroDeMes();
    return this.reportes().filter((r) => r.estado === 'aprobado' && r.fecha >= desde).reduce((a, r) => a + Number(r.horas_horometro), 0);
  });

  // Nuevo contrato
  drawerNuevo = signal(false);
  maquinas = signal<Maquina[]>([]);
  clientes = signal<AlquilerCliente[]>([]);
  clienteNuevo = signal('');
  nuevo: NuevoContrato = this.vacio();

  // Revisión / cierre
  devolviendo = signal<string | null>(null);
  notaDevolucion = '';
  cerrando = signal(false);
  horometroDevolucion: number | null = null;
  fechaDevolucion = hoy();

  // Estado de cuenta
  // Personas del contrato (operadores / supervisor del cliente)
  personas = signal<{ usuario_id: string; papel: string; externo: boolean; activo: boolean; usuario: { nombre: string; email: string } | null }[]>([]);
  agregandoPersona = signal(false);
  persona = { nombre: '', telefono: '', correo: '', password: '', papel: 'operador' as 'operador' | 'supervisor' };
  accesoCreado = signal<{ usuario: string; password: string } | null>(null);

  // Operador de nuestro personal
  personal = signal<{ id: string; nombre: string }[]>([]);
  agregandoPropio = signal(false);
  propioId = '';
  personalLibre = computed(() => {
    const ya = new Set(this.personas().filter((p) => p.papel === 'operador' && p.activo).map((p) => p.usuario_id));
    return this.personal().filter((u) => !ya.has(u.id));
  });

  async abrirAgregarPropio() {
    try {
      this.personal.set(await this.service.personal());
      this.propioId = '';
      this.agregandoPersona.set(false);
      this.agregandoPropio.set(true);
    } catch (e) {
      this.falla('No se pudo cargar', e);
    }
  }

  async asignarPropio() {
    const id = this.seleccionadoId();
    if (!id || !this.propioId) { this.toast.error(this.i18n.t('Elige a la persona'), ''); return; }
    this.ocupado.set(true);
    try {
      await this.service.asignarOperador(id, this.propioId);
      this.toast.success(this.i18n.t('Operador agregado'), this.i18n.t('Ya ve la máquina en Alquiler.'));
      this.agregandoPropio.set(false);
      this.personas.set(await this.service.personas(id));
    } catch (e) {
      this.falla('No se pudo guardar', e);
    } finally {
      this.ocupado.set(false);
    }
  }

  cuentaDesde = primeroDeMes();
  cuentaHasta = hoy();

  private vacio(): NuevoContrato {
    return {
      vehiculo_id: '', cliente_id: '', obra_cliente: '', desde: hoy(), hasta: null, opera: 'ambos', tarifa_hora: 0,
      minimo_horas: null, minimo_periodo: null, combustible_a_cargo: 'cliente', horometro_entrega: 0, notas: null,
    };
  }

  async ngOnInit() {
    try {
      this.gestor.set(await this.service.esGestor());
    } catch (e) {
      this.falla('No se pudo cargar', e);
    }
    await this.cargar();
    const veh = this.route.snapshot.queryParamMap.get('vehiculo');
    const id = this.route.snapshot.queryParamMap.get('id');
    if (id && this.contratos().some((c) => c.id === id)) await this.abrir(id);
    if (veh && this.gestor()) await this.abrirNuevo(veh);
    // Con contratos activos se abre el primero: registrar queda a un clic, como en la app.
    else if (!this.seleccionadoId()) {
      const primero = this.visibles()[0];
      if (primero) await this.abrir(primero.id);
    }
  }

  private async cargar() {
    this.cargando.set(true);
    try {
      this.contratos.set(await this.service.contratos());
    } catch (e) {
      this.falla('No se pudo cargar', e);
    } finally {
      this.cargando.set(false);
    }
  }

  private falla(titulo: string, e: unknown) {
    this.toast.error(this.i18n.t(titulo), e instanceof Error ? humanizeError(e).mensaje : '');
  }

  async abrir(id: string) {
    this.seleccionadoId.set(id);
    this.cuenta.set(null);
    this.uso.set(null);
    this.lecturas.set([]);
    this.devolviendo.set(null);
    this.cerrando.set(false);
    this.agregandoPersona.set(false);
    this.agregandoPropio.set(false);
    try {
      this.reportes.set(await this.service.reportes(id));
      this.personas.set(await this.service.personas(id));
      this.uso.set(await this.service.uso(id));
      this.lecturas.set(await this.service.lecturas(id));
    } catch (e) {
      this.falla('No se pudieron cargar los reportes', e);
    }
  }

  async crearPersona() {
    const id = this.seleccionadoId();
    const p = this.persona;
    if (!id) return;
    if (p.nombre.trim().length < 2 || p.telefono.replace(/\D/g, '').length < 7 || p.password.length < 8) {
      this.toast.error(this.i18n.t('Completa nombre, teléfono y una contraseña de al menos 8 caracteres'), '');
      return;
    }
    this.ocupado.set(true);
    try {
      const usuario = await this.service.crearExterno({ contratoId: id, nombre: p.nombre.trim(), telefono: p.telefono, correo: p.correo.trim(), password: p.password, papel: p.papel });
      this.accesoCreado.set({ usuario, password: p.password });
      this.persona = { nombre: '', telefono: '', correo: '', password: '', papel: 'operador' };
      this.agregandoPersona.set(false);
      this.personas.set(await this.service.personas(id));
    } catch (e) {
      this.falla('No se pudo crear la persona', e);
    } finally {
      this.ocupado.set(false);
    }
  }

  async abrirNuevo(vehiculoId?: string) {
    try {
      const [m, c] = await Promise.all([this.service.maquinasDisponibles(), this.service.clientes()]);
      this.maquinas.set(m);
      this.clientes.set(c);
    } catch (e) {
      this.falla('No se pudo cargar', e);
      return;
    }
    this.nuevo = { ...this.vacio(), vehiculo_id: vehiculoId ?? '' };
    this.drawerNuevo.set(true);
  }

  etiquetaMaquina(m: Maquina): string {
    return [m.placa, m.marca, m.modelo].filter(Boolean).join(' · ') || m.tipo;
  }

  etiquetaContrato(c: AlquilerContrato): string {
    return [c.vehiculo?.placa, c.vehiculo?.marca, c.vehiculo?.modelo].filter(Boolean).join(' · ') || (c.vehiculo?.tipo ?? '');
  }

  async agregarCliente() {
    const nombre = this.clienteNuevo().trim();
    if (nombre.length < 2) return;
    try {
      const id = await this.service.guardarCliente(nombre, null, null);
      this.clientes.set(await this.service.clientes());
      this.nuevo.cliente_id = id;
      this.clienteNuevo.set('');
    } catch (e) {
      this.falla('No se pudo guardar el cliente', e);
    }
  }

  async crear() {
    const n = this.nuevo;
    if (!n.vehiculo_id || !n.cliente_id) { this.toast.error(this.i18n.t('Falta la máquina o el cliente'), ''); return; }
    if (n.minimo_horas && !n.minimo_periodo) { this.toast.error(this.i18n.t('Indica si el mínimo es por día o por mes'), ''); return; }
    this.ocupado.set(true);
    try {
      const id = await this.service.crearContrato({
        ...n, minimo_horas: n.minimo_horas || null, minimo_periodo: n.minimo_horas ? n.minimo_periodo : null, hasta: n.hasta || null,
      });
      this.drawerNuevo.set(false);
      this.toast.success(this.i18n.t('Contrato creado'), this.i18n.t('La máquina quedó como alquilada.'));
      await this.cargar();
      await this.abrir(id);
    } catch (e) {
      this.falla('No se pudo crear el contrato', e);
    } finally {
      this.ocupado.set(false);
    }
  }

  async aprobar(r: AlquilerReporte) {
    await this.revisar(r, 'aprobado', null);
  }

  async devolver(r: AlquilerReporte) {
    if (this.notaDevolucion.trim().length < 3) { this.toast.error(this.i18n.t('Escribe por qué lo devuelves'), ''); return; }
    await this.revisar(r, 'devuelto', this.notaDevolucion.trim());
    this.devolviendo.set(null);
    this.notaDevolucion = '';
  }

  private async revisar(r: AlquilerReporte, estado: 'aprobado' | 'devuelto', nota: string | null) {
    this.ocupado.set(true);
    try {
      await this.service.revisar(r.id, estado, nota);
      const id = this.seleccionadoId();
      if (id) this.reportes.set(await this.service.reportes(id));
    } catch (e) {
      this.falla('No se pudo guardar', e);
    } finally {
      this.ocupado.set(false);
    }
  }

  async verFoto(path: string | null) {
    if (!path) return;
    const url = await this.service.fotoTalonario(path);
    if (url) window.open(url, '_blank', 'noopener');
    else this.toast.error(this.i18n.t('No se pudo abrir la foto'), '');
  }

  async calcularCuenta() {
    const id = this.seleccionadoId();
    if (!id) return;
    try {
      this.cuenta.set(await this.service.estadoCuenta(id, this.cuentaDesde, this.cuentaHasta));
    } catch (e) {
      this.falla('No se pudo calcular', e);
    }
  }

  imprimirCuenta() {
    const k = this.cuenta();
    const c = this.seleccionado();
    if (!k || !c) return;
    const win = window.open('', '_blank');
    if (!win) { this.toast.error(this.i18n.t('Permite las ventanas emergentes para imprimir'), ''); return; }
    const v = c.vehiculo;
    win.document.write(estadoCuentaHtml(k, {
      cliente: c.cliente?.nombre ?? '—',
      maquina: [v?.marca, v?.modelo, v?.placa].filter(Boolean).join(' ') || v?.tipo || '—',
      obra: c.obra_cliente,
    }));
    win.document.close();
  }

  soySupervisor = computed(() => {
    const yo = this.users.profile()?.id;
    return this.personas().some((p) => p.usuario_id === yo && p.papel === 'supervisor' && p.activo);
  });

  async confirmar(r: AlquilerReporte) {
    this.ocupado.set(true);
    try {
      await this.service.confirmar(r.id);
      const id = this.seleccionadoId();
      if (id) this.reportes.set(await this.service.reportes(id));
    } catch (e) {
      this.falla('No se pudo guardar', e);
    } finally {
      this.ocupado.set(false);
    }
  }

  async devolverMaquina() {
    const id = this.seleccionadoId();
    if (!id || this.horometroDevolucion == null) { this.toast.error(this.i18n.t('Escribe el horómetro de devolución'), ''); return; }
    this.ocupado.set(true);
    try {
      await this.service.cerrarContrato(id, this.horometroDevolucion, this.fechaDevolucion);
      this.toast.success(this.i18n.t('Máquina devuelta a Vehículos'), '');
      this.cerrando.set(false);
      await this.cargar();
      this.seleccionadoId.set(null);
    } catch (e) {
      this.falla('No se pudo cerrar el contrato', e);
    } finally {
      this.ocupado.set(false);
    }
  }

  estadoLabel(e: AlquilerReporte['estado']): string {
    return e === 'aprobado' ? 'Aprobado' : e === 'devuelto' ? 'Devuelto' : 'Por revisar';
  }

  etiquetaMotivo(m: AlquilerLectura['motivo']): string {
    const t: Record<AlquilerLectura['motivo'], string> = {
      inicio_dia: 'Inicio del día', pausa_comida: 'Pausa de comida', pausa: 'Pausa', reanudar: 'Reanudó', fin_jornada: 'Fin de jornada', combustible: 'Combustible',
    };
    return this.i18n.t(t[m]);
  }

  etiquetaEstadoHoy(e: AlquilerUso['estado_hoy']): string {
    const t: Record<AlquilerUso['estado_hoy'], string> = { trabajando: 'Trabajando', en_pausa: 'En pausa', termino: 'Terminó la jornada', sin_reporte: 'Sin reporte hoy' };
    return this.i18n.t(t[e]);
  }

  // ── Registrar desde la web (lo mismo que hace la persona en la app) ──
  registro = signal<'lectura' | 'combustible' | 'reporte' | null>(null);
  leyendo = signal(false);
  fotoPrincipal = signal<{ blob: Blob; url: string } | null>(null);
  fotoConduce = signal<{ blob: Blob; url: string } | null>(null);
  lecturaIA = signal<{ horometro: number | null; confianza: number } | null>(null);
  reg = this.regVacio();
  hoyISO = hoy();
  momentos = MOMENTOS_LECTURA;
  lecturasHoy = computed(() => this.lecturas().filter((l) => l.fecha === this.hoyISO).sort((a, b) => a.momento.localeCompare(b.momento)));
  sugerido = computed(() => momentoSugerido(this.lecturasHoy().at(-1)?.motivo ?? null));

  private regVacio() {
    return {
      fecha: hoy(), motivo: 'inicio_dia' as AlquilerLectura['motivo'], horometro: null as number | null, hora: '12:00',
      galones: null as number | null, pagadoPor: 'cliente' as 'cliente' | 'csd', nota: '',
      horaInicio: '07:00', horaFin: '17:00', almuerzoMin: 60, horometroInicio: null as number | null, horometroFin: null as number | null,
      queHizo: '', talonario: '', motivoExceso: '',
    };
  }

  abrirRegistro(tipo: 'lectura' | 'combustible' | 'reporte', motivo?: MomentoLectura) {
    this.reg = this.regVacio();
    if (motivo) this.elegirMotivo(motivo);
    this.fotoPrincipal.set(null);
    this.fotoConduce.set(null);
    this.lecturaIA.set(null);
    if (tipo === 'reporte') {
      this.reg.horometroInicio = this.uso()?.ultima_lectura?.horometro ?? this.reportes()[0]?.horometro_fin ?? this.seleccionado()?.horometro_entrega ?? null;
    }
    this.registro.set(tipo);
  }

  elegirMotivo(m: AlquilerLectura['motivo']) {
    this.reg.motivo = m;
    this.reg.hora = MOMENTOS_LECTURA.find((x) => x.id === m)?.hora ?? '12:00';
  }

  /** Elige la foto: la reduce y, si es la del horómetro, la IA propone el número (la persona lo confirma o corrige). */
  async elegirFoto(ev: Event, cual: 'principal' | 'conduce') {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const blob = await this.service.comprimirFoto(file);
      const f = { blob, url: URL.createObjectURL(blob) };
      if (cual === 'conduce') { this.fotoConduce.set(f); return; }
      this.fotoPrincipal.set(f);
      if (this.registro() === 'reporte') return;
      this.lecturaIA.set(null);
      const id = this.seleccionadoId();
      if (!id) return;
      this.leyendo.set(true);
      const ia = await this.service.leerHorometro(blob, id);
      this.leyendo.set(false);
      this.lecturaIA.set(ia);
      if (ia?.horometro != null && this.reg.horometro == null) this.reg.horometro = ia.horometro;
      if (ia?.horometro == null) this.toast.error(this.i18n.t('No se pudo leer el horómetro de la foto. Escríbelo a mano.'), '');
    } catch (e) {
      this.leyendo.set(false);
      this.falla('No se pudo cargar la foto', e);
    }
  }

  async guardarRegistro() {
    const id = this.seleccionadoId();
    const tipo = this.registro();
    const r = this.reg;
    if (!id || !tipo) return;
    this.ocupado.set(true);
    try {
      if (tipo === 'lectura') {
        const f = this.fotoPrincipal();
        if (!f) { this.toast.error(this.i18n.t('Toma o elige la foto del horómetro'), ''); return; }
        if (r.horometro == null || r.horometro < 0) { this.toast.error(this.i18n.t('Escribe el horómetro que marca la foto'), ''); return; }
        const res = await this.service.registrarLectura({ contratoId: id, fecha: r.fecha, motivo: r.motivo, horometro: r.horometro, foto: f.blob, ia: this.lecturaIA(), momento: momentoDeLectura(r.fecha, r.hora, this.hoyISO) });
        this.toast.success(this.i18n.t('Lectura registrada'), `${this.i18n.t('Horas del día')}: ${res.horas_dia}`);
      } else if (tipo === 'combustible') {
        if (r.galones == null || r.galones <= 0) { this.toast.error(this.i18n.t('Escribe los galones'), ''); return; }
        const fh = this.fotoPrincipal();
        if (fh && r.horometro == null) { this.toast.error(this.i18n.t('Escribe el horómetro que marca la foto'), ''); return; }
        await this.service.registrarCombustible({
          contratoId: id, fecha: r.fecha, galones: r.galones, pagadoPor: r.pagadoPor, nota: r.nota,
          horometro: fh ? r.horometro : null, fotoHorometro: fh?.blob ?? null, fotoConduce: this.fotoConduce()?.blob ?? null, ia: this.lecturaIA(),
        });
        this.toast.success(this.i18n.t('Combustible registrado'), '');
      } else {
        if (r.horometroInicio == null || r.horometroFin == null || r.horometroFin < r.horometroInicio) { this.toast.error(this.i18n.t('Revisa los horómetros: el final no puede ser menor al inicial'), ''); return; }
        if (r.queHizo.trim().length < 3) { this.toast.error(this.i18n.t('Escribe qué hizo la máquina'), ''); return; }
        await this.service.guardarReporte({
          contratoId: id, fecha: r.fecha, horaInicio: r.horaInicio, horaFin: r.horaFin, almuerzoMin: r.almuerzoMin || 0,
          horometroInicio: r.horometroInicio, horometroFin: r.horometroFin, queHizo: r.queHizo, talonarioNumero: r.talonario,
          galones: r.galones, motivoExceso: r.motivoExceso, foto: this.fotoPrincipal()?.blob ?? null,
        });
        this.toast.success(this.i18n.t('Reporte guardado'), '');
      }
      this.registro.set(null);
      await this.abrir(id);
    } catch (e) {
      this.falla('No se pudo guardar', e);
    } finally {
      this.ocupado.set(false);
    }
  }
}
