-- Hub Contabilidad Financiera · Etapa 1: primer administrador
-- 1) En Supabase > Authentication > Users > Add user > Create new user,
--    crear tu usuario con mail y contraseña y marcar "Auto Confirm User".
-- 2) Reemplazar el mail de abajo por el tuyo y correr este script.
update public.perfiles
set rol = 'admin', nombre = 'Alexis'
where email = 'TU_MAIL_ACA';

select email, nombre, rol from public.perfiles;
