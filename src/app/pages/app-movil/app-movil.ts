import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import QRCode from 'qrcode';
import { SupabaseService } from '../../core/services/supabase.service';
import { Skeleton } from '../../../shared/components/skeleton/skeleton';
import { Icon } from '../../../shared/ui/icon/icon';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { environment } from '../../../environments/environment';
import { VideoTeatro } from '../../../shared/ui/video-teatro/video-teatro';
import { SignedUrlCache } from '../../../shared/services/signed-url-cache.service';

interface VersionInfo {
  versionName: string;
  changelog: string;
  url: string;
  released_at: string;
  size_bytes: number;
}

const PWA_URL = 'https://app.sgcconstructorasd.com';
// El APK publicado (version.json) vive en el bucket público app-releases. Se toma
// el host del entorno (no hardcodear el ref de prod — guard verify-sin-ref-hardcodeado).
const VERSION_URL = `${environment.supabaseUrl}/storage/v1/object/public/app-releases/version.json`;

/**
 * Internal distribution page for the CSD field app: Android APK (direct
 * install, link + QR) and the installable PWA for iPhone. Reads the published
 * version.json so it always reflects the latest release.
 */
interface VideoInstala { video: string; poster: string | null; titulo: string; slug: string; }

@Component({
  selector: 'app-app-movil',
  imports: [DecimalPipe, Skeleton, Icon, TranslatePipe, VideoTeatro],
  templateUrl: './app-movil.html',
  styleUrl: './app-movil.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppMovil implements OnInit {
  private supabase = inject(SupabaseService);
  private signedUrls = inject(SignedUrlCache);

  // Videos de instalación (guías instalar-android / instalar-iphone en ayuda_contenido).
  private videosInstala = signal<Record<string, VideoInstala>>({});
  videoActivo = signal<VideoInstala | null>(null);
  tieneVideo(slug: string): boolean { return !!this.videosInstala()[slug]; }
  verVideo(slug: string) { const v = this.videosInstala()[slug]; if (v) this.videoActivo.set(v); }
  cerrarVideo() { this.videoActivo.set(null); }

  info = signal<VersionInfo | null>(null);
  apkQr = signal<string>('');
  pwaQr = signal<string>('');
  loading = signal(true);
  readonly pwaUrl = PWA_URL;

  // CI1/CI7 — fichas oficiales de tienda (null hasta que existan).
  playStoreUrl = signal<string | null>(null);
  appStoreUrl = signal<string | null>(null);
  playQr = signal<string>('');
  appStoreQr = signal<string>('');

  // EK/F6.3 — CSD Chat: app aparte con el mismo chat (APK Android + PWA para iPhone/PC). URL por entorno.
  readonly chatUrl = environment.chatUrl;
  chatQr = signal<string>('');
  chatApk = signal<{ versionName: string; url: string } | null>(null);
  private readonly chatVersionUrl = `${environment.supabaseUrl}/storage/v1/object/public/app-releases/chat/version.json`;

  async ngOnInit() {
    this.pwaQr.set(await QRCode.toDataURL(PWA_URL, { width: 220, margin: 1 }));
    void this.cargarVideosInstala();
    void this.cargarChat();
    // CI1 — lee las URLs de tienda (la página está detrás de authGuard → lectura autenticada).
    try {
      const { data } = await this.supabase.client
        .from('parametros').select('clave,valor').in('clave', ['play_store_url', 'app_store_url']);
      for (const row of (data ?? []) as { clave: string; valor: string }[]) {
        const v = (row.valor ?? '').trim();
        if (!v) continue;
        if (row.clave === 'play_store_url') { this.playStoreUrl.set(v); this.playQr.set(await QRCode.toDataURL(v, { width: 220, margin: 1 })); }
        if (row.clave === 'app_store_url') { this.appStoreUrl.set(v); this.appStoreQr.set(await QRCode.toDataURL(v, { width: 220, margin: 1 })); }
      }
    } catch {
      /* sin conexión / sin permiso → sin insignias, el resto funciona */
    }
    try {
      const res = await fetch(VERSION_URL, { cache: 'no-store' });
      if (res.ok) {
        const info = (await res.json()) as VersionInfo;
        this.info.set(info);
        this.apkQr.set(await QRCode.toDataURL(info.url, { width: 220, margin: 1 }));
      }
    } catch {
      /* offline / not published yet — the PWA option still works */
    } finally {
      this.loading.set(false);
    }
  }

  /** CSD Chat: QR de la PWA y, si ya hay APK publicado, su descarga. Sin version.json solo se ofrece la versión web. */
  private async cargarChat() {
    try { this.chatQr.set(await QRCode.toDataURL(this.chatUrl, { width: 220, margin: 1 })); } catch { /* sin QR, queda el enlace */ }
    try {
      const res = await fetch(this.chatVersionUrl, { cache: 'no-store' });
      if (!res.ok) return;
      const info = (await res.json()) as { versionName?: string; url?: string };
      if (info?.url && /^https:\/\//i.test(info.url)) this.chatApk.set({ versionName: info.versionName ?? '', url: info.url });
    } catch { /* offline / aún no publicado */ }
  }

  get sizeMb(): number {
    return (this.info()?.size_bytes ?? 0) / (1024 * 1024);
  }

  /** Carga los videos de instalación (bucket privado tutoriales) y los firma. */
  private async cargarVideosInstala() {
    try {
      const { data } = await this.supabase.client
        .from('ayuda_contenido').select('contenido')
        .in('slug', ['instalar-android', 'instalar-iphone']).eq('activo', true);
      const map: Record<string, VideoInstala> = {};
      for (const row of (data ?? []) as { contenido: { id: string; titulo: string; video_path?: string; poster_path?: string } }[]) {
        const c = row.contenido;
        if (!c?.video_path) continue;
        const video = await this.signedUrls.signed('tutoriales', c.video_path);
        if (!video) continue;
        map[c.id] = { video, poster: c.poster_path ? await this.signedUrls.signed('tutoriales', c.poster_path) : null, titulo: c.titulo, slug: c.id };
      }
      this.videosInstala.set(map);
    } catch { /* sin videos → la página funciona igual */ }
  }
}
