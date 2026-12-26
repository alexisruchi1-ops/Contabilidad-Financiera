-- Hub Contabilidad Financiera · Permisos para la función "funcion_docentes"
-- La función usa la clave secreta (rol service_role) para crear usuarios,
-- leer el rol de quien llama y dejar constancia en el historial.
grant usage on schema public to service_role;
grant select, insert, update on public.perfiles to service_role;
grant select, insert on public.historial to service_role;
