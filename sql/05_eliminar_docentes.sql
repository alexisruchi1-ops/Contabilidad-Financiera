-- Hub Contabilidad Financiera · Eliminar docentes conservando su nombre en el historial
-- Al eliminar un docente se borra su usuario (ya no puede ingresar), pero su
-- perfil queda marcado como eliminado para que el historial siga mostrando su nombre.
-- Se puede volver a correr.

-- 1) El perfil ya no depende del usuario de Authentication.
alter table public.perfiles drop constraint if exists perfiles_id_fkey;
alter table public.perfiles add column if not exists eliminado_en timestamptz;

-- 2) Las columnas "actualizado_por" y "autor" apuntan al perfil (que se conserva)
--    en lugar del usuario (que se borra).
do $$
declare r record;
begin
  for r in
    select c.conrelid::regclass as tabla, c.conname, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass
      and c.connamespace = 'public'::regnamespace
  loop
    execute format('alter table %s drop constraint %I', r.tabla, r.conname);
    execute format('alter table %s add constraint %I foreign key (%I) references public.perfiles(id)', r.tabla, r.conname, r.col);
  end loop;
end $$;

-- 3) Los cambios de perfiles que hace la función ya se registran con el nombre
--    de quien los pidió; se evita duplicarlos como "Sistema".
create or replace function public.registrar_historial_simple() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  fila jsonb := to_jsonb(coalesce(new, old));
begin
  if tg_table_name = 'perfiles' and auth.uid() is null then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and to_jsonb(new) = to_jsonb(old) then return new; end if;
  insert into public.historial (tabla, fila_id, accion, usuario, antes, despues)
  values (tg_table_name, coalesce(fila->>'id', fila->>'registro'),
          case tg_op when 'INSERT' then 'alta' when 'UPDATE' then 'cambio' else 'baja' end,
          auth.uid(),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

-- 4) Un docente eliminado no tiene acceso aunque quedara una sesión abierta.
create or replace function public.es_docente() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo and eliminado_en is null);
$$;
create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo and eliminado_en is null and rol = 'admin');
$$;
