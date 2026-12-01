-- EE1 — espejo prod→dev del Ingeniero: la edge `agente-ingeniero-espejo` (corre en prod, escribe en dev con la
-- service_role de dev) retira en dev las tareas 'nueva' duplicadas por (origen, origen_ref) antes de copiar (fix ED21).
-- service_role solo tenía INSERT/SELECT/UPDATE sobre la tabla (ea3), así que el DELETE fallaba con
-- "permission denied for table agente_ingeniero_tareas" cada 15 min y el espejo quedó trabado.
-- Aditivo: solo concede DELETE a service_role (nunca a authenticated/anon). La edge limita el borrado a estado='nueva'.
-- Reversa: sql/_reversa/2026-12-01-ee-espejo-delete-service-role.sql
grant delete on sgc.agente_ingeniero_tareas to service_role;
