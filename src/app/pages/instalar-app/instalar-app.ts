import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import QRCode from 'qrcode';
import { SupabaseService } from '../../core/services/supabase.service';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { environment } from '../../../environments/environment';

/** EK1/F6.3 — versión publicada del APK de CSD Chat (mismo bucket público que el APK de CSD App; el host sale del entorno). */
interface ChatApk { versionName: string; url: string }

interface Tienda { clave: 'play' | 'appstore'; nombre: string; url: string; qr: string | null }

/** DX6 — «Instalar la app» (pública, sin login): botones/QR a las fichas de tienda configuradas en Parámetros
 *  (tienda_play_url / tienda_appstore_url, vacías hasta que existan las cuentas) y a la PWA. */
@Component({
  selector: 'app-instalar-app',
  imports: [TranslatePipe],
  templateUrl: './instalar-app.html',
  styleUrl: './instalar-app.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstalarApp implements OnInit {
  private supabase = inject(SupabaseService);
  tiendas = signal<Tienda[]>([]);
  cargado = signal(false);
  readonly pwaUrl = 'https://app.sgcconstructorasd.com';
  // F6.3 — CSD Chat: app aparte con el mismo chat. URL por entorno (environment.chatUrl), nunca hardcodeada.
  readonly chatUrl = environment.chatUrl;
  chatApk = signal<ChatApk | null>(null);
  // TODO(F6.3): confirmar la ruta final del version.json de CSD Chat cuando exista el APK (hoy: app-releases/chat/version.json).
  private readonly chatVersionUrl = `${environment.supabaseUrl}/storage/v1/object/public/app-releases/chat/version.json`;

  // estados-carga: ignorar — la pantalla ya muestra la guía de instalación (PWA); las tiendas aparecen al llegar.
  async ngOnInit() {
    try {
      const { data } = await this.supabase.client.rpc('tiendas_publicas');
      const d = (data ?? {}) as { play?: string | null; appstore?: string | null };
      const lista: Tienda[] = [];
      if (d.play) lista.push({ clave: 'play', nombre: 'Google Play', url: d.play, qr: null });
      if (d.appstore) lista.push({ clave: 'appstore', nombre: 'App Store', url: d.appstore, qr: null });
      for (const t of lista) t.qr = await QRCode.toDataURL(t.url, { width: 180, margin: 1 }).catch(() => null);
      this.tiendas.set(lista);
    } catch { /* sin tiendas configuradas: se muestra solo la PWA */ }
    this.cargado.set(true);
    void this.cargarChatApk();
  }

  /** APK de CSD Chat: si todavía no hay version.json publicado, solo se muestran las instrucciones de «Agregar a inicio». */
  private async cargarChatApk() {
    try {
      const res = await fetch(this.chatVersionUrl, { cache: 'no-store' });
      if (!res.ok) return;
      const info = (await res.json()) as Partial<ChatApk>;
      if (info?.url && /^https:\/\//i.test(info.url)) this.chatApk.set({ versionName: info.versionName ?? '', url: info.url });
    } catch { /* sin APK publicado */ }
  }
}
