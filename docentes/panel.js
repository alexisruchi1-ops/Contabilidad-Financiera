// Panel docente del hub de Contabilidad Financiera.
// Lee y escribe en Supabase con la sesión de cada docente; los permisos
// y el historial de cambios los resuelve la base de datos.
{
  const cfg = window.HUB_CONFIG;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);
  const $ = (id) => document.getElementById(id);
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fecha = (v) => v ? new Date(v).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "";
  const dia = (v) => v ? new Date(v + "T12:00:00").toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "";

  const estado = { perfil: null, perfiles: {}, temas: [], seccion: "temas" };

  // ---------- Avisos y diálogos ----------
  let avisoT;
  function aviso(texto, mal = false) {
    const a = $("aviso");
    a.textContent = texto;
    a.className = "aviso" + (mal ? " mal" : "");
    a.hidden = false;
    clearTimeout(avisoT);
    avisoT = setTimeout(() => (a.hidden = true), mal ? 6000 : 3000);
  }
  function errorDe(e) {
    const m = e?.message || String(e);
    if (/row-level security|permission denied/i.test(m)) return "No tenés permiso para hacer este cambio.";
    if (/duplicate key/i.test(m)) return "Ya existe un registro con ese identificador.";
    return m;
  }

  function confirmar(texto) {
    return new Promise((ok) => {
      const d = $("dialogo"), f = $("dialogo-form");
      f.innerHTML = `<h3>${esc(texto)}</h3><div class="fila"><span class="espacio"></span>
        <button class="btn" value="no">Cancelar</button><button class="btn coral" value="si">Confirmar</button></div>`;
      d.returnValue = "";
      d.onclose = () => ok(d.returnValue === "si");
      d.showModal();
    });
  }

  // ---------- Definición de las tablas editables ----------
  const tipoMaterial = { teoria: "Teoría", practica_ppt: "Práctica (PPT)", practica_excel: "Práctica (Excel)", tablero: "Tablero interactivo", otro: "Otro" };
  const modalidad = { en_clase: "En clase", autonomo: "Por cuenta del alumno" };
  const opcionesTema = () => Object.fromEntries(estado.temas.map((t) => [t.id, `${t.unidad} · ${t.titulo}`]));

  const TABLAS = {
    temas: {
      titulo: "Temas", pk: "id", orden: [["orden", true]],
      ayuda: "Cada tema es una burbuja del roadmap. Los alumnos solo ven los temas habilitados.",
      campos: [
        { k: "id", l: "ID (no se puede cambiar después)", t: "text", req: true, fijo: true },
        { k: "orden", l: "Orden", t: "number", req: true },
        { k: "unidad", l: "Unidad", t: "text" },
        { k: "titulo", l: "Tema", t: "text", req: true },
        { k: "descripcion", l: "Descripción breve (la ven los alumnos)", t: "textarea" },
        { k: "fecha_clase", l: "Fecha de clase", t: "date" },
        { k: "habilitado", l: "Habilitado para los alumnos", t: "bool" },
      ],
    },
    materiales: {
      titulo: "Materiales", pk: "id", orden: [["tema_id", true], ["orden", true]], porTema: true,
      ayuda: "Presentaciones, Excel y tableros de cada tema. La ruta es la del archivo dentro del sitio (por ejemplo materiales/U5/contaba.pdf) o un link https.",
      campos: [
        { k: "tema_id", l: "Tema", t: "select", op: opcionesTema, req: true },
        { k: "tipo", l: "Tipo", t: "select", op: () => tipoMaterial, req: true },
        { k: "titulo", l: "Título que ven los alumnos", t: "text", req: true },
        { k: "ruta_ver", l: "Archivo para ver (PDF o link)", t: "text" },
        { k: "ruta_descarga", l: "Archivo para descargar (PPTX o XLSX)", t: "text" },
        { k: "orden", l: "Orden dentro del tema", t: "number" },
        { k: "visible", l: "Visible para los alumnos", t: "bool" },
      ],
      lista: ["tema_id", "tipo", "titulo", "visible"],
    },
    ejercicios: {
      titulo: "Ejercicios", pk: "id", orden: [["numero", true]], porTema: true,
      ayuda: "Ejercicios de la Guía por tema: cuáles se ven en clase, cuáles quedan para el alumno y en qué subtema hace foco cada uno.",
      campos: [
        { k: "tema_id", l: "Tema", t: "select", op: opcionesTema, req: true },
        { k: "numero", l: "N°", t: "number", req: true },
        { k: "nombre", l: "Ejercicio", t: "text", req: true },
        { k: "modalidad", l: "Modalidad", t: "select", op: () => modalidad },
        { k: "subtema", l: "Subtema en el que hace foco", t: "text" },
        { k: "comentario", l: "Comentario para los alumnos", t: "textarea" },
        { k: "resolucion_publicada", l: "Resolución publicada", t: "bool" },
        { k: "visible", l: "Visible para los alumnos", t: "bool" },
      ],
      lista: ["numero", "nombre", "tema_id", "modalidad", "subtema"],
    },
    referencias_rt54: {
      titulo: "RT 54", pk: "id", orden: [["tema_id", true], ["orden", true]], porTema: true,
      ayuda: "Párrafos de la RT 54 (T.O.) que se citan en cada tema.",
      campos: [
        { k: "tema_id", l: "Tema", t: "select", op: opcionesTema, req: true },
        { k: "parrafos", l: "Párrafos (ej. 287-312)", t: "text", req: true },
        { k: "seccion", l: "Sección de la norma", t: "text", req: true },
        { k: "comentario", l: "Qué mirar (opcional)", t: "textarea" },
        { k: "orden", l: "Orden", t: "number" },
      ],
      lista: ["tema_id", "parrafos", "seccion"],
    },
    notas_internas: {
      titulo: "Notas internas", pk: "id", orden: [["creado_en", false]], porTema: true,
      ayuda: "Observaciones entre docentes. Los alumnos no las ven.",
      campos: [
        { k: "tema_id", l: "Tema", t: "select", op: opcionesTema },
        { k: "texto", l: "Nota", t: "textarea", req: true },
      ],
      lista: ["tema_id", "texto", "autor", "creado_en"],
    },
  };

  // ---------- Formulario genérico ----------
  function campoHTML(c, v) {
    const id = "f_" + c.k;
    const dis = c.fijo && v !== undefined && v !== null && v !== "" ? " disabled" : "";
    const req = c.req ? " required" : "";
    if (c.t === "bool") return `<div class="campo"><label class="switch"><input type="checkbox" id="${id}"${v ? " checked" : ""}><i></i>${esc(c.l)}</label></div>`;
    if (c.t === "textarea") return `<div class="campo"><label for="${id}">${esc(c.l)}</label><textarea id="${id}"${req}>${esc(v)}</textarea></div>`;
    if (c.t === "select") {
      const op = c.op();
      return `<div class="campo"><label for="${id}">${esc(c.l)}</label><select id="${id}"${req}><option value="">—</option>${
        Object.entries(op).map(([k, t]) => `<option value="${esc(k)}"${k === v ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;
    }
    const tipo = c.t === "number" ? "number" : c.t === "date" ? "date" : "text";
    return `<div class="campo"><label for="${id}">${esc(c.l)}</label><input id="${id}" type="${tipo}" value="${esc(v)}"${req}${dis}></div>`;
  }

  function leerCampos(campos, original) {
    const fila = {};
    for (const c of campos) {
      const el = $("f_" + c.k);
      if (!el || el.disabled) continue;
      let v = c.t === "bool" ? el.checked : el.value.trim();
      if (c.t === "number") v = v === "" ? null : Number(v);
      if ((c.t === "date" || c.t === "select") && v === "") v = null;
      if (original && original[c.k] === v) continue;
      fila[c.k] = v;
    }
    return fila;
  }

  function editar(nombre, fila, preset = {}) {
    const T = TABLAS[nombre];
    const nuevo = !fila;
    const datos = fila || preset;
    const d = $("dialogo"), f = $("dialogo-form");
    f.innerHTML = `<h3>${nuevo ? "Agregar" : "Editar"} · ${esc(T.titulo)}</h3>
      ${T.campos.map((c) => campoHTML(c, datos[c.k])).join("")}
      <p class="error" id="f_error" hidden></p>
      <div class="fila">${nuevo ? "" : `<button class="btn peligro" type="button" id="f_borrar">Eliminar</button>`}
        <span class="espacio"></span><button class="btn" value="cancelar" formnovalidate>Cancelar</button>
        <button class="btn pri" type="submit" value="guardar">Guardar</button></div>`;
    f.onsubmit = async (e) => {
      if (e.submitter?.value !== "guardar") return;
      e.preventDefault();
      const cambios = leerCampos(T.campos, nuevo ? null : fila);
      if (!nuevo && !Object.keys(cambios).length) return d.close();
      const q = nuevo ? sb.from(nombre).insert(cambios) : sb.from(nombre).update(cambios).eq(T.pk, fila[T.pk]);
      const { error } = await q;
      if (error) { const p = $("f_error"); p.textContent = errorDe(error); p.hidden = false; return; }
      d.close();
      aviso(nuevo ? "Agregado." : "Cambios guardados.");
      if (nombre === "temas") await cargarTemas();
      mostrar(estado.seccion);
    };
    const b = $("f_borrar");
    if (b) b.onclick = async () => {
      d.close();
      if (!(await confirmar("¿Eliminar este registro? Queda guardado en el historial."))) return;
      const { error } = await sb.from(nombre).delete().eq(T.pk, fila[T.pk]);
      if (error) return aviso(errorDe(error), true);
      aviso("Eliminado.");
      if (nombre === "temas") await cargarTemas();
      mostrar(estado.seccion);
    };
    d.onclose = null;
    d.showModal();
    f.querySelector("input:not([disabled]),select,textarea")?.focus();
  }

  // ---------- Datos de apoyo ----------
  async function cargarTemas() {
    const { data, error } = await sb.from("temas").select("*").order("orden");
    if (error) throw error;
    estado.temas = data;
  }
  async function cargarPerfiles() {
    const { data } = await sb.from("perfiles").select("id,nombre,email,rol,activo,eliminado_en");
    estado.perfiles = Object.fromEntries((data || []).map((p) => [p.id, p]));
  }
  const nombreDe = (id) => {
    const p = id && estado.perfiles[id];
    if (!p) return id ? "Docente" : "Sistema";
    return (p.nombre || p.email) + (p.eliminado_en ? " (eliminado)" : "");
  };
  const temaDe = (id) => { const t = estado.temas.find((x) => x.id === id); return t ? `${t.unidad} · ${t.titulo}` : id || "—"; };

  function valorCelda(nombre, k, v) {
    if (k === "tema_id") return esc(temaDe(v));
    if (k === "tipo") return esc(tipoMaterial[v] || v);
    if (k === "modalidad") return v ? `<span class="chip ${v === "en_clase" ? "coral" : ""}">${esc(modalidad[v])}</span>` : `<span class="nota">Sin definir</span>`;
    if (k === "visible") return v ? `<span class="chip si">Visible</span>` : `<span class="chip no">Oculto</span>`;
    if (k === "autor") return esc(nombreDe(v));
    if (k === "creado_en") return esc(fecha(v));
    return esc(v);
  }

  // ---------- Secciones ----------
  const SECCIONES = [
    ["temas", "Temas"], ["materiales", "Materiales"], ["ejercicios", "Ejercicios"], ["referencias_rt54", "RT 54"],
    ["notas_internas", "Notas internas"], ["historial", "Historial"], ["padron", "Padrón", true], ["docentes", "Docentes", true],
  ];

  function dibujarPestanas() {
    const admin = estado.perfil.rol === "admin";
    $("pestanas").innerHTML = SECCIONES.filter((s) => !s[2] || admin)
      .map(([k, t]) => `<button data-s="${k}"${k === estado.seccion ? ' aria-current="page"' : ""}>${t}</button>`).join("");
  }

  async function mostrar(s) {
    estado.seccion = s;
    if (location.hash !== "#" + s) history.replaceState(null, "", "#" + s);
    dibujarPestanas();
    const main = $("seccion");
    main.innerHTML = `<p class="nota">Cargando…</p>`;
    try {
      if (s === "temas") await vistaTemas(main);
      else if (TABLAS[s]) await vistaTabla(main, s);
      else if (s === "historial") await vistaHistorial(main);
      else if (s === "padron") await vistaPadron(main);
      else if (s === "docentes") await vistaDocentes(main);
    } catch (e) {
      main.innerHTML = `<p class="error">No se pudo cargar: ${esc(errorDe(e))}</p>`;
    }
  }

  async function vistaTemas(main) {
    await cargarTemas();
    const [{ data: mats }, { data: ejs }] = await Promise.all([
      sb.from("materiales").select("tema_id,visible"), sb.from("ejercicios").select("tema_id"),
    ]);
    const cuenta = (arr, id) => (arr || []).filter((x) => x.tema_id === id).length;
    const hab = estado.temas.filter((t) => t.habilitado).length;
    main.innerHTML = `<div class="encabezado"><div><h2>Roadmap de temas</h2>
      <p class="nota">${hab} de ${estado.temas.length} temas habilitados para los alumnos. Activá cada tema a medida que avanzan las clases.</p></div>
      <span class="espacio"></span><button class="btn pri" id="nuevo">Agregar tema</button></div>
      <div class="roadmap">${estado.temas.map((t) => `
        <article class="tema${t.habilitado ? " on" : ""}">
          <div class="fila"><span class="num">${esc(String(t.orden).padStart(2, "0"))}</span><span class="nota">${esc(t.unidad)}</span></div>
          <h3>${esc(t.titulo)}</h3>
          <div class="meta">${cuenta(mats, t.id)} materiales · ${cuenta(ejs, t.id)} ejercicios${t.fecha_clase ? " · Clase " + esc(dia(t.fecha_clase)) : ""}</div>
          <div class="meta">Último cambio: ${esc(nombreDe(t.actualizado_por))}, ${esc(fecha(t.actualizado_en))}</div>
          <div class="pie"><label class="switch"><input type="checkbox" data-hab="${esc(t.id)}"${t.habilitado ? " checked" : ""}><i></i>${t.habilitado ? "Habilitado" : "Oculto"}</label>
            <span class="espacio"></span><button class="btn chico" data-edit="${esc(t.id)}">Editar</button></div>
        </article>`).join("")}</div>`;
    $("nuevo").onclick = () => editar("temas", null, { orden: estado.temas.length, habilitado: false });
    main.onclick = (e) => {
      const b = e.target.closest("[data-edit]");
      if (b) editar("temas", estado.temas.find((t) => t.id === b.dataset.edit));
    };
    main.onchange = async (e) => {
      const id = e.target.dataset?.hab;
      if (!id) return;
      const { error } = await sb.from("temas").update({ habilitado: e.target.checked }).eq("id", id);
      if (error) { e.target.checked = !e.target.checked; return aviso(errorDe(error), true); }
      aviso(e.target.checked ? "Tema habilitado para los alumnos." : "Tema oculto.");
      mostrar("temas");
    };
  }

  const filtro = { tema: "", texto: "" };
  async function vistaTabla(main, nombre) {
    const T = TABLAS[nombre];
    if (!estado.temas.length) await cargarTemas();
    let q = sb.from(nombre).select("*");
    for (const [k, asc] of T.orden) q = q.order(k, { ascending: asc });
    const { data, error } = await q;
    if (error) throw error;
    main.innerHTML = `<div class="encabezado"><div><h2>${esc(T.titulo)}</h2><p class="nota">${esc(T.ayuda)}</p></div>
      <span class="espacio"></span><button class="btn pri" id="nuevo">Agregar</button></div>
      <div class="filtros">
        ${T.porTema ? `<div><label for="ft">Tema</label><select id="ft"><option value="">Todos los temas</option>${estado.temas.map((t) => `<option value="${esc(t.id)}"${t.id === filtro.tema ? " selected" : ""}>${esc(t.unidad)} · ${esc(t.titulo)}</option>`).join("")}</select></div>` : ""}
        <div><label for="fb">Buscar</label><input id="fb" type="search" value="${esc(filtro.texto)}" placeholder="Escribí para filtrar"></div>
      </div><div id="tabla"></div>`;
    const cols = T.lista || T.campos.map((c) => c.k);
    const etiqueta = (k) => (T.campos.find((c) => c.k === k)?.l || { autor: "Autor", creado_en: "Fecha" }[k] || k).replace(/ \(.*\)$/, "");
    const dibujar = () => {
      const txt = filtro.texto.toLowerCase();
      const filas = data.filter((r) => (!filtro.tema || r.tema_id === filtro.tema) && (!txt || JSON.stringify(r).toLowerCase().includes(txt)));
      $("tabla").innerHTML = filas.length ? `<div class="scroll"><table><thead><tr>${cols.map((k) => `<th>${esc(etiqueta(k))}</th>`).join("")}<th>Último cambio</th><th></th></tr></thead><tbody>
        ${filas.map((r) => `<tr>${cols.map((k) => `<td>${valorCelda(nombre, k, r[k])}</td>`).join("")}
          <td class="nota">${r.actualizado_en ? esc(nombreDe(r.actualizado_por)) + "<br>" + esc(fecha(r.actualizado_en)) : ""}</td>
          <td class="acciones"><button class="btn chico" data-edit="${esc(r[T.pk])}">Editar</button></td></tr>`).join("")}
        </tbody></table></div><p class="nota">${filas.length} de ${data.length}</p>` : `<div class="vacio">No hay registros con ese filtro.</div>`;
    };
    dibujar();
    if ($("ft")) $("ft").onchange = (e) => { filtro.tema = e.target.value; dibujar(); };
    $("fb").oninput = (e) => { filtro.texto = e.target.value; dibujar(); };
    $("nuevo").onclick = () => editar(nombre, null, { tema_id: filtro.tema || null, visible: true });
    main.onclick = (e) => {
      const b = e.target.closest("[data-edit]");
      if (b) editar(nombre, data.find((r) => String(r[T.pk]) === b.dataset.edit));
    };
    main.onchange = null;
  }

  async function vistaHistorial(main) {
    await cargarPerfiles();
    const { data, error } = await sb.from("historial").select("*").order("fecha", { ascending: false }).limit(300);
    if (error) throw error;
    const nombresTabla = { temas: "Tema", materiales: "Material", ejercicios: "Ejercicio", referencias_rt54: "RT 54", notas_internas: "Nota interna", padron: "Padrón", perfiles: "Docente" };
    const ignorar = new Set(["actualizado_en", "actualizado_por", "id", "creado_en", "cargado_en"]);
    const describir = (h) => {
      const f = h.despues || h.antes || {};
      return f.titulo || f.nombre || f.texto?.slice(0, 60) || (f.parrafos ? "Párr. " + f.parrafos : "") || f.registro || f.email || h.fila_id;
    };
    const cambios = (h) => {
      if (h.accion !== "cambio") return "";
      const a = h.antes || {}, b = h.despues || {};
      const ks = Object.keys(b).filter((k) => !ignorar.has(k) && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      const v = (x) => (x === true ? "Sí" : x === false ? "No" : x === null || x === "" ? "vacío" : String(x));
      return `<ul class="cambios">${ks.map((k) => `<li><strong>${esc(k)}</strong>: <del>${esc(v(a[k]))}</del> → <ins>${esc(v(b[k]))}</ins></li>`).join("")}</ul>`;
    };
    const quienes = [...new Set(data.map((h) => h.usuario || ""))];
    main.innerHTML = `<div class="encabezado"><div><h2>Historial de cambios</h2>
      <p class="nota">Cada alta, cambio o baja queda registrada automáticamente con quién la hizo. Se muestran los últimos 300 movimientos.</p></div></div>
      <div class="filtros">
        <div><label for="hq">Docente</label><select id="hq"><option value="">Todos</option>${quienes.map((u) => `<option value="${esc(u)}">${esc(nombreDe(u || null))}</option>`).join("")}</select></div>
        <div><label for="ht">Sección</label><select id="ht"><option value="">Todas</option>${Object.entries(nombresTabla).map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></div>
      </div><div id="hl"></div>`;
    const acc = { alta: "Agregó", cambio: "Modificó", baja: "Eliminó" };
    const dibujar = () => {
      const u = $("hq").value, t = $("ht").value;
      const filas = data.filter((h) => (!u || (h.usuario || "") === u) && (!t || h.tabla === t));
      $("hl").innerHTML = filas.length ? `<div class="scroll"><table><thead><tr><th>Fecha</th><th>Docente</th><th>Acción</th><th>Qué</th></tr></thead><tbody>
        ${filas.map((h) => `<tr><td class="nota">${esc(fecha(h.fecha))}</td><td>${esc(nombreDe(h.usuario))}</td>
          <td>${acc[h.accion]} <span class="chip">${esc(nombresTabla[h.tabla] || h.tabla)}</span></td>
          <td>${esc(describir(h))}${cambios(h)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="vacio">Sin movimientos.</div>`;
    };
    dibujar();
    $("hq").onchange = $("ht").onchange = dibujar;
    main.onclick = main.onchange = null;
  }

  async function vistaPadron(main) {
    const { data, error } = await sb.from("padron").select("*").order("cuatrimestre", { ascending: false }).order("registro");
    if (error) throw error;
    const porCuat = {};
    for (const r of data) (porCuat[r.cuatrimestre] ||= { total: 0, activos: 0 }), porCuat[r.cuatrimestre].total++, r.activo && porCuat[r.cuatrimestre].activos++;
    main.innerHTML = `<div class="encabezado"><div><h2>Padrón de alumnos</h2>
      <p class="nota">Solo los números de registro cargados acá pueden ingresar al hub. No se guardan nombres.</p></div></div>
      <div class="tarjeta" style="margin-bottom:18px"><h3>Cargar números de registro</h3>
        <p class="nota">Pegá los números, uno por línea o separados por comas. Los que ya existan se reactivan.</p>
        <div class="campo"><label for="pc">Cuatrimestre</label><input id="pc" type="text" placeholder="2027-1C"></div>
        <div class="campo"><label for="pl">Números de registro</label><textarea id="pl" placeholder="912345&#10;912346"></textarea></div>
        <div class="fila"><button class="btn pri" id="pg">Cargar</button><span id="pn" class="nota"></span></div></div>
      <h3 style="margin-bottom:10px">Cuatrimestres cargados</h3>
      ${Object.keys(porCuat).length ? `<div class="scroll"><table><thead><tr><th>Cuatrimestre</th><th>Registros</th><th>Activos</th><th></th></tr></thead><tbody>
        ${Object.entries(porCuat).map(([c, n]) => `<tr><td>${esc(c)}</td><td>${n.total}</td><td>${n.activos}</td>
          <td class="acciones"><button class="btn chico" data-off="${esc(c)}">Desactivar todos</button></td></tr>`).join("")}</tbody></table></div>`
        : `<div class="vacio">Todavía no hay números cargados.</div>`}`;
    $("pl").oninput = () => {
      const n = new Set($("pl").value.split(/[\s,;]+/).map((x) => x.replace(/\D/g, "")).filter(Boolean)).size;
      $("pn").textContent = n ? `${n} números detectados` : "";
    };
    $("pg").onclick = async () => {
      const c = $("pc").value.trim();
      const regs = [...new Set($("pl").value.split(/[\s,;]+/).map((x) => x.replace(/\D/g, "")).filter(Boolean))];
      if (!c || !regs.length) return aviso("Completá el cuatrimestre y al menos un número.", true);
      const { error } = await sb.from("padron").upsert(regs.map((r) => ({ registro: r, cuatrimestre: c, activo: true })));
      if (error) return aviso(errorDe(error), true);
      aviso(`${regs.length} números cargados.`);
      mostrar("padron");
    };
    main.onclick = async (e) => {
      const b = e.target.closest("[data-off]");
      if (!b) return;
      if (!(await confirmar(`¿Desactivar todos los registros de ${b.dataset.off}? No podrán ingresar al hub.`))) return;
      const { error } = await sb.from("padron").update({ activo: false }).eq("cuatrimestre", b.dataset.off);
      if (error) return aviso(errorDe(error), true);
      mostrar("padron");
    };
    main.onchange = null;
  }

  async function vistaDocentes(main) {
    await cargarPerfiles();
    const lista = Object.values(estado.perfiles).filter((p) => !p.eliminado_en).sort((a, b) => (a.nombre || "").localeCompare(b.nombre || ""));
    main.innerHTML = `<div class="encabezado"><div><h2>Docentes</h2>
      <p class="nota">Al agregar un docente se genera una contraseña temporal para pasársela. La primera vez que entre, el panel le pide que elija la suya. "Activo" suspende el acceso sin borrar al docente; "Eliminar" borra su usuario pero conserva su nombre en el historial.</p></div></div>
      <form class="tarjeta" id="alta" style="margin-bottom:18px"><h3 style="margin-bottom:12px">Agregar docente</h3>
        <div class="filtros" style="margin-bottom:8px">
          <div><label for="an">Nombre</label><input id="an" type="text" required></div>
          <div><label for="am">Mail</label><input id="am" type="email" required></div>
          <div><label for="ar">Rol</label><select id="ar"><option value="docente">Docente</option><option value="admin">Administrador</option></select></div>
        </div><button class="btn pri" type="submit" id="ab">Crear usuario</button></form>
      <div class="scroll"><table><thead><tr><th>Nombre</th><th>Mail</th><th>Rol</th><th>Activo</th><th></th></tr></thead><tbody>
      ${lista.map((p) => `<tr data-id="${esc(p.id)}">
        <td><input type="text" data-k="nombre" value="${esc(p.nombre)}" aria-label="Nombre"></td>
        <td>${esc(p.email)}</td>
        <td><select data-k="rol" aria-label="Rol"${p.id === estado.perfil.id ? " disabled" : ""}><option value="docente"${p.rol === "docente" ? " selected" : ""}>Docente</option><option value="admin"${p.rol === "admin" ? " selected" : ""}>Administrador</option></select></td>
        <td><label class="switch"><input type="checkbox" data-k="activo"${p.activo ? " checked" : ""}${p.id === estado.perfil.id ? " disabled" : ""}><i></i></label></td>
        <td class="acciones"><button class="btn chico" data-reset="${esc(p.id)}">Restablecer contraseña</button>
          ${p.id === estado.perfil.id ? "" : `<button class="btn chico peligro" data-del="${esc(p.id)}">Eliminar</button>`}</td></tr>`).join("")}
      </tbody></table></div>`;
    $("alta").onsubmit = async (e) => {
      e.preventDefault();
      $("ab").disabled = true;
      const r = await funcionDocentes({ accion: "crear", email: $("am").value.trim(), nombre: $("an").value.trim(), rol: $("ar").value });
      $("ab").disabled = false;
      if (r) { mostrarClave(r, true); mostrar("docentes"); }
    };
    main.onclick = async (e) => {
      const del = e.target.closest("[data-del]");
      if (del) {
        const p = estado.perfiles[del.dataset.del];
        if (!(await confirmar(`¿Eliminar a ${p.nombre || p.email}? No va a poder ingresar más. Sus cambios siguen en el historial con su nombre.`))) return;
        const r = await funcionDocentes({ accion: "eliminar", id: p.id });
        if (r) { aviso("Docente eliminado."); mostrar("docentes"); }
        return;
      }
      const b = e.target.closest("[data-reset]");
      if (!b) return;
      const p = estado.perfiles[b.dataset.reset];
      if (!(await confirmar(`¿Generar una contraseña temporal nueva para ${p.email}? La actual deja de funcionar.`))) return;
      const r = await funcionDocentes({ accion: "restablecer", id: p.id });
      if (r) mostrarClave(r, false);
    };
    main.onchange = async (e) => {
      const k = e.target.dataset?.k, id = e.target.closest("tr")?.dataset.id;
      if (!k || !id) return;
      const v = e.target.type === "checkbox" ? e.target.checked : e.target.value.trim();
      const { error } = await sb.from("perfiles").update({ [k]: v }).eq("id", id);
      if (error) return aviso(errorDe(error), true);
      aviso("Guardado.");
      estado.perfiles[id][k] = v;
    };
  }

  async function funcionDocentes(cuerpo) {
    const { data, error } = await sb.functions.invoke("funcion_docentes", { body: cuerpo });
    if (error) {
      let m = error.message;
      try { m = (await error.context.json()).error || m; } catch {}
      if (/Failed to send|fetch/i.test(m)) m = "No se pudo contactar la función 'funcion_docentes'. ¿Está instalada en Supabase?";
      aviso(m, true);
      return null;
    }
    return data;
  }

  function mostrarClave(r, nuevo) {
    const d = $("dialogo"), f = $("dialogo-form");
    const texto = `Usuario: ${r.email}\nContraseña temporal: ${r.clave}\nIngreso: ${location.origin + location.pathname}`;
    f.innerHTML = `<h3>${nuevo ? "Docente creado" : "Contraseña restablecida"}</h3>
      <p>Pasale estos datos. Al entrar, el panel le va a pedir que elija su propia contraseña. Esta pantalla no se vuelve a mostrar.</p>
      <div class="tarjeta" style="background:var(--tarjeta);font-size:17px"><div>Usuario: <strong>${esc(r.email)}</strong></div>
        <div>Contraseña temporal: <strong style="font-family:monospace;font-size:19px">${esc(r.clave)}</strong></div></div>
      <div class="fila" style="margin-top:16px"><button class="btn" type="button" id="copiar">Copiar datos</button><span class="espacio"></span><button class="btn pri" value="ok">Listo</button></div>`;
    $("copiar").onclick = async () => {
      try { await navigator.clipboard.writeText(texto); aviso("Copiado."); } catch { aviso("No se pudo copiar: seleccioná el texto a mano.", true); }
    };
    d.onclose = null;
    d.showModal();
  }

  // ---------- Sesión ----------
  function ver(vista) {
    for (const v of ["vista-login", "vista-clave", "vista-panel", "vista-sin-permiso"]) $(v).hidden = v !== vista;
    $("sesion").hidden = !(vista === "vista-panel" || vista === "vista-sin-permiso");
  }

  async function entrar(session) {
    if (!session) { estado.perfil = null; return ver("vista-login"); }
    const { data: perfil } = await sb.from("perfiles").select("*").eq("id", session.user.id).maybeSingle();
    $("quien").textContent = perfil?.nombre || session.user.email;
    if (!perfil || !perfil.activo) return ver("vista-sin-permiso");
    if (session.user.user_metadata?.debe_cambiar_clave) { $("cancelar-clave").hidden = true; return ver("vista-clave"); }
    estado.perfil = perfil;
    await Promise.all([cargarPerfiles(), cargarTemas()]);
    ver("vista-panel");
    const pedida = location.hash.slice(1);
    const valida = SECCIONES.find((s) => s[0] === pedida && (!s[2] || perfil.rol === "admin"));
    mostrar(valida ? pedida : "temas");
  }

  $("form-login").onsubmit = async (e) => {
    e.preventDefault();
    const err = $("login-error");
    err.hidden = true;
    const { error } = await sb.auth.signInWithPassword({ email: $("email").value.trim(), password: $("clave").value });
    if (error) { err.textContent = /invalid/i.test(error.message) ? "Mail o contraseña incorrectos." : error.message; err.hidden = false; }
  };
  $("olvide").onclick = async () => {
    const email = $("email").value.trim();
    if (!email) return aviso("Escribí tu mail y volvé a tocar el botón.", true);
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    aviso(error ? errorDe(error) : "Te enviamos un mail para elegir una contraseña nueva.", !!error);
  };
  $("form-clave").onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: $("clave-nueva").value, data: { debe_cambiar_clave: false } });
    if (error) return aviso(errorDe(error), true);
    aviso("Contraseña actualizada.");
    entrar((await sb.auth.getSession()).data.session);
  };
  $("salir").onclick = () => sb.auth.signOut();
  $("cambiar-clave").onclick = () => { $("clave-nueva").value = ""; $("cancelar-clave").hidden = false; ver("vista-clave"); $("sesion").hidden = false; $("clave-nueva").focus(); };
  $("cancelar-clave").onclick = () => { ver("vista-panel"); };
  $("pestanas").onclick = (e) => { const b = e.target.closest("[data-s]"); if (b) mostrar(b.dataset.s); };

  sb.auth.onAuthStateChange((evento, session) => {
    if (evento === "PASSWORD_RECOVERY") { $("cancelar-clave").hidden = true; return ver("vista-clave"); }
    if (evento === "SIGNED_IN" && estado.perfil && session?.user.id === estado.perfil.id) return; // misma sesión: no recargar
    if (evento === "SIGNED_IN" || evento === "SIGNED_OUT" || evento === "INITIAL_SESSION") setTimeout(() => entrar(session), 0);
  });
}
