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
  MAQUINARIA: ["Cultivadora", "Preparación de terreno", "Limpieza", "Movimiento", "Fumigación", "Varios"],
  MANO_OBRA: ["Plantación", "Deshierbe", "Movimiento de guías", "Descole", "Preparación de terreno", "Riego", "Varios"],
};
const CORTO: Record<string, string> = { "Preparación de terreno": "Prep. terreno", "Movimiento de guías": "Mov. guías" };
const corto = (a: string) => CORTO[a] ?? a;

// Colores: maquinaria en naranja, mano de obra en verde
const CHIP: Record<Area, string> = {
  MAQUINARIA: "bg-orange-100 text-orange-900 border-orange-300",
  MANO_OBRA: "bg-green-100 text-green-900 border-green-300",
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
const cant = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const mismaLinea = (l: Linea, area: Area, actividad: string, cuadroId: string | null, detalle: string) =>
  l.area === area && l.actividad === actividad && (l.cuadro_id ?? null) === cuadroId && (actividad !== "Varios" || (l.detalle ?? "").trim().toLowerCase() === detalle.trim().toLowerCase());
const vacia = (l: Linea) => DIA_KEYS.every((k) => !(Number(l[k]) > 0));

export default function PlanSemanalPage() {
  const supabase = createClient();
  const [ciclos, setCiclos] = useState<{ id: string; clave: string }[]>([]);
  const [cicloId, setCicloId] = useState("");
  const [campos, setCampos] = useState<{ id: string; nombre: string }[]>([]);
  const [campoId, setCampoId] = useState("");
  const [semana, setSemana] = useState(semanaPorDefecto());
  const [cuadros, setCuadros] = useState<Cuadro[]>([]);
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [soloConPlan, setSoloConPlan] = useState(false);
  const [celda, setCelda] = useState<{ cuadroId: string | null; dia: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  const dias = useMemo(() => Array.from({ length: 7 }, (_, i) => sumarDiasISO(semana, i)), [semana]);
  const normalizar = (l: any): Linea => ({ ...l, lun: +l.lun, mar: +l.mar, mie: +l.mie, jue: +l.jue, vie: +l.vie, sab: +l.sab, dom: +l.dom });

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

  function itemsDe(cuadroId: string | null, dia: number) {
    return lineas
      .filter((l) => (l.cuadro_id ?? null) === cuadroId && Number(l[DIA_KEYS[dia]]) > 0)
      .sort((a, b) => (a.area === b.area ? ACTIVIDADES[a.area].indexOf(a.actividad) - ACTIVIDADES[b.area].indexOf(b.actividad) : a.area === "MAQUINARIA" ? -1 : 1));
  }
  const tieneAlgo = (cuadroId: string | null) => lineas.some((l) => (l.cuadro_id ?? null) === cuadroId && !vacia(l));
  const hayGeneral = lineas.some((l) => !l.cuadro_id && !vacia(l));

  const filas = useMemo(() => {
    const base = cuadrosVisibles.filter((c) => !soloConPlan || tieneAlgo(c.id));
    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cuadrosVisibles, soloConPlan, lineas]);

  const totales = (area: Area) =>
    DIA_KEYS.map((k) =>
      lineas
        .filter((l) => l.area === area && (!l.cuadro_id || !campoId || cuadroPorId.get(l.cuadro_id)?.campoId === campoId))
        .reduce((s, l) => s + (Number(l[k]) || 0), 0)
    );

  // ---------- edición ----------
  async function guardarValores(l: Linea) {
    if (vacia(l) && !l.notas) {
      const { error } = await supabase.from("plan_semanal_lineas").delete().eq("id", l.id);
      if (error) return setError(error.message);
      setLineas((ls) => ls.filter((x) => x.id !== l.id));
      return;
    }
    const { error } = await supabase
      .from("plan_semanal_lineas")
      .update({ lun: l.lun, mar: l.mar, mie: l.mie, jue: l.jue, vie: l.vie, sab: l.sab, dom: l.dom, notas: l.notas || null })
      .eq("id", l.id);
    if (error) return setError(error.message);
    setLineas((ls) => ls.map((x) => (x.id === l.id ? l : x)));
  }

  // Agrega (o actualiza) una actividad en un cuadro para varios días de una vez
  async function aplicar(p: { area: Area; actividad: string; detalle: string; cuadroId: string | null; cantidad: number; dias: number[]; nota: string }) {
    setError(null);
    const existente = lineas.find((l) => mismaLinea(l, p.area, p.actividad, p.cuadroId, p.detalle));
    if (existente) {
      const nuevo: Linea = { ...existente, notas: p.nota || existente.notas };
      p.dias.forEach((d) => ((nuevo as any)[DIA_KEYS[d]] = p.cantidad));
      await guardarValores(nuevo);
    } else {
      const vals = Object.fromEntries(DIA_KEYS.map((k, i) => [k, p.dias.includes(i) ? p.cantidad : 0]));
      const { data, error } = await supabase
        .from("plan_semanal_lineas")
        .insert({ semana, ciclo_id: cicloId, area: p.area, actividad: p.actividad, cuadro_id: p.cuadroId, detalle: p.actividad === "Varios" ? p.detalle.trim() : null, notas: p.nota || null, ...vals })
        .select("*")
        .single();
      if (error) return setError(error.message);
      setLineas((ls) => [...ls, normalizar(data)]);
    }
  }

  // Borra el plan de la semana para empezar de cero (si hay un campo elegido, solo lo de ese campo)
  async function borrarPlan() {
    setError(null);
    setMensaje(null);
    const objetivo = lineas.filter((l) => (campoId ? l.cuadro_id && cuadroPorId.get(l.cuadro_id)?.campoId === campoId : true));
    if (objetivo.length === 0) return setMensaje("No hay nada que borrar en esta semana.");
    const alcance = campoId ? `del campo ${nombreCampo}` : "de todos los campos";
    if (!confirm(`¿Borrar las ${objetivo.length} actividades del plan ${alcance} para la semana del ${fechaCorta(dias[0])} al ${fechaCorta(dias[6])}? No se puede deshacer.`)) return;
    const ids = objetivo.map((l) => l.id);
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await supabase.from("plan_semanal_lineas").delete().in("id", ids.slice(i, i + 100));
      if (error) return setError(error.message);
    }
    setLineas((ls) => ls.filter((l) => !ids.includes(l.id)));
    setMensaje("Plan borrado. Puedes empezar de cero.");
  }

  async function copiarSemanaAnterior() {
    setError(null);
    setMensaje(null);
    const ant = sumarDiasISO(semana, -7);
    const { data, error } = await supabase.from("plan_semanal_lineas").select("*").eq("semana", ant).eq("ciclo_id", cicloId);
    if (error) return setError(error.message);
    if (!data || data.length === 0) return setError(`No hay plan en la semana anterior (${fechaCorta(ant)}).`);
    if (lineas.length > 0 && !confirm(`Ya hay ${lineas.length} actividades en esta semana. Se agregarán ${data.length} más de la semana anterior. ¿Continuar?`)) return;
    const nuevas = (data as any[]).map(({ id, created_at, ...resto }) => ({ ...resto, semana }));
    const { error: e2 } = await supabase.from("plan_semanal_lineas").insert(nuevas);
    if (e2) return setError(e2.message);
    setMensaje(`Se copió el plan de la semana anterior (${nuevas.length} actividades). Ajusta lo que cambie.`);
    cargarLineas();
  }

  // Gente de deshierbe según la regla automática (6 días, 1 persona por ha, deshierbe fuerte a los 30 días)
  async function sugerirDeshierbe() {
    setError(null);
    setMensaje(null);
    const nuevas: any[] = [];
    const actualizar: Linea[] = [];
    for (const c of cuadrosVisibles) {
      if (!c.fecha) continue;
      const por = dias.map((d) => jornalesDeshierbeDia(c.ha, c.fecha!, d).total);
      if (por.every((x) => x === 0)) continue;
      const vals = Object.fromEntries(DIA_KEYS.map((k, i) => [k, por[i]]));
      const ex = lineas.find((l) => mismaLinea(l, "MANO_OBRA", "Deshierbe", c.id, ""));
      if (ex) actualizar.push({ ...ex, ...(vals as any) });
      else nuevas.push({ semana, ciclo_id: cicloId, area: "MANO_OBRA", actividad: "Deshierbe", cuadro_id: c.id, ...vals });
    }
    if (nuevas.length + actualizar.length === 0) return setMensaje("Ningún cuadro tiene deshierbe programado esta semana según la regla automática.");
    if (actualizar.length > 0 && !confirm(`Se reemplazarán las cantidades de Deshierbe en ${actualizar.length} cuadros que ya tenías. ¿Continuar?`)) return;
    if (nuevas.length) {
      const { error } = await supabase.from("plan_semanal_lineas").insert(nuevas);
      if (error) return setError(error.message);
    }
    for (const l of actualizar) await guardarValores(l);
    setMensaje(`Deshierbe sugerido en ${nuevas.length + actualizar.length} cuadros. Ajusta lo que cambie.`);
    cargarLineas();
  }

  function descargarPdf() {
    const filasPdf = [
      ...cuadrosVisibles.filter((c) => tieneAlgo(c.id)).map((c) => ({ etiqueta: `${c.nombre}`, campo: c.campo, ha: c.ha, cuadroId: c.id as string | null })),
      ...(hayGeneral ? [{ etiqueta: "General / Varios", campo: "", ha: 0, cuadroId: null as string | null }] : []),
    ].map((f) => ({
      cuadro: f.etiqueta,
      campo: f.campo,
      hectareas: f.ha || null,
      celdas: dias.map((_, d) =>
        itemsDe(f.cuadroId, d).map((l) => ({
          texto: `${l.actividad === "Varios" && l.detalle ? l.detalle : corto(l.actividad)} ${cant(Number(l[DIA_KEYS[d]]))}`,
          maquinaria: l.area === "MAQUINARIA",
        }))
      ),
    }));
    const notas = lineas
      .filter((l) => l.notas && (!l.cuadro_id || !campoId || cuadroPorId.get(l.cuadro_id)?.campoId === campoId))
      .map((l) => {
        const c = l.cuadro_id ? cuadroPorId.get(l.cuadro_id) : null;
        return `${c ? c.nombre : "General"} · ${l.actividad === "Varios" && l.detalle ? l.detalle : l.actividad}: ${l.notas}`;
      });
    generarPdfPlanSemanal({
      ciclo: ciclos.find((c) => c.id === cicloId)?.clave ?? "",
      campo: nombreCampo,
      dias,
      filas: filasPdf,
      totalGente: totales("MANO_OBRA"),
      totalEquipos: totales("MAQUINARIA"),
      notas,
    });
  }

  const tg = totales("MANO_OBRA");
  const te = totales("MAQUINARIA");

  function celdaUI(cuadroId: string | null, d: number) {
    const items = itemsDe(cuadroId, d);
    return (
      <td key={d} className={`border-l border-campo-100 p-0 align-top ${d === 6 ? "bg-campo-50/50" : ""}`}>
        <button className="block min-h-[3.25rem] w-full p-1 text-left hover:bg-campo-100/60" onClick={() => setCelda({ cuadroId, dia: d })}>
          <span className="flex flex-wrap gap-1">
            {items.map((l) => (
              <span key={l.id} className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] leading-tight ${CHIP[l.area]}`} title={l.notas ?? ""}>
                {l.actividad === "Varios" && l.detalle ? l.detalle : corto(l.actividad)}
                <b>{cant(Number(l[DIA_KEYS[d]]))}</b>
              </span>
            ))}
            {items.length === 0 && <span className="text-campo-200">+</span>}
          </span>
        </button>
      </td>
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
          <p className="text-sm text-campo-600">Junta del viernes: toca un día de un cuadro para ponerle maquinaria o gente.</p>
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
        <label className="flex items-center gap-2 pb-2 text-xs text-campo-600">
          <input type="checkbox" checked={soloConPlan} onChange={(e) => setSoloConPlan(e.target.checked)} />
          Solo cuadros con plan
        </label>
        <div className="ml-auto flex flex-wrap gap-2">
          <button className="btn-danger" onClick={borrarPlan} title="Borra todo el plan de esta semana para empezar de cero">
            Borrar plan
          </button>
          <button className="btn-secondary" onClick={copiarSemanaAnterior}>
            Copiar semana anterior
          </button>
          <button className="btn-secondary" onClick={sugerirDeshierbe} title="Llena la gente de deshierbe con la regla automática del Plan de deshierbe">
            Sugerir deshierbe
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 text-xs text-campo-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-5 rounded border border-green-300 bg-green-100" /> Mano de obra (personas)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-3 w-5 rounded border border-orange-300 bg-orange-100" /> Maquinaria (equipos)
        </span>
        {cargando && <span className="text-campo-400">Cargando…</span>}
      </div>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {mensaje && <p className="rounded-md bg-campo-50 px-3 py-2 text-sm text-campo-700">{mensaje}</p>}

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[960px] table-fixed border-collapse text-sm">
          <colgroup>
            <col className="w-44" />
            {dias.map((d) => (
              <col key={d} />
            ))}
          </colgroup>
          <thead className="sticky top-0 bg-campo-50 text-xs text-campo-600">
            <tr>
              <th className="px-3 py-2 text-left font-medium">Cuadro</th>
              {dias.map((d, i) => (
                <th key={d} className="border-l border-campo-100 px-1 py-2 text-center font-medium">
                  {DIA_NOMBRES[i]}
                  <br />
                  <span className="font-normal text-campo-400">{fechaCorta(d)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((c) => (
              <tr key={c.id} className="border-t border-campo-100">
                <td className="px-3 py-1.5 align-top">
                  <p className="font-medium text-campo-900">{c.nombre}</p>
                  <p className="text-xs text-campo-500">
                    {c.campo} · {c.ha.toFixed(1)} ha
                  </p>
                </td>
                {DIA_KEYS.map((_, d) => celdaUI(c.id, d))}
              </tr>
            ))}
            <tr className="border-t border-campo-100">
              <td className="px-3 py-1.5 align-top">
                <p className="font-medium text-campo-900">General / Varios</p>
                <p className="text-xs text-campo-500">Sin cuadro</p>
              </td>
              {DIA_KEYS.map((_, d) => celdaUI(null, d))}
            </tr>
            {filas.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-campo-400">
                  No hay cuadros para este ciclo y campo.
                </td>
              </tr>
            )}
          </tbody>
          <tfoot className="text-sm font-semibold">
            <tr className="border-t-2 border-campo-200 bg-green-50 text-green-900">
              <td className="px-3 py-2">Total gente</td>
              {tg.map((t, i) => (
                <td key={i} className="border-l border-campo-100 px-1 py-2 text-center">
                  {t ? cant(t) : "—"}
                </td>
              ))}
            </tr>
            <tr className="bg-orange-50 text-orange-900">
              <td className="px-3 py-2">Total equipos</td>
              {te.map((t, i) => (
                <td key={i} className="border-l border-campo-100 px-1 py-2 text-center">
                  {t ? cant(t) : "—"}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>

      {celda && (
        <PanelCelda
          cuadro={celda.cuadroId ? cuadroPorId.get(celda.cuadroId) ?? null : null}
          dia={celda.dia}
          fecha={dias[celda.dia]}
          items={itemsDe(celda.cuadroId, celda.dia)}
          onCerrar={() => setCelda(null)}
          onCantidad={async (l, valor) => guardarValores({ ...l, [DIA_KEYS[celda.dia]]: valor } as Linea)}
          onAplicar={(p) => aplicar({ ...p, cuadroId: celda.cuadroId })}
        />
      )}
    </div>
  );
}

function PanelCelda({
  cuadro,
  dia,
  fecha,
  items,
  onCerrar,
  onCantidad,
  onAplicar,
}: {
  cuadro: Cuadro | null;
  dia: number;
  fecha: string;
  items: Linea[];
  onCerrar: () => void;
  onCantidad: (l: Linea, valor: number) => Promise<void>;
  onAplicar: (p: { area: Area; actividad: string; detalle: string; cantidad: number; dias: number[]; nota: string }) => Promise<void>;
}) {
  const [sel, setSel] = useState("MANO_OBRA|Deshierbe");
  const [cantidad, setCantidad] = useState("");
  const [diasSel, setDiasSel] = useState<number[]>([dia]);
  const [detalle, setDetalle] = useState("");
  const [nota, setNota] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [area, actividad] = sel.split("|") as [Area, string];

  async function agregar() {
    setErr(null);
    const n = Number(cantidad);
    if (!(n > 0)) return setErr("Escribe cuántas personas o equipos.");
    if (diasSel.length === 0) return setErr("Elige al menos un día.");
    if (actividad === "Varios" && !detalle.trim()) return setErr("En “Varios” escribe qué se hace.");
    await onAplicar({ area, actividad, detalle, cantidad: n, dias: diasSel, nota: nota.trim() });
    setCantidad("");
    setDetalle("");
    setNota("");
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onCerrar}>
      <div className="max-h-[90vh] w-full max-w-md overflow-auto rounded-lg bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between">
          <div>
            <p className="text-base font-semibold text-campo-900">{cuadro ? `${cuadro.nombre} · ${cuadro.campo}` : "General / Varios"}</p>
            <p className="text-xs text-campo-500">
              {DIA_NOMBRES[dia]} {fechaCorta(fecha)}
              {cuadro && ` · ${cuadro.ha.toFixed(1)} ha`}
            </p>
          </div>
          <button className="text-campo-400 hover:text-campo-700" onClick={onCerrar}>
            ✕
          </button>
        </div>

        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-campo-500">Este día</p>
        {items.length === 0 && <p className="mb-3 text-sm text-campo-400">Nada planeado todavía.</p>}
        <div className="mb-4 space-y-1.5">
          {items.map((l) => (
            <div key={`${l.id}-${l[DIA_KEYS[dia]]}`} className={`flex items-center gap-2 rounded border px-2 py-1.5 text-sm ${CHIP[l.area]}`}>
              <span className="flex-1">
                {l.actividad === "Varios" && l.detalle ? l.detalle : l.actividad}
                <span className="ml-1 text-[11px] opacity-70">{l.area === "MAQUINARIA" ? "equipos" : "personas"}</span>
                {l.notas && <span className="block text-[11px] opacity-70">{l.notas}</span>}
              </span>
              <input
                type="number"
                min={0}
                step="0.5"
                className="h-8 w-16 rounded border border-campo-200 bg-white text-center text-campo-900"
                defaultValue={Number(l[DIA_KEYS[dia]])}
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  if (v !== Number(l[DIA_KEYS[dia]])) onCantidad(l, v > 0 ? v : 0);
                }}
              />
              <button className="text-red-600 hover:underline" title="Quitar de este día" onClick={() => onCantidad(l, 0)}>
                Quitar
              </button>
            </div>
          ))}
        </div>

        <p className="mb-1 text-xs font-medium uppercase tracking-wide text-campo-500">Agregar</p>
        <div className="space-y-2 rounded-md border border-campo-100 bg-campo-50/50 p-3">
          <select className="input" value={sel} onChange={(e) => setSel(e.target.value)}>
            <optgroup label="Mano de obra (personas)">
              {ACTIVIDADES.MANO_OBRA.map((a) => (
                <option key={a} value={`MANO_OBRA|${a}`}>
                  {a}
                </option>
              ))}
            </optgroup>
            <optgroup label="Maquinaria (equipos)">
              {ACTIVIDADES.MAQUINARIA.map((a) => (
                <option key={a} value={`MAQUINARIA|${a}`}>
                  {a}
                </option>
              ))}
            </optgroup>
          </select>
          {actividad === "Varios" && <input className="input" placeholder="¿Qué se hace?" value={detalle} onChange={(e) => setDetalle(e.target.value)} />}
          <div className="flex items-center gap-2">
            <input className="input !w-28" type="number" min={0} step="0.5" placeholder={area === "MAQUINARIA" ? "Equipos" : "Personas"} value={cantidad} onChange={(e) => setCantidad(e.target.value)} />
            <input className="input" placeholder="Nota (opcional)" value={nota} onChange={(e) => setNota(e.target.value)} />
          </div>
          <div>
            <p className="mb-1 text-xs text-campo-600">Aplicar a estos días:</p>
            <div className="flex gap-1">
              {DIA_NOMBRES.map((n, i) => {
                const on = diasSel.includes(i);
                return (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setDiasSel(on ? diasSel.filter((x) => x !== i) : [...diasSel, i])}
                    className={`h-9 flex-1 rounded border text-xs font-medium ${on ? (area === "MAQUINARIA" ? "border-orange-500 bg-orange-500 text-white" : "border-green-600 bg-green-600 text-white") : "border-campo-200 bg-white text-campo-600"}`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>
          {err && <p className="text-xs text-red-600">{err}</p>}
          <button className="btn-primary w-full" onClick={agregar}>
            Agregar
          </button>
        </div>
        <button className="btn-secondary mt-3 w-full" onClick={onCerrar}>
          Listo
        </button>
      </div>
    </div>
  );
}
