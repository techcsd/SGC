import { ApplicationConfig, ErrorHandler, LOCALE_ID, provideBrowserGlobalErrorListeners } from '@angular/core';
import { registerLocaleData } from '@angular/common';
import localeEsDO from '@angular/common/locales/es-DO';
import { provideRouter, withComponentInputBinding, withPreloading, withViewTransitions } from '@angular/router';
import { PreloadPorPermiso } from './core/preload-por-permiso';
import { routes } from './app.routes';

// AT22 — locale República Dominicana para que DatePipe y demás formatos nativos
// rendericen en español (meses, a. m./p. m.) en vez del en-US por defecto.
registerLocaleData(localeEsDO);
import { AppErrorHandler } from './core/error-handler';
import { WEATHER_PROVIDER } from '../shared/context/weather-provider';
import { OpenMeteoProvider } from '../shared/context/open-meteo.provider';
import { AIR_QUALITY_PROVIDER } from '../shared/context/air-quality-provider';
import { OpenMeteoAirProvider } from '../shared/context/open-meteo-air.provider';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // CJ1 — crossfade entre pantallas (View Transitions). Navegadores sin soporte:
    // sin animación (nada se rompe). skipInitialTransition = no animar la 1ª carga.
    // EG4 — precarga en reposo de los módulos que el usuario tiene permiso a ver (el primer clic ya no espera la descarga).
    provideRouter(routes, withComponentInputBinding(), withViewTransitions({ skipInitialTransition: true }), withPreloading(PreloadPorPermiso)),
    { provide: ErrorHandler, useClass: AppErrorHandler },
    { provide: LOCALE_ID, useValue: 'es-DO' },
    // Intelligent Context System — swap these bindings to change providers.
    { provide: WEATHER_PROVIDER, useClass: OpenMeteoProvider },
    { provide: AIR_QUALITY_PROVIDER, useClass: OpenMeteoAirProvider },
  ],
};
