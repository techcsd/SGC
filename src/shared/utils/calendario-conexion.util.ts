/** EM9 — por qué una persona NO tiene su Google Calendar conectado (null = conectado). */
export function motivoSinCalendario(email: string | null | undefined, estado: string | undefined): string | null {
  const e = estado ?? ((email ?? '').toLowerCase().endsWith('@constructorasd.com') ? 'pendiente' : 'no_empresa');
  switch (e) {
    case 'conectado': return null;
    case 'no_empresa': return 'Sin correo de la empresa';
    case 'sin_permiso': return 'Falta permiso en Google';
    case 'error': return 'Falló la sincronización';
    default: return 'Aún no se ha sincronizado';
  }
}
