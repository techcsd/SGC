import { Component, ChangeDetectionStrategy, OnInit, DestroyRef, inject } from '@angular/core';
import { NavigationError, Router, RouterOutlet } from '@angular/router';
import { AuthService } from './core/services/auth.service';
import { UserService } from './core/services/user.service';
import { ToastService } from '../shared/services/toast.service';
import { ThemeService } from '../shared/services/theme.service';
import { PreferenciasService } from '../shared/services/preferencias.service';
import { aplicarDensidad, aplicarTamanoLetra, aplicarMovimiento, leerMovimientoReducido, esRecargaDePagina, leerLogoAlRefrescar } from '../shared/utils/apariencia.util';
import { ToastComponent } from '../shared/components/toast/toast';
import { EntornoBadge } from '../shared/ui/entorno-badge/entorno-badge';
import { LogoReveal } from '../shared/ui/logo-reveal/logo-reveal';
import { LogoRevealService } from '../shared/ui/logo-reveal/logo-reveal.service';
import { isChunkLoadError, reloadForNewVersion } from '../shared/utils/chunk-reload.util';
import { DevNotesAtajosService } from '../shared/services/dev-notes-atajos.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, ToastComponent, EntornoBadge, LogoReveal],
  templateUrl: './app.html',
  styleUrl: './app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class App implements OnInit {
  private authService = inject(AuthService);
  private userService = inject(UserService);
  private toast = inject(ToastService);
  private theme = inject(ThemeService);
  private preferencias = inject(PreferenciasService);
  private router = inject(Router);
  private destroyRef = inject(DestroyRef);
  private logoReveal = inject(LogoRevealService);
  // CQ2 — Ctrl+N (nota nueva) global; el servicio registra su propio listener
  // en el constructor, solo necesitamos que se instancie una vez.
  private devNotesAtajos = inject(DevNotesAtajosService);

  ngOnInit() {
    // CJ1 — aplica la preferencia de movimiento (por dispositivo) lo antes posible.
    aplicarMovimiento(leerMovimientoReducido());

    // ED17(b) — aviso NO bloqueante, una vez por sesión, si entran por la dirección antigua de Vercel.
    try {
      if (location.hostname === 'sgc-ashen.vercel.app' && !sessionStorage.getItem('dir_antigua_avisada')) {
        sessionStorage.setItem('dir_antigua_avisada', '1');
        this.toast.info('Dirección antigua', 'Estás usando la dirección antigua. La oficial es sgcconstructorasd.com.');
      }
    } catch { /* sin sessionStorage */ }

    // CN — logo-reveal en cada RECARGA de página (no en navegación interna del SPA),
    // si el usuario no lo apagó (Apariencia). Se salta en las pantallas de auth /
    // cambio de contraseña (allí ya sale tras el login). El componente honra
    // reduce-motion. `forzar` ignora el candado "una vez por sesión" del login.
    try {
      const ruta = location.pathname || '';
      const enAuth = ruta.startsWith('/auth') || ruta.startsWith('/set-password');
      if (esRecargaDePagina() && leerLogoAlRefrescar() && !enAuth) {
        this.logoReveal.reproducir({ forzar: true });
      }
    } catch { /* entorno sin location/performance */ }
    // Recuperación ante "chunk viejo tras un deploy" (index.html apunta a chunks
    // nuevos; una pestaña vieja intenta cargar los que ya no existen).
    // 1) Fallo al lazy-load de una ruta → NavigationError (caso del login).
    this.router.events.subscribe((e) => {
      if (e instanceof NavigationError && isChunkLoadError(e.error)) {
        reloadForNewVersion();
      }
    });
    // 2) Imports dinámicos fuera del router / módulos bloqueados por MIME
    //    (Firefox los emite como error de ventana o promesa sin manejar).
    const onWindowError = (ev: ErrorEvent) => {
      if (isChunkLoadError(ev.error) || isChunkLoadError(ev.message)) reloadForNewVersion();
    };
    const onRejection = (ev: PromiseRejectionEvent) => {
      if (isChunkLoadError(ev.reason)) reloadForNewVersion();
    };
    // capture:true → los fallos de carga de <script>/módulo no burbujean; hay que
    // escucharlos en fase de captura para verlos en window.
    window.addEventListener('error', onWindowError, true);
    window.addEventListener('unhandledrejection', onRejection);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('error', onWindowError, true);
      window.removeEventListener('unhandledrejection', onRejection);
    });

    this.authService.onAuthStateChange((event) => {
      // BE6 — con sesión (INITIAL_SESSION / SIGNED_IN / refresh) reconcilia el tema
      // con la preferencia server-side del usuario (best-effort; localStorage ya pintó).
      if (event !== 'SIGNED_OUT') {
        void this.theme.syncFromServer();
        // BS3 — aplica densidad + tamaño de letra del servidor (best-effort).
        void this.preferencias
          .cargar()
          .then((p) => {
            if (p) {
              aplicarDensidad(p.densidad);
              aplicarTamanoLetra(p.tamano_letra);
            }
          })
          .catch(() => {});
      }
      if (event === 'SIGNED_OUT') {
        // Distinguimos un cierre voluntario de uno por sesión vencida: solo en el
        // segundo mostramos el aviso, para que el usuario entienda por qué volvió
        // al login (antes veía errores crípticos como "Sesión inválida").
        const involuntario = !this.authService.manualSignOut;
        this.userService.clearProfile();
        this.router.navigate(['/auth']);
        if (involuntario) {
          this.toast.info(
            'Tu sesión expiró',
            'Por seguridad cerramos la sesión. Inicia sesión de nuevo para continuar.',
          );
        }
      }
    });

    // Watchdog anti-sesión-zombie: cuando el usuario vuelve a una pestaña que
    // quedó abierta mucho tiempo, el refresco en segundo plano puede haber
    // fallado y el token estar vencido aunque la UI se vea logueada. Revalidamos
    // proactivamente al recuperar el foco; si el refresh token murió,
    // ensureValidSession dispara SIGNED_OUT y el handler de arriba redirige.
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void this.authService.ensureValidSession();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    });
  }
}
