import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { environment } from '../../environments/environment';
import { Usuario, Rol } from '../models/usuario.model';
import { edgeErrorMessage, invokeEdge } from '../utils/edge.util';

/** Where auth-email links (invite / reset) should land. Uses the configured
 *  canonical app URL so links always point at the live site, falling back to
 *  the current origin only if it isn't set. */
const SET_PASSWORD_URL = `${environment.appUrl || window.location.origin}/auth/set-password`;

export interface UsuarioAdmin extends Usuario {
  roles: { rol: Rol }[];
  /** True when the user was invited but never signed in (invite still pending). */
  pendiente?: boolean;
  /** W10 — vínculo al perfil de conductor si el usuario lo es. */
  conductores?: { id: string; nombre: string }[];
}

// BI6/AU18 — detección y fusión de duplicados
export interface DuplicadoCandidato {
  id_a: string; nombre_a: string; email_a: string; cedula_a: string | null; activo_a: boolean;
  id_b: string; nombre_b: string; email_b: string; cedula_b: string | null; activo_b: boolean;
  score: number; motivo: string;
}
export interface FusionPreviewFila { tabla: string; columna: string; filas: number; }
export interface FusionResultado {
  ok: boolean; canonico: string; duplicado: string;
  tablas_reapuntadas: string[]; conflictos: string[];
}

/** CG5 — delega en el helper compartido: traduce error_code → mensaje humano (regla 16)
 *  y nunca filtra el texto técnico de transporte ("Failed to send a request…"). */
const edgeFunctionErrorMessage = edgeErrorMessage;

@Injectable({ providedIn: 'root' })
export class AdminService {
  private supabase = inject(SupabaseService);

  async getAllUsuarios(): Promise<UsuarioAdmin[]> {
    const { data, error } = await this.supabase.client
      .from('usuarios')
      .select(
        '*, roles:usuarios_roles!usuario_id(rol:roles(id, codigo, nombre, modulos)), conductores:conductores!usuario_id(id, nombre)',
      )
      .order('nombre');

    if (error) throw new Error(error.message);
    const usuarios = (data ?? []) as unknown as UsuarioAdmin[];

    // Flag invited-but-not-accepted users (never signed in) so the UI can show
    // "Pendiente" + a resend button. Best-effort: if it fails, list still works.
    try {
      const { data: estados } = await this.supabase.client.rpc('usuarios_estado_auth');
      if (estados) {
        const pend = new Map<string, boolean>(
          (estados as { id: string; pendiente: boolean }[]).map((e) => [e.id, e.pendiente]),
        );
        for (const u of usuarios) u.pendiente = pend.get(u.id) ?? false;
      }
    } catch {
      /* non-fatal */
    }
    return usuarios;
  }

  /** EM9 — estado del calendario por usuario (RLS: solo admin ve el de los demás). */
  async getCalendarioEstados(): Promise<Map<string, string>> {
    const { data, error } = await this.supabase.client.rpc('calendario_estados_admin');
    if (error) throw new Error(error.message);
    return new Map((data ?? []).map((r: { usuario_id: string; estado: string }) => [r.usuario_id, r.estado]));
  }

  async getAllRoles(): Promise<Rol[]> {
    const { data, error } = await this.supabase.client
      .from('roles')
      .select('*')
      .order('nombre');

    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as Rol[];
  }

  /** Nombre only — activo changes always go through toggleActivo() so the Auth-level ban stays in sync. */
  async updateUsuario(id: string, nombre: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('actualizar_usuario', { p_id: id, p_nombre: nombre });
    if (error) throw new Error(error.message);
  }

  /** Deactivating also bans the user at the Auth layer (Edge Function) — not just a DB flag. */
  async toggleActivo(id: string, activo: boolean): Promise<void> {
    const { data, error } = await this.supabase.client.functions.invoke('admin-deactivate-user', {
      body: { userId: id, activo },
    });
    if (error) throw new Error(await edgeFunctionErrorMessage(error));
    if (data?.error) throw new Error(data.error);
  }

  /** Invite-flow: the user sets their own password via an emailed link. Rolls back on partial failure. */
  async createUsuario(payload: { email: string; fullName: string; roleId: number | null }): Promise<void> {
    const { data, error } = await this.supabase.client.functions.invoke('admin-create-user', {
      body: {
        email: payload.email,
        fullName: payload.fullName,
        roleId: payload.roleId,
        // Always the live-site set-password URL (see SET_PASSWORD_URL) so the
        // invited user lands on the deployed app, not on whatever origin the
        // admin created them from.
        redirectTo: SET_PASSWORD_URL,
      },
    });
    if (error) throw new Error(await edgeFunctionErrorMessage(error));
    if (data?.error) throw new Error(data.error);
  }

  /** Sends a password-reset email; never exposes the password to the admin. */
  async resetPassword(id: string): Promise<{ sent: boolean; actionLink?: string }> {
    const { data, error } = await this.supabase.client.functions.invoke('admin-reset-user-password', {
      body: { userId: id, redirectTo: SET_PASSWORD_URL },
    });
    if (error) throw new Error(await edgeFunctionErrorMessage(error));
    if (data?.error) throw new Error(data.error);
    return data as { sent: boolean; actionLink?: string };
  }

  /**
   * CC3 — el admin ESTABLECE la contraseña (para cuentas sin buzón: qa_/sintéticas/
   * prueba). `generate:true` → el servidor la genera y la devuelve UNA vez.
   * Para cuentas reales, el servidor marca `debe_cambiar_password` (la cambian al
   * entrar). Nunca se guarda la contraseña.
   */
  async setPassword(
    userId: string,
    opts: { password?: string; generate?: boolean },
  ): Promise<{ password?: string; debeCambiar?: boolean }> {
    const { data, error } = await this.supabase.client.functions.invoke('admin-set-password', {
      body: { userId, password: opts.password, generate: opts.generate === true },
    });
    if (error) throw new Error(await edgeFunctionErrorMessage(error));
    if (data?.error) throw new Error(data.error);
    return data as { password?: string; debeCambiar?: boolean };
  }

  // ── CC2 — Lista blanca de acceso a dev (Admin › Usuarios de prueba) ──────────
  async devAccesoListar(): Promise<{ email: string; nota: string | null; creado_en: string }[]> {
    const { data, error } = await this.supabase.client.rpc('dev_acceso_listar');
    if (error) throw new Error(error.message);
    return (data ?? []) as { email: string; nota: string | null; creado_en: string }[];
  }
  async devAccesoAgregar(email: string, nota?: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('dev_acceso_agregar', { p_email: email, p_nota: nota ?? null });
    if (error) throw new Error(error.message);
  }
  async devAccesoQuitar(email: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('dev_acceso_quitar', { p_email: email });
    if (error) throw new Error(error.message);
  }

  /** Regenerates + resends a pending user's invitation link (24h validity),
   *  for when the original one expired before they accepted it. */
  async resendInvite(id: string): Promise<{ sent: boolean; actionLink?: string }> {
    const { data, error } = await this.supabase.client.functions.invoke('admin-resend-invite', {
      body: { userId: id, redirectTo: SET_PASSWORD_URL },
    });
    if (error) throw new Error(await edgeFunctionErrorMessage(error));
    if (data?.error) throw new Error(data.error);
    return data as { sent: boolean; actionLink?: string };
  }

  /** Only succeeds for a user with zero associated records anywhere (Postgres enforces this, not app code). */
  async deleteUsuario(id: string): Promise<void> {
    const { data, error } = await this.supabase.client.functions.invoke('admin-delete-user', {
      body: { userId: id },
    });
    if (error) throw new Error(await edgeFunctionErrorMessage(error));
    if (data?.error) throw new Error(data.error);
  }

  async assignRoles(usuarioId: string, rolIds: number[], asignadoPor: string): Promise<void> {
    // Atomic delete+insert via RPC — a failed insert must not leave the user with zero roles
    const { error } = await this.supabase.client.rpc('assign_roles', {
      p_usuario_id: usuarioId,
      p_rol_ids: rolIds,
      p_asignado_por: asignadoPor,
    });

    if (error) throw new Error(error.message);
  }

  // ── AY7 — Usuarios de prueba ───────────────────────────────────────────────
  async listarUsuariosTest(): Promise<UsuarioTest[]> {
    const { data, error } = await this.supabase.client.rpc('listar_usuarios_test');
    if (error) throw new Error(error.message);
    return (data ?? []) as UsuarioTest[];
  }

  /** Crea un usuario de prueba (email sintético, es_prueba=true) y devuelve sus credenciales. */
  /** AZ7 — marca/desmarca un usuario existente como de prueba (solo admin). */
  async marcarUsuarioPrueba(id: string, valor: boolean): Promise<void> {
    const { error } = await this.supabase.client.rpc('marcar_usuario_prueba', { p_id: id, p_valor: valor });
    if (error) throw new Error(error.message);
  }

  /**
   * CG8 — crea (o reutiliza) una ficha de conductor a partir de un usuario, SIN vehículo,
   * y le asigna el rol de chofer elegido. Devuelve el id de la ficha y si fue recién creada.
   */
  async hacerConductor(
    usuarioId: string,
    rol: 'chofer_transportista' | 'chofer_privado',
  ): Promise<{ conductor_id: string; creada: boolean; rol: string }> {
    const { data, error } = await this.supabase.client.rpc('hacer_conductor', { p_usuario: usuarioId, p_rol: rol });
    if (error) throw new Error(error.message);
    return data as { conductor_id: string; creada: boolean; rol: string };
  }

  async crearUsuarioTest(nombre: string, roleIds: number[]): Promise<TestCredenciales> {
    const { data, error } = await this.supabase.client.functions.invoke('admin-crear-usuario-test', {
      body: { nombre, roleIds },
    });
    if (error) throw new Error(await edgeFunctionErrorMessage(error));
    if (data?.error) throw new Error(data.error);
    return data as TestCredenciales;
  }

  /**
   * BH4 — alta directa por cédula + PIN (personal de campo sin correo). Reutiliza la
   * edge `acceso-cedula` (AU1). tipo: 'capataz' | 'conductor'. Bloquea si ya existe
   * esa cédula (AU18). Devuelve el email sintético generado.
   */
  async crearUsuarioCedula(payload: {
    tipo: 'capataz' | 'conductor' | 'encargado' | 'chofer_privado';
    nombre: string;
    cedula: string;
    pin: string;
  }): Promise<{ email: string; usuarioId: string; cedula: string }> {
    // CG5 — invokeEdge: ante un fallo de transporte refresca la sesión y reintenta una vez;
    // todo error sale ya como mensaje humano (regla 16), nunca "Failed to send a request…".
    return await invokeEdge<{ email: string; usuarioId: string; cedula: string }>(
      this.supabase.client, 'acceso-cedula',
      { tipo: payload.tipo, nombre: payload.nombre, cedula: payload.cedula, pin: payload.pin },
    );
  }

  /**
   * BI5 — fija/rota el PIN de un usuario que entra por cédula (email sintético),
   * direccionado por su usuarioId. Reutiliza la edge `acceso-cedula` (modo usuarioId,
   * AU1: mismo camino que Flota → Conductores y el expediente de Personal). Queda en
   * audit_log. Devuelve el email sintético. Lanza si el usuario usa correo real.
   */
  async fijarPinUsuario(usuarioId: string, pin: string): Promise<{ email: string }> {
    return await invokeEdge<{ email: string }>(this.supabase.client, 'acceso-cedula', { usuarioId, pin });
  }

  // ── BI6 / AU18 — Detección y fusión de usuarios duplicados ─────────────────
  async detectarDuplicados(umbral = 0.45): Promise<DuplicadoCandidato[]> {
    const { data, error } = await this.supabase.client.rpc('detectar_usuarios_duplicados', { p_umbral: umbral });
    if (error) throw new Error(error.message);
    return (data ?? []) as DuplicadoCandidato[];
  }

  async previsualizarFusion(duplicadoId: string): Promise<FusionPreviewFila[]> {
    const { data, error } = await this.supabase.client.rpc('previsualizar_fusion_usuarios', { p_duplicado: duplicadoId });
    if (error) throw new Error(error.message);
    return (data ?? []) as FusionPreviewFila[];
  }

  async fusionarUsuarios(canonicoId: string, duplicadoId: string): Promise<FusionResultado> {
    const { data, error } = await this.supabase.client.rpc('fusionar_usuarios', { p_canonico: canonicoId, p_duplicado: duplicadoId });
    if (error) throw new Error(error.message);
    return data as FusionResultado;
  }

  /** Prepara credenciales frescas para "entrar como" un usuario de prueba (admin-only, auditado). */
  async credencialesEntrarComo(userId: string): Promise<{ email: string; password: string }> {
    const { data, error } = await this.supabase.client.functions.invoke('admin-usuario-test-login', {
      body: { userId },
    });
    if (error) throw new Error(await edgeFunctionErrorMessage(error));
    if (data?.error) throw new Error(data.error);
    return data as { email: string; password: string };
  }
}

export interface UsuarioTest {
  id: string;
  nombre: string;
  email: string;
  activo: boolean;
  roles: { id: number; nombre: string }[];
  ultimo_uso: string | null;
  created_at: string;
}
export interface TestCredenciales {
  userId: string;
  email: string;
  password: string;
}
