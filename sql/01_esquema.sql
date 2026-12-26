-- =====================================================================
-- Hub Contabilidad Financiera · Etapa 1: esquema, permisos e historial
-- Pegar completo en Supabase > SQL Editor > New query > Run.
-- Se puede volver a correr: no borra datos existentes.
-- =====================================================================

-- ---------- Perfiles de docentes ----------
create table if not exists public.perfiles (
  id         uuid primary key references auth.users(id) on delete cascade,
  nombre     text not null default '',
  email      text,
  rol        text not null default 'docente' check (rol in ('admin','docente')),
  activo     boolean not null default true,
  creado_en  timestamptz not null default now()
);

-- Cada usuario que se crea en Authentication obtiene un perfil de docente.
create or replace function public.crear_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.perfiles (id, email, nombre)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'nombre', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario after insert on auth.users
  for each row execute function public.crear_perfil();

create or replace function public.es_docente() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo);
$$;

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.perfiles where id = auth.uid() and activo and rol = 'admin');
$$;

-- ---------- Contenido del hub ----------
create table if not exists public.temas (
  id              text primary key,                 -- U0, U1, ...
  orden           int  not null,
  unidad          text not null default '',
  titulo          text not null,
  descripcion     text not null default '',
  habilitado      boolean not null default false,
  fecha_clase     date,
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid references auth.users(id) default auth.uid()
);

create table if not exists public.materiales (
  id              uuid primary key default gen_random_uuid(),
  tema_id         text not null references public.temas(id) on delete cascade,
  tipo            text not null check (tipo in ('teoria','practica_ppt','practica_excel','tablero','otro')),
  titulo          text not null,
  ruta_ver        text,          -- PDF o link que se muestra embebido
  ruta_descarga   text,          -- PPTX / XLSX para descargar
  visible         boolean not null default false,
  orden           int not null default 0,
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid references auth.users(id) default auth.uid()
);

create table if not exists public.ejercicios (
  id                   uuid primary key default gen_random_uuid(),
  tema_id              text not null references public.temas(id) on delete cascade,
  numero               int  not null,
  nombre               text not null,
  modalidad            text check (modalidad in ('en_clase','autonomo')),
  subtema              text not null default '',
  resolucion_publicada boolean not null default false,
  comentario           text not null default '',
  visible              boolean not null default true,
  actualizado_en       timestamptz not null default now(),
  actualizado_por      uuid references auth.users(id) default auth.uid(),
  unique (numero)
);

create table if not exists public.referencias_rt54 (
  id              uuid primary key default gen_random_uuid(),
  tema_id         text not null references public.temas(id) on delete cascade,
  parrafos        text not null,          -- ej. 287-312
  seccion         text not null,
  comentario      text not null default '',
  orden           int not null default 0,
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid references auth.users(id) default auth.uid()
);

create table if not exists public.notas_internas (
  id         uuid primary key default gen_random_uuid(),
  tema_id    text references public.temas(id) on delete cascade,
  texto      text not null,
  autor      uuid references auth.users(id) default auth.uid(),
  creado_en  timestamptz not null default now()
);

-- ---------- Alumnos: padrón, ingresos y calificaciones ----------
create table if not exists public.padron (
  registro     text primary key,           -- número de registro
  cuatrimestre text not null,              -- ej. 2027-1C
  activo       boolean not null default true,
  cargado_en   timestamptz not null default now()
);

create table if not exists public.eventos (
  id          bigint generated always as identity primary key,
  registro    text not null references public.padron(registro) on delete cascade,
  tipo        text not null check (tipo in ('ingreso','tema','material')),
  tema_id     text references public.temas(id) on delete set null,
  material_id uuid references public.materiales(id) on delete set null,
  fecha       timestamptz not null default now()
);
create index if not exists eventos_fecha on public.eventos (fecha);
create index if not exists eventos_registro on public.eventos (registro);

create table if not exists public.calificaciones (
  id          bigint generated always as identity primary key,
  tema_id     text not null references public.temas(id) on delete cascade,
  registro    text not null references public.padron(registro) on delete cascade,
  puntaje     int  not null check (puntaje between 1 and 5),
  comentario  text not null default '' check (length(comentario) <= 1000),
  fecha       timestamptz not null default now(),
  unique (tema_id, registro)
);

-- ---------- Historial de cambios ----------
create table if not exists public.historial (
  id         bigint generated always as identity primary key,
  tabla      text not null,
  fila_id    text not null,
  accion     text not null check (accion in ('alta','cambio','baja')),
  usuario    uuid,
  fecha      timestamptz not null default now(),
  antes      jsonb,
  despues    jsonb
);
create index if not exists historial_fecha on public.historial (fecha desc);

create or replace function public.registrar_historial() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  fila jsonb := to_jsonb(coalesce(new, old));
  llave text := coalesce(fila->>'id', fila->>'registro');
begin
  if tg_op = 'UPDATE' then
    if to_jsonb(new) - 'actualizado_en' - 'actualizado_por' = to_jsonb(old) - 'actualizado_en' - 'actualizado_por' then
      return new;  -- nada cambió
    end if;
    new.actualizado_en := now();
    new.actualizado_por := coalesce(auth.uid(), old.actualizado_por);
  end if;
  insert into public.historial (tabla, fila_id, accion, usuario, antes, despues)
  values (tg_table_name, llave,
          case tg_op when 'INSERT' then 'alta' when 'UPDATE' then 'cambio' else 'baja' end,
          auth.uid(),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

-- Tablas sin columnas actualizado_*: función sin ese paso.
create or replace function public.registrar_historial_simple() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  fila jsonb := to_jsonb(coalesce(new, old));
begin
  if tg_op = 'UPDATE' and to_jsonb(new) = to_jsonb(old) then return new; end if;
  insert into public.historial (tabla, fila_id, accion, usuario, antes, despues)
  values (tg_table_name, coalesce(fila->>'id', fila->>'registro'),
          case tg_op when 'INSERT' then 'alta' when 'UPDATE' then 'cambio' else 'baja' end,
          auth.uid(),
          case when tg_op <> 'INSERT' then to_jsonb(old) end,
          case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['temas','materiales','ejercicios','referencias_rt54'] loop
    execute format('drop trigger if exists historial_%1$s on public.%1$s', t);
    execute format('create trigger historial_%1$s before insert or update or delete on public.%1$s
                    for each row execute function public.registrar_historial()', t);
  end loop;
  foreach t in array array['notas_internas','padron','perfiles'] loop
    execute format('drop trigger if exists historial_%1$s on public.%1$s', t);
    execute format('create trigger historial_%1$s after insert or update or delete on public.%1$s
                    for each row execute function public.registrar_historial_simple()', t);
  end loop;
end $$;

-- ---------- Funciones para la vista de alumnos ----------
-- El hub llama a estas funciones; los alumnos nunca leen ni escriben las tablas directamente.
create or replace function public.registrar_evento(p_registro text, p_tipo text, p_tema text default null, p_material uuid default null)
returns boolean language plpgsql security definer set search_path = public as $$
declare r text := regexp_replace(coalesce(p_registro,''), '\D', '', 'g');
begin
  if p_tipo not in ('ingreso','tema','material') then return false; end if;
  if not exists (select 1 from padron where registro = r and activo) then return false; end if;
  insert into eventos (registro, tipo, tema_id, material_id) values (r, p_tipo, p_tema, p_material);
  return true;
end $$;

create or replace function public.calificar(p_registro text, p_tema text, p_puntaje int, p_comentario text default '')
returns boolean language plpgsql security definer set search_path = public as $$
declare r text := regexp_replace(coalesce(p_registro,''), '\D', '', 'g');
begin
  if not exists (select 1 from padron where registro = r and activo) then return false; end if;
  if not exists (select 1 from temas where id = p_tema and habilitado) then return false; end if;
  insert into calificaciones (tema_id, registro, puntaje, comentario)
  values (p_tema, r, p_puntaje, left(coalesce(p_comentario,''), 1000))
  on conflict (tema_id, registro) do update set puntaje = excluded.puntaje, comentario = excluded.comentario, fecha = now();
  return true;
end $$;

revoke all on function public.registrar_evento(text,text,text,uuid) from public;
revoke all on function public.calificar(text,text,int,text) from public;
grant execute on function public.registrar_evento(text,text,text,uuid) to anon, authenticated;
grant execute on function public.calificar(text,text,int,text) to anon, authenticated;

-- ---------- Permisos (Row Level Security) ----------
alter table public.perfiles         enable row level security;
alter table public.temas            enable row level security;
alter table public.materiales       enable row level security;
alter table public.ejercicios       enable row level security;
alter table public.referencias_rt54 enable row level security;
alter table public.notas_internas   enable row level security;
alter table public.padron           enable row level security;
alter table public.eventos          enable row level security;
alter table public.calificaciones   enable row level security;
alter table public.historial        enable row level security;

do $$
declare p record;
begin  -- borra políticas anteriores de este script para poder recrearlas
  for p in select policyname, tablename from pg_policies where schemaname = 'public' and policyname like 'hub_%' loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
end $$;

-- Lo que ven los alumnos (sin login): solo temas habilitados y lo visible dentro de ellos.
create policy hub_temas_publico on public.temas for select to anon, authenticated
  using (habilitado or public.es_docente());
create policy hub_materiales_publico on public.materiales for select to anon, authenticated
  using ((visible and exists (select 1 from public.temas t where t.id = tema_id and t.habilitado)) or public.es_docente());
create policy hub_ejercicios_publico on public.ejercicios for select to anon, authenticated
  using ((visible and exists (select 1 from public.temas t where t.id = tema_id and t.habilitado)) or public.es_docente());
create policy hub_rt54_publico on public.referencias_rt54 for select to anon, authenticated
  using (exists (select 1 from public.temas t where t.id = tema_id and t.habilitado) or public.es_docente());

-- Docentes: editan todo el contenido.
create policy hub_temas_edicion       on public.temas            for all to authenticated using (public.es_docente()) with check (public.es_docente());
create policy hub_materiales_edicion  on public.materiales       for all to authenticated using (public.es_docente()) with check (public.es_docente());
create policy hub_ejercicios_edicion  on public.ejercicios       for all to authenticated using (public.es_docente()) with check (public.es_docente());
create policy hub_rt54_edicion        on public.referencias_rt54 for all to authenticated using (public.es_docente()) with check (public.es_docente());
create policy hub_notas_edicion       on public.notas_internas   for all to authenticated using (public.es_docente()) with check (public.es_docente());

-- Docentes: leen reportes e historial. Nadie los modifica desde la página.
create policy hub_eventos_lectura        on public.eventos        for select to authenticated using (public.es_docente());
create policy hub_calificaciones_lectura on public.calificaciones for select to authenticated using (public.es_docente());
create policy hub_historial_lectura      on public.historial      for select to authenticated using (public.es_docente());

-- Padrón y perfiles: los ven los docentes, los administra el admin.
create policy hub_padron_lectura   on public.padron   for select to authenticated using (public.es_docente());
create policy hub_padron_admin     on public.padron   for all    to authenticated using (public.es_admin()) with check (public.es_admin());
create policy hub_perfiles_lectura on public.perfiles for select to authenticated using (public.es_docente() or id = auth.uid());
create policy hub_perfiles_admin   on public.perfiles for update to authenticated using (public.es_admin()) with check (public.es_admin());

grant usage on schema public to anon, authenticated;
grant select on public.temas, public.materiales, public.ejercicios, public.referencias_rt54 to anon;
grant select, insert, update, delete on public.temas, public.materiales, public.ejercicios, public.referencias_rt54, public.notas_internas, public.padron to authenticated;
grant select on public.eventos, public.calificaciones, public.historial, public.perfiles to authenticated;
grant update on public.perfiles to authenticated;
revoke all on public.eventos, public.calificaciones, public.historial, public.padron, public.notas_internas, public.perfiles from anon;

-- La función de alta de docentes (Edge Function) usa el rol service_role.
grant usage on schema public to service_role;
grant select, insert, update on public.perfiles to service_role;
grant select, insert on public.historial to service_role;
