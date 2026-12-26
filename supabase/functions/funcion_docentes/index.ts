// Edge Function "funcion_docentes": alta, restablecimiento de contraseña y baja de docentes.
// Solo la puede usar un administrador activo. La clave secreta (service role)
// la provee Supabase dentro de la función y nunca llega al navegador.
import { createClient } from "npm:@supabase/supabase-js@2.120.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...cors, "Content-Type": "application/json" } });

function claveTemporal(): string {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => letras[b % letras.length]).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return responder({ error: "Método no permitido" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  // Proyectos nuevos: SUPABASE_SECRET_KEYS (JSON); anteriores: SUPABASE_SERVICE_ROLE_KEY.
  let secreta = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  try { secreta = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default || secreta; } catch { /* usa la anterior */ }
  const servicio = createClient(url, secreta, { auth: { persistSession: false, autoRefreshToken: false } });

  // ¿Quién llama? Debe ser un administrador activo.
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: quien } = await servicio.auth.getUser(jwt);
  if (!quien?.user) return responder({ error: "Sesión inválida" }, 401);
  const { data: perfil } = await servicio.from("perfiles").select("rol, activo").eq("id", quien.user.id).maybeSingle();
  if (!perfil?.activo || perfil.rol !== "admin") return responder({ error: "Solo un administrador puede hacer esto" }, 403);

  let cuerpo: Record<string, string>;
  try { cuerpo = await req.json(); } catch { return responder({ error: "Pedido inválido" }, 400); }

  const registrar = (fila_id: string, accion: "alta" | "cambio", despues: unknown) =>
    servicio.from("historial").insert({ tabla: "perfiles", fila_id, accion, usuario: quien.user!.id, despues });

  if (cuerpo.accion === "crear") {
    const email = String(cuerpo.email ?? "").trim().toLowerCase();
    const nombre = String(cuerpo.nombre ?? "").trim();
    const rol = cuerpo.rol === "admin" ? "admin" : "docente";
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return responder({ error: "Mail inválido" }, 400);
    const clave = claveTemporal();
    const { data, error } = await servicio.auth.admin.createUser({
      email, password: clave, email_confirm: true,
      user_metadata: { nombre, debe_cambiar_clave: true },
    });
    if (error) return responder({ error: /already|registered|exists/i.test(error.message) ? "Ya existe un usuario con ese mail" : error.message }, 400);
    await servicio.from("perfiles").upsert({ id: data.user.id, email, nombre: nombre || email.split("@")[0], rol, activo: true });
    await registrar(data.user.id, "alta", { email, nombre, rol, accion: "Usuario creado desde el panel" });
    return responder({ ok: true, email, clave });
  }

  if (cuerpo.accion === "restablecer") {
    const id = String(cuerpo.id ?? "");
    const { data: actual, error: e1 } = await servicio.auth.admin.getUserById(id);
    if (e1 || !actual?.user) return responder({ error: "No se encontró el usuario" }, 404);
    const clave = claveTemporal();
    const { error } = await servicio.auth.admin.updateUserById(id, {
      password: clave,
      user_metadata: { ...(actual.user.user_metadata ?? {}), debe_cambiar_clave: true },
    });
    if (error) return responder({ error: error.message }, 400);
    await registrar(id, "cambio", { email: actual.user.email, accion: "Contraseña restablecida" });
    return responder({ ok: true, email: actual.user.email, clave });
  }

  if (cuerpo.accion === "eliminar") {
    const id = String(cuerpo.id ?? "");
    if (id === quien.user.id) return responder({ error: "No podés eliminar tu propio usuario" }, 400);
    const { data: p } = await servicio.from("perfiles").select("email, nombre, rol").eq("id", id).maybeSingle();
    if (!p) return responder({ error: "No se encontró el docente" }, 404);
    const { error } = await servicio.auth.admin.deleteUser(id);
    if (error && !/not.?found/i.test(error.message)) return responder({ error: error.message }, 400);
    // El perfil se conserva (marcado como eliminado) para que el historial siga mostrando su nombre.
    await servicio.from("perfiles").update({ activo: false, eliminado_en: new Date().toISOString() }).eq("id", id);
    await servicio.from("historial").insert({ tabla: "perfiles", fila_id: id, accion: "baja", usuario: quien.user.id, antes: p, despues: null });
    return responder({ ok: true });
  }

  return responder({ error: "Acción desconocida" }, 400);
});
