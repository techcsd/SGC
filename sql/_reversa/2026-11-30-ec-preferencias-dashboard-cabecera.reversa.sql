-- Reversa de sql/2026-11-30-ec-preferencias-dashboard-cabecera.sql.
-- Procedimiento: 1) aplicar sql/2026-11-02-dg8-compa-flotante-preferencia.sql (recrea mis_preferencias() y
-- set_mi_preferencia() sin las claves nuevas); 2) ejecutar el ALTER de abajo (se pierden las preferencias guardadas en esas columnas).
-- Solo si de verdad se retira la función; las columnas nuevas son inofensivas aunque nadie las use.
alter table sgc.usuario_preferencias
  drop column if exists dashboard_ocultos,
  drop column if exists animaciones_cabecera;
