"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { fechaLocalHoy } from "@/lib/fechaLocal";
import { generarPdfPlanSemanal } from "@/lib/pdf/planSemanal";
import { jornalesDeshierbeDia, sumarDiasISO } from "@/lib/manoObra/planDeshierbe";

type Area = "MAQUINARIA" | "MANO_OBRA";
const DIA_KEYS = ["lun", "mar", "mie", "jue", "vie", "sab", "dom"] as const;
const DIA_NOMBRES = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

const ACTIVIDADES: Record<Area, string[]> = {
  MAQUINARIA: ["Cultivadora", "Preparación de terreno", "Limpieza", "Movimiento", "Varios"],
  MANO_OBRA: ["Plantación", "Deshierbe", "Movimiento de guías", "Descole", "Preparación de terreno", "Riego", "Varios"],
};
const TITULO: Record<Area, { nombre: string; unidad: string }> = {
  MAQUINARIA: { nombre: "Maquinaria", unidad: "equipos por día" },
  MANO_OBRA: { nombre: "Mano de obra", unidad: "personas por día" },
};

type Cuadro = { id: string; nombre: string; campoId: string; campo: string; ha: number; fecha: string | null };
type Linea = {
  id: string;
  semana: string;
  area: Area;
  actividad: string;
  cuadro_id: string | null;
  detalle: string | null;
  notas: string | null;
  lun: number; mar: number; mie: number; jue: number; vie: number; sab: number; dom: number;
};

function lunesDe(iso: string) {
  const d = new Date(iso + "T12:00:00");
  d.setDate(d.getDate() + (d.getDay() === 0 ? -6 : 1 - d.getDay()));
  return d.toISOString().slice(0, 10);
}
// En la junta del viernes se planea la semana que entra
function semanaPorDefecto() {
  const hoy = fechaLocalHoy();
  const dow = new Date(hoy + "T12:00:00").getDay();
  const lunes = lunesDe(hoy);
  return dow === 5 || dow === 6 || dow === 0 ? sumarDiasISO(lunes, 7) : lunes;
}
const natural = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

export default function PlanSemanalPage() {
  const supabase = createClient();
  const [ciclos, setCiclos] = useState<{ id: string; clave: string }[]>([]);
  const [cicloId, setCicloId] = useState("");
  const [campos, setCampos] = useState<{ id: string; nombre: string }[]>([]);
  const [campoId, setCampoId] = useState("");
  const [semana, setSemana] = useState(semanaPorDefecto());
  const [cuadros, setCuadros] = useState<Cuadro[]>([]);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [add, setAdd] = useState<Record<Area, { actividad: string; cuadro: string; detalle: string }>>({
    MAQUINARIA: { actividad: ACTIVIDADES.MAQUINARIA[0], cuadro: "", detalle: "" },
    MANO_OBRA: { actividad: ACTIVIDADES.MANO_OBRA[0], cuadro: "", detalle: "" },
  });
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  const dias = useMemo(() => Array.from({ length: 7 }, (_, i) => sumarDiasISO(semana, i)), [semana]);

  useEffect(() => {
    supabase
      .from("ciclos")
      .select("id, clave")
      .order("clave", { ascending: false })
      .then(({ data }) => {
        setCiclos(data ?? []);
        const pref = (data ?? []).find((c: any) => c.clave === "2027-1") ?? (data ?? [])[0];
        if (pref) setCicloId(pref.id);
      });
    supabase
      .from("campos")
      .select("id, nombre")
      .eq("activo", true)
      .order("nombre")
      .then(({ data }) => setCampos(data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function cargarCuadros() {
    if (!cicloId) return;
    const { data, error } = await supabase
      .from("cuadro_ciclo")
      .select("hectareas, fecha_planeada, fecha_real, cuadros(id, nombre, campo_id, campos(nombre)), variedades(cultivos(nombre))")
      .eq("ciclo_id", cicloId);
    if (error) return setError(error.message);
    const m = new Map<string, Cuadro>();
    for (const r of (data ?? []) as any[]) {
      if (!r.cuadros?.id || r.variedades?.cultivos?.nombre === "Solarizado") continue;
      const fecha = r.fecha_real ?? r.fecha_planeada ?? null;
      const prev = m.get(r.cuadros.id);
      if (prev) {
        prev.ha += Number(r.hectareas ?? 0);
        if (fecha && (!prev.fecha || fecha < prev.fecha)) prev.fecha = fecha;
      } else
        m.set(r.cuadros.id, {
          id: r.cuadros.id,
          nombre: r.cuadros.nombre,
          campoId: r.cuadros.campo_id,
          campo: r.cuadros.campos?.nombre ?? "",
          ha: Number(r.hectareas ?? 0),
          fecha,
        });
    }
    setCuadros(Array.from(m.values()).sort((a, b) => natural(a.campo, b.campo) || natural(a.nombre, b.nombre)));
  }

  async function cargarLineas() {
    if (!cicloId) return;
    setCargando(true);
    const { data, error } = await supabase.from("plan_semanal_lineas").select("*").eq("semana", semana).eq("ciclo_id", cicloId).order("created_at");
    if (error) setError(error.message);
    setLineas(((data ?? []) as any[]).map(normalizar));
    setCargando(false);
  }
  const normalizar = (l: any): Linea => ({ ...l, lun: +l.lun, mar: +l.mar, mie: +l.mie, jue: +l.jue, vie: +l.vie, sab: +l.sab, dom: +l.dom });

  useEffect(() => {
    cargarCuadros();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cicloId]);
  useEffect(() => {
    cargarLineas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cicloId, semana]);

  const cuadroPorId = useMemo(() => new Map(cuadros.map((c) => [c.id, c])), [cuadros]);
  const cuadrosVisibles = useMemo(() => cuadros.filter((c) => !campoId || c.campoId === campoId), [cuadros, campoId]);
  const nombreCampo = campos.find((c) => c.id === campoId)?.nombre ?? "Todos los campos";

  const lineasVisibles = useMemo(
    () => lineas.filter((l) => !campoId || !l.cuadro_id || cuadroPorId.get(l.cuadro_id)?.campoId === campoId),
    [lineas, campoId, cuadroPorId]
  );
  function ordenadas(area: Area) {
    const acts = ACTIVIDADES[area];
    return lineasVisibles
      .filter((l) => l.area === area)
      .sort((a, b) => {
        const ia = acts.indexOf(a.actividad);
        const ib = acts.indexOf(b.actividad);
        if (ia !== ib) return ia - ib;
        const ca = a.cuadro_id ? cuadroPorId.get(a.cuadro_id) : null;
        const cb = b.cuadro_id ? cuadroPorId.get(b.cuadro_id) : null;
        return natural(ca ? `${ca.campo} ${ca.nombre}` : "", cb ? `${cb.campo} ${cb.nombre}` : "");
      });
  }

  // ---------- edición ----------
  function cambiar(id: string, campo: keyof Linea, valor: any) {
    setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, [campo]: valor } : l)));
  }
  async function guardar(id: string) {
    const l = lineas.find((x) => x.id === id);
    if (!l) return;
    const { error } = await supabase
      .from("plan_semanal_lineas")
      .update({ lun: l.lun, mar: l.mar, mie: l.mie, jue: l.jue, vie: l.vie, sab: l.sab, dom: l.dom, notas: l.notas || null, detalle: l.detalle || null })
      .eq("id", id);
    if (error) setError(error.message);
  }
  async function quitar(l: Linea) {
    const { error } = await supabase.from("plan_semanal_lineas").delete().eq("id", l.id);
    if (error) return setError(error.message);
    setLineas((ls) => ls.filter((x) => x.id !== l.id));
  }

  async function agregar(area: Area) {
    setError(null);
    setMensaje(null);
    const f = add[area];
    if (f.actividad === "Varios" && !f.detalle.trim()) return setError("En “Varios” escribe qué se va a hacer.");
    let ids: (string | null)[];
    if (f.cuadro === "__todos") {
      ids = cuadrosVisibles.map((c) => c.id);
      if (ids.length === 0) return setError("No hay cuadros en este campo para el ciclo.");
      if (ids.length > 12 && !confirm(`Se agregarán ${ids.length} líneas (una por cuadro). ¿Continuar?`)) return;
    } else ids = [f.cuadro || null];
    if (f.cuadro === "" && f.actividad !== "Varios") return setError("Elige el cuadro (o “Todos los cuadros”).");
    const filas = ids.map((cuadro_id) => ({
      semana,
      ciclo_id: cicloId,
      area,
      actividad: f.actividad,
      cuadro_id,
      detalle: f.detalle.trim() || null,
    }));
    const { data, error } = await supabase.from("plan_semanal_lineas").insert(filas).select("*");
    if (error) return setError(error.message);
    setLineas((ls) => [...ls, ...((data ?? []) as any[]).map(normalizar)]);
    setAdd({ ...add, [area]: { ...f, detalle: "" } });
  }

  async function copiarSemanaAnterior() {
    setError(null);
    setMensaje(null);
    const ant = sumarDiasISO(semana, -7);
    const { data, error } = await supabase.from("plan_semanal_lineas").select("*").eq("semana", ant).eq("ciclo_id", cicloId);
    if (error) return setError(error.message);
    if (!data || data.length === 0) return setError(`No hay plan en la semana anterior (${fechaCorta(ant)}).`);
    if (lineas.length > 0 && !confirm(`Ya hay ${lineas.length} líneas en esta semana. Se agregarán ${data.length} más de la semana anterior. ¿Continuar?`)) return;
    const filas = (data as any[]).map(({ id, created_at, ...resto }) => ({ ...resto, semana }));
    const { error: e2 } = await supabase.from("plan_semanal_lineas").insert(filas);
    if (e2) return setError(e2.message);
    setMensaje(`Se copiaron ${filas.length} líneas de la semana anterior. Ajusta lo que cambie.`);
    cargarLineas();
  }

  // Trae la gente de deshierbe que sale de la regla automática (6 días, 1 persona por ha, deshierbe fuerte a los 30 días)
  async function sugerirDeshierbe() {
    setError(null);
    setMensaje(null);
    const filas: any[] = [];
    const actualizar: { id: string; vals: any }[] = [];
    for (const c of cuadrosVisibles) {
      if (!c.fecha) continue;
      const por = dias.map((d) => jornalesDeshierbeDia(c.ha, c.fecha!, d).total);
      if (por.every((x) => x === 0)) continue;
      const vals = Object.fromEntries(DIA_KEYS.map((k, i) => [k, por[i]]));
      const existente = lineas.find((l) => l.area === "MANO_OBRA" && l.actividad === "Deshierbe" && l.cuadro_id === c.id);
      if (existente) actualizar.push({ id: existente.id, vals });
      else filas.push({ semana, ciclo_id: cicloId, area: "MANO_OBRA", actividad: "Deshierbe", cuadro_id: c.id, ...vals });
    }
    if (filas.length + actualizar.length === 0) return setMensaje("Ningún cuadro tiene deshierbe programado esta semana según la regla automática.");
    if (actualizar.length > 0 && !confirm(`Se reemplazarán las cantidades de ${actualizar.length} líneas de Deshierbe que ya tenías. ¿Continuar?`)) return;
    if (filas.length) {
      const { error } = await supabase.from("plan_semanal_lineas").insert(filas);
      if (error) return setError(error.message);
    }
    for (const a of actualizar) {
      const { error } = await supabase.from("plan_semanal_lineas").update(a.vals).eq("id", a.id);
      if (error) return setError(error.message);
    }
    setMensaje(`Deshierbe sugerido: ${filas.length} líneas nuevas y ${actualizar.length} actualizadas. Ajusta lo que cambie.`);
    cargarLineas();
  }

  function descargarPdf() {
    const mapa = (area: Area) =>
      ordenadas(area).map((l) => {
        const c = l.cuadro_id ? cuadroPorId.get(l.cuadro_id) : null;
        return {
          actividad: l.actividad,
          campo: c?.campo ?? "",
          cuadro: c?.nombre ?? "",
          hectareas: c?.ha ?? null,
          detalle: l.detalle ?? "",
          dias: DIA_KEYS.map((k) => Number(l[k]) || 0),
          notas: l.notas ?? "",
        };
      });
    generarPdfPlanSemanal({
      ciclo: ciclos.find((c) => c.id === cicloId)?.clave ?? "",
      campo: nombreCampo,
      semana,
      dias,
      maquinaria: mapa("MAQUINARIA"),
      manoObra: mapa("MANO_OBRA"),
    });
  }

  const inp = "h-8 w-14 rounded border border-campo-200 px-1 text-center text-sm focus:border-campo-500 focus:outline-none";

  function tablaArea(area: Area) {
    const filas = ordenadas(area);
    const tot = DIA_KEYS.map((k) => filas.reduce((s, l) => s + (Number(l[k]) || 0), 0));
    const f = add[area];
    return (
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-campo-100 bg-campo-50 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-campo-800">{TITULO[area].nombre}</h2>
          <span className="text-xs text-campo-500">Cantidad de {TITULO[area].unidad}</span>
        </div>

        <div className="flex flex-wrap items-end gap-2 border-b border-campo-100 p-3">
          <label className="text-xs text-campo-600">
            Actividad
            <select className="input mt-1 !w-52" value={f.actividad} onChange={(e) => setAdd({ ...add, [area]: { ...f, actividad: e.target.value } })}>
              {ACTIVIDADES[area].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-campo-600">
            Cuadro
            <select className="input mt-1 !w-60" value={f.cuadro} onChange={(e) => setAdd({ ...add, [area]: { ...f, cuadro: e.target.value } })}>
              <option value="">{f.actividad === "Varios" ? "Sin cuadro (general)" : "— elegir —"}</option>
              <option value="__todos">Todos los cuadros{campoId ? " del campo" : ""}</option>
              {cuadrosVisibles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.campo} · {c.nombre} ({c.ha.toFixed(1)} ha)
                </option>
              ))}
            </select>
          </label>
          {f.actividad === "Varios" && (
            <label className="text-xs text-campo-600">
              ¿Qué se hace?
              <input className="input mt-1 !w-56" value={f.detalle} onChange={(e) => setAdd({ ...add, [area]: { ...f, detalle: e.target.value } })} placeholder="Ej. Reparar bordo" />
            </label>
          )}
          <button className="btn-primary !py-2" onClick={() => agregar(area)}>
            + Agregar
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-white text-left text-xs text-campo-500">
              <tr>
                <th className="px-3 py-2 font-medium">Actividad</th>
                <th className="px-2 py-2 font-medium">Cuadro</th>
                {dias.map((d, i) => (
                  <th key={d} className="px-1 py-2 text-center font-medium">
                    {DIA_NOMBRES[i]}
                    <br />
                    <span className="font-normal text-campo-400">{fechaCorta(d)}</span>
                  </th>
                ))}
                <th className="px-2 py-2 font-medium">Notas</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filas.map((l) => {
                const c = l.cuadro_id ? cuadroPorId.get(l.cuadro_id) : null;
                return (
                  <tr key={l.id} className="border-t border-campo-50">
                    <td className="px-3 py-1.5 font-medium text-campo-900">
                      {l.actividad}
                      {l.actividad === "Varios" && (
                        <input className="mt-1 block w-40 rounded border border-campo-200 px-1.5 py-0.5 text-xs font-normal" value={l.detalle ?? ""} placeholder="¿Qué?" onChange={(e) => cambiar(l.id, "detalle", e.target.value)} onBlur={() => guardar(l.id)} />
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-campo-700">
                      {c ? (
                        <>
                          {c.campo} · {c.nombre} <span className="text-xs text-campo-400">{c.ha.toFixed(1)} ha</span>
                        </>
                      ) : (
                        <span className="text-campo-400">General</span>
                      )}
                    </td>
                    {DIA_KEYS.map((k, i) => (
                      <td key={k} className={`px-1 py-1.5 text-center ${i === 6 ? "bg-campo-50/60" : ""}`}>
                        <input
                          type="number"
                          min={0}
                          step="0.5"
                          className={inp}
                          value={l[k] === 0 ? "" : l[k]}
                          placeholder="·"
                          onChange={(e) => cambiar(l.id, k, e.target.value === "" ? 0 : Number(e.target.value))}
                          onBlur={() => guardar(l.id)}
                        />
                      </td>
                    ))}
                    <td className="px-2 py-1.5">
                      <input className="w-40 rounded border border-campo-200 px-1.5 py-1 text-xs" value={l.notas ?? ""} onChange={(e) => cambiar(l.id, "notas", e.target.value)} onBlur={() => guardar(l.id)} />
                    </td>
                    <td className="px-2 text-right">
                      <button className="text-campo-300 hover:text-red-600" title="Quitar" onClick={() => quitar(l)}>
                        ✕
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filas.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-6 text-center text-campo-400">
                    Sin actividades planeadas. Agrega una arriba.
                  </td>
                </tr>
              )}
            </tbody>
            {filas.length > 0 && (
              <tfoot>
                <tr className="border-t border-campo-100 bg-campo-50 font-semibold text-campo-800">
                  <td className="px-3 py-2" colSpan={2}>
                    Total por día
                  </td>
                  {tot.map((t, i) => (
                    <td key={i} className="px-1 py-2 text-center">
                      {t ? (Number.isInteger(t) ? t : t.toFixed(1)) : "—"}
                    </td>
                  ))}
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <a href="/mano-obra" className="text-xs text-campo-500 hover:underline">
            ← Mano de obra
          </a>
          <h1 className="text-2xl font-semibold text-campo-900">Plan semanal</h1>
          <p className="text-sm text-campo-600">Se arma en la junta del viernes para la semana siguiente: qué maquinaria y cuánta gente va a cada cuadro, día por día.</p>
        </div>
        <button className="btn-primary" onClick={descargarPdf}>
          Descargar PDF del plan
        </button>
      </div>

      <div className="card flex flex-wrap items-end gap-3 p-3">
        <label className="text-xs text-campo-600">
          Ciclo
          <select className="input mt-1" value={cicloId} onChange={(e) => setCicloId(e.target.value)}>
            {ciclos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.clave}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-campo-600">
          Campo
          <select className="input mt-1" value={campoId} onChange={(e) => setCampoId(e.target.value)}>
            <option value="">Todos</option>
            {campos.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </select>
        </label>
        <div className="text-xs text-campo-600">
          Semana (lunes a domingo)
          <div className="mt-1 flex items-center gap-1">
            <button className="btn-secondary !px-2.5 !py-2" onClick={() => setSemana(sumarDiasISO(semana, -7))}>
              ‹
            </button>
            <input type="date" className="input !w-40" value={semana} onChange={(e) => e.target.value && setSemana(lunesDe(e.target.value))} />
            <button className="btn-secondary !px-2.5 !py-2" onClick={() => setSemana(sumarDiasISO(semana, 7))}>
              ›
            </button>
          </div>
        </div>
        <p className="pb-2 text-sm text-campo-700">
          {fechaCorta(dias[0])} al {fechaCorta(dias[6])}
        </p>
        <div className="ml-auto flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={copiarSemanaAnterior}>
            Copiar semana anterior
          </button>
          <button className="btn-secondary" onClick={sugerirDeshierbe} title="Llena la gente de deshierbe con la regla automática del Plan de deshierbe">
            Sugerir deshierbe
          </button>
        </div>
      </div>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {mensaje && <p className="rounded-md bg-campo-50 px-3 py-2 text-sm text-campo-700">{mensaje}</p>}
      {cargando && <p className="text-sm text-campo-400">Cargando…</p>}

      {tablaArea("MAQUINARIA")}
      {tablaArea("MANO_OBRA")}

      <p className="text-xs text-campo-500">Los cambios se guardan al salir de cada casilla. “Varios” sirve para cualquier otra labor que quieras anotar, con o sin cuadro.</p>
    </div>
  );
}
