"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { createClient } from "@/lib/supabase/client";
import { cargarMapaConceptos, Concepto, mxn, norm } from "@/lib/presupuestos";
import { fechaLocalHoy } from "@/lib/fechaLocal";
import { traerTodo } from "@/lib/utils/traerTodo";

type FilaImp = { n: number; fecha: string | null; etiqueta: string; monto: number | null; cultivoTxt: string; descripcion: string; conceptoId: string | null; error?: string };

function parseFecha(v: any): string | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !isNaN(v.getTime())) {
    const d = new Date(v.getTime() + 12 * 3600 * 1000);
    return d.toISOString().slice(0, 10);
  }
  if (typeof v === "number") {
    const d = XLSX.SSF.parse_date_code(v);
    if (!d) return null;
    return `${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`;
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? "20" + m[3] : m[3];
    return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}
function parseMonto(v: any): number | null {
  if (typeof v === "number") return v;
  if (v == null) return null;
  const n = Number(String(v).replace(/[$,\s]/g, ""));
  return isNaN(n) ? null : n;
}

export default function GastosPresupuestoPage() {
  const supabase = createClient();
  const [ciclos, setCiclos] = useState<any[]>([]);
  const [cicloId, setCicloId] = useState("");
  const [cultivos, setCultivos] = useState<{ id: string; nombre: string }[]>([]);
  const [conceptos, setConceptos] = useState<Concepto[]>([]);
  const [mapa, setMapa] = useState<Map<string, string>>(new Map());
  const [gastos, setGastos] = useState<any[]>([]);
  const [tab, setTab] = useState<"capturar" | "importar">("capturar");
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [filtroConcepto, setFiltroConcepto] = useState("");

  const [form, setForm] = useState({ fecha: fechaLocalHoy(), concepto_id: "", monto: "", cultivo_id: "", descripcion: "" });

  // importación
  const [archivo, setArchivo] = useState("");
  const [filas, setFilas] = useState<FilaImp[]>([]);
  const [cultivoDefault, setCultivoDefault] = useState("");
  const [asignaciones, setAsignaciones] = useState<Record<string, string>>({});
  const [recordar, setRecordar] = useState(true);
  const [importando, setImportando] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const conceptoPorId = useMemo(() => new Map(conceptos.map((c) => [c.id, c])), [conceptos]);

  async function cargarBase() {
    const { conceptos, mapa } = await cargarMapaConceptos(supabase);
    setConceptos(conceptos);
    setMapa(mapa);
  }
  async function cargarGastos(ciclo = cicloId) {
    if (!ciclo) return setGastos([]);
    const { data, error } = await traerTodo((d, h) =>
      supabase.from("pres_gastos").select("*, cultivos(nombre)").eq("ciclo_id", ciclo).order("fecha", { ascending: false }).order("created_at", { ascending: false }).range(d, h)
    );
    if (error) setError(error);
    else setGastos(data);
  }
  useEffect(() => {
    cargarBase();
    supabase.from("cultivos").select("id, nombre").order("nombre").then(({ data }) => setCultivos(data ?? []));
    supabase
      .from("ciclos")
      .select("id, clave")
      .order("clave", { ascending: false })
      .then(({ data }) => {
        setCiclos(data ?? []);
        const pref = (data ?? []).find((c: any) => c.clave === "2027-1") ?? (data ?? [])[0];
        if (pref) setCicloId(pref.id);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    cargarGastos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cicloId]);

  async function guardarManual() {
    setError(null);
    setMsg(null);
    const c = conceptoPorId.get(form.concepto_id);
    const monto = parseMonto(form.monto);
    if (!cicloId) return setError("Elige el ciclo.");
    if (!c) return setError("Elige el concepto.");
    if (!monto || monto <= 0) return setError("Escribe un monto en pesos mayor que cero.");
    if (c.tipo === "directo" && !form.cultivo_id) return setError("Este concepto es directo: elige el cultivo.");
    const { error } = await supabase.from("pres_gastos").insert({
      ciclo_id: cicloId,
      cultivo_id: c.tipo === "directo" ? form.cultivo_id : null,
      concepto_id: c.id,
      fecha: form.fecha,
      monto_mxn: monto,
      descripcion: form.descripcion.trim() || null,
      origen: "manual",
    });
    if (error) return setError(error.message);
    setMsg("Gasto guardado.");
    setForm({ ...form, monto: "", descripcion: "" });
    cargarGastos();
  }

  async function borrar(g: any) {
    if (!confirm("¿Eliminar este gasto?")) return;
    const { error } = await supabase.from("pres_gastos").delete().eq("id", g.id);
    if (error) setError(error.message);
    else cargarGastos();
  }
  async function borrarLote(lote: string) {
    if (!confirm(`¿Eliminar TODOS los gastos de la importación ${lote}?`)) return;
    const { error } = await supabase.from("pres_gastos").delete().eq("lote", lote);
    if (error) setError(error.message);
    else cargarGastos();
  }

  // ---------------- importación ----------------
  function plantilla() {
    const libro = XLSX.utils.book_new();
    const hoja = XLSX.utils.aoa_to_sheet([
      ["Fecha", "Actividad o concepto", "Monto MXN", "Cultivo (opcional)", "Descripción (opcional)"],
      ["2027-02-14", "DESHIERBE", 12500.5, "Sandía Mini", "Semana 7"],
      ["2027-02-14", "COMBUSTIBLES", 8200, "", "Diesel quincena"],
    ]);
    hoja["!cols"] = [{ wch: 12 }, { wch: 26 }, { wch: 14 }, { wch: 20 }, { wch: 30 }];
    XLSX.utils.book_append_sheet(libro, hoja, "Gastos");
    XLSX.writeFile(libro, "plantilla_gastos_presupuesto.xlsx");
  }

  async function leerArchivo(f: File) {
    setError(null);
    setMsg(null);
    setArchivo(f.name);
    const buf = await f.arrayBuffer();
    const libro = XLSX.read(buf, { cellDates: true });
    const hoja = libro.Sheets[libro.SheetNames[0]];
    const filasRaw: any[][] = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: "" });
    // busca la fila de encabezados (primeras 15 filas)
    let hIdx = -1;
    let cols: Record<string, number> = {};
    for (let i = 0; i < Math.min(15, filasRaw.length); i++) {
      const c: Record<string, number> = {};
      filasRaw[i].forEach((v, j) => {
        const n = norm(String(v));
        if (!n) return;
        if (c.fecha == null && /^FECHA/.test(n)) c.fecha = j;
        else if (c.concepto == null && /(ACTIVIDAD|CONCEPTO|RUBRO|PARTIDA)/.test(n)) c.concepto = j;
        else if (c.monto == null && /(MONTO|IMPORTE|TOTAL|PAGO|COSTO)/.test(n)) c.monto = j;
        else if (c.cultivo == null && /CULTIVO/.test(n)) c.cultivo = j;
        else if (c.desc == null && /(DESCRIP|DETALLE|OBSERV|NOTA)/.test(n)) c.desc = j;
      });
      if (c.fecha != null && c.concepto != null && c.monto != null) {
        hIdx = i;
        cols = c;
        break;
      }
    }
    if (hIdx < 0) {
      setFilas([]);
      return setError("No encontré los encabezados. El archivo necesita las columnas: Fecha, Actividad o concepto, Monto (y opcionalmente Cultivo y Descripción). Descarga la plantilla.");
    }
    const out: FilaImp[] = [];
    for (let i = hIdx + 1; i < filasRaw.length; i++) {
      const r = filasRaw[i];
      if (r.every((v) => v === "" || v == null)) continue;
      const etiqueta = String(r[cols.concepto] ?? "").trim();
      const monto = parseMonto(r[cols.monto]);
      const fecha = parseFecha(r[cols.fecha]);
      if (!etiqueta && monto == null) continue;
      const fila: FilaImp = {
        n: i + 1,
        fecha,
        etiqueta,
        monto,
        cultivoTxt: cols.cultivo != null ? String(r[cols.cultivo] ?? "").trim() : "",
        descripcion: cols.desc != null ? String(r[cols.desc] ?? "").trim() : "",
        conceptoId: mapa.get(norm(etiqueta)) ?? null,
      };
      if (!fecha) fila.error = "Fecha no válida";
      else if (monto == null || monto === 0) fila.error = "Monto no válido";
      out.push(fila);
    }
    setFilas(out);
    setAsignaciones({});
  }

  const sinMapear = useMemo(() => {
    const m = new Map<string, string>();
    for (const f of filas) if (!f.error && !f.conceptoId && f.etiqueta) m.set(norm(f.etiqueta), f.etiqueta);
    return Array.from(m.entries());
  }, [filas]);

  const resueltas = useMemo(
    () =>
      filas.map((f) => ({
        ...f,
        conceptoFinal: f.conceptoId ?? (asignaciones[norm(f.etiqueta)] && asignaciones[norm(f.etiqueta)] !== "OMITIR" ? asignaciones[norm(f.etiqueta)] : null),
      })),
    [filas, asignaciones]
  );
  const listas = resueltas.filter((f) => !f.error && f.conceptoFinal);
  const totalListas = listas.reduce((s, f) => s + (f.monto ?? 0), 0);
  const pendientesAsignar = sinMapear.filter(([k]) => !asignaciones[k]).length;

  async function importar() {
    setError(null);
    if (!cicloId) return setError("Elige el ciclo.");
    if (pendientesAsignar > 0) return setError("Asigna un concepto (u omite) a cada nombre que no reconocí.");
    const nombresCultivo = new Map(cultivos.map((c) => [norm(c.nombre), c.id]));
    const lote = `imp-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
    const registros: any[] = [];
    for (const f of listas) {
      const c = conceptoPorId.get(f.conceptoFinal!);
      if (!c) continue;
      let cultivoId: string | null = null;
      if (c.tipo === "directo") {
        cultivoId = (f.cultivoTxt && nombresCultivo.get(norm(f.cultivoTxt))) || cultivoDefault || null;
        if (!cultivoId) return setError(`La fila ${f.n} (${f.etiqueta}) es un gasto directo y no tiene cultivo. Elige un cultivo por omisión arriba.`);
      }
      registros.push({
        ciclo_id: cicloId,
        cultivo_id: cultivoId,
        concepto_id: c.id,
        fecha: f.fecha,
        monto_mxn: f.monto,
        descripcion: f.descripcion || f.etiqueta,
        origen: "excel",
        referencia: archivo,
        lote,
      });
    }
    if (registros.length === 0) return setError("No hay filas válidas para importar.");
    if (!confirm(`Se importarán ${registros.length} gastos por ${mxn(totalListas, 2)} al ciclo ${ciclos.find((c) => c.id === cicloId)?.clave}. ¿Continuar?`)) return;
    setImportando(true);
    if (recordar) {
      const nuevos = sinMapear
        .filter(([k]) => asignaciones[k] && asignaciones[k] !== "OMITIR")
        .map(([k, a]) => ({ alias_norm: k, alias: a, concepto_id: asignaciones[k] }));
      if (nuevos.length) await supabase.from("pres_alias").upsert(nuevos, { onConflict: "alias_norm" });
    }
    for (let i = 0; i < registros.length; i += 500) {
      const { error } = await supabase.from("pres_gastos").insert(registros.slice(i, i + 500));
      if (error) {
        setImportando(false);
        return setError(`Falló a la mitad (${error.message}). Revisa la lista y elimina el lote ${lote} si quedó incompleto.`);
      }
    }
    setImportando(false);
    setMsg(`Importados ${registros.length} gastos (lote ${lote}).`);
    setFilas([]);
    setArchivo("");
    if (inputRef.current) inputRef.current.value = "";
    cargarBase();
    cargarGastos();
    setTab("capturar");
  }

  const gruposConcepto = useMemo(() => {
    const m = new Map<string, Concepto[]>();
    for (const c of conceptos) m.set(c.grupo, [...(m.get(c.grupo) ?? []), c]);
    return Array.from(m.entries());
  }, [conceptos]);
  const opcionesConcepto = (
    <>
      {gruposConcepto.map(([g, cs]) => (
        <optgroup key={g} label={g}>
          {cs.map((c) => (
            <option key={c.id} value={c.id}>
              {c.concepto} ({c.tipo})
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );

  const cSel = conceptoPorId.get(form.concepto_id);
  const visibles = gastos.filter((g) => !filtroConcepto || g.concepto_id === filtroConcepto);
  const totalVisible = visibles.reduce((s, g) => s + Number(g.monto_mxn), 0);
  const lotes = Array.from(new Set(gastos.map((g) => g.lote).filter(Boolean))) as string[];

  return (
    <div className="space-y-4">
      <div>
        <a href="/presupuestos" className="text-xs text-campo-500 hover:underline">
          ← Presupuestos
        </a>
        <h1 className="text-2xl font-semibold text-campo-900">Gastos del presupuesto</h1>
        <p className="text-sm text-campo-600">Gasto real en pesos. Los directos van al cultivo; los indirectos se capturan para todo el ciclo y se reparten solos por hectáreas.</p>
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
        <div className="ml-auto inline-flex overflow-hidden rounded-md border border-campo-200 text-sm">
          {(["capturar", "importar"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`px-4 py-2 ${tab === t ? "bg-campo-600 text-white" : "bg-white text-campo-700"}`}>
              {t === "capturar" ? "Captura manual" : "Importar Excel"}
            </button>
          ))}
        </div>
      </div>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {msg && <p className="rounded-md bg-campo-50 px-3 py-2 text-sm text-campo-700">{msg}</p>}

      {tab === "capturar" && (
        <div className="card grid gap-3 p-4 sm:grid-cols-6">
          <label className="text-xs text-campo-600 sm:col-span-1">
            Fecha
            <input type="date" className="input mt-1" value={form.fecha} onChange={(e) => setForm({ ...form, fecha: e.target.value })} />
          </label>
          <label className="text-xs text-campo-600 sm:col-span-2">
            Concepto
            <select className="input mt-1" value={form.concepto_id} onChange={(e) => setForm({ ...form, concepto_id: e.target.value })}>
              <option value="">—</option>
              {opcionesConcepto}
            </select>
          </label>
          <label className="text-xs text-campo-600 sm:col-span-1">
            Monto (MXN)
            <input className="input mt-1" inputMode="decimal" value={form.monto} onChange={(e) => setForm({ ...form, monto: e.target.value })} />
          </label>
          <label className="text-xs text-campo-600 sm:col-span-2">
            Cultivo {cSel?.tipo === "indirecto" && <span className="text-campo-400">(no aplica: indirecto)</span>}
            <select className="input mt-1" disabled={cSel?.tipo === "indirecto"} value={form.cultivo_id} onChange={(e) => setForm({ ...form, cultivo_id: e.target.value })}>
              <option value="">—</option>
              {cultivos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-campo-600 sm:col-span-5">
            Descripción (opcional)
            <input className="input mt-1" value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} />
          </label>
          <div className="flex items-end sm:col-span-1">
            <button className="btn-primary w-full" onClick={guardarManual}>
              Guardar gasto
            </button>
          </div>
        </div>
      )}

      {tab === "importar" && (
        <div className="card space-y-4 p-4">
          <div className="flex flex-wrap items-center gap-3">
            <input ref={inputRef} type="file" accept=".xlsx,.xls,.csv" onChange={(e) => e.target.files?.[0] && leerArchivo(e.target.files[0])} className="text-sm" />
            <button className="btn-secondary" onClick={plantilla}>
              Descargar plantilla
            </button>
          </div>
          <p className="text-xs text-campo-500">
            Columnas: Fecha, Actividad o concepto, Monto (MXN), y opcionalmente Cultivo y Descripción. Sirve el Excel que saques de nómina si trae esas columnas (el nombre de actividad se asocia a un concepto una sola vez y se recuerda).
          </p>

          {filas.length > 0 && (
            <>
              <div className="flex flex-wrap items-end gap-3 text-sm">
                <label className="text-xs text-campo-600">
                  Cultivo por omisión (gastos directos sin cultivo en el archivo)
                  <select className="input mt-1" value={cultivoDefault} onChange={(e) => setCultivoDefault(e.target.value)}>
                    <option value="">—</option>
                    {cultivos.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="text-campo-700">
                  {filas.length} filas · <b>{listas.length}</b> listas por <b>{mxn(totalListas, 2)}</b> · {filas.filter((f) => f.error).length} con error
                </p>
              </div>

              {sinMapear.length > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50 p-3">
                  <p className="mb-2 text-sm font-medium text-amber-900">Nombres que no reconocí — asígnales un concepto del presupuesto:</p>
                  <div className="space-y-1.5">
                    {sinMapear.map(([k, nombre]) => (
                      <div key={k} className="grid items-center gap-2 sm:grid-cols-[1fr_1.5fr]">
                        <span className="text-sm text-campo-800">{nombre}</span>
                        <select className="input !py-1" value={asignaciones[k] ?? ""} onChange={(e) => setAsignaciones({ ...asignaciones, [k]: e.target.value })}>
                          <option value="">— elegir —</option>
                          <option value="OMITIR">No importar estas filas</option>
                          {opcionesConcepto}
                        </select>
                      </div>
                    ))}
                  </div>
                  <label className="mt-2 flex items-center gap-2 text-xs text-amber-900">
                    <input type="checkbox" checked={recordar} onChange={(e) => setRecordar(e.target.checked)} />
                    Recordar estas asignaciones para próximas importaciones
                  </label>
                </div>
              )}

              <div className="max-h-72 overflow-auto rounded-md border border-campo-100">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-campo-50 text-left text-campo-500">
                    <tr>
                      <th className="px-2 py-1.5">Fila</th>
                      <th className="px-2 py-1.5">Fecha</th>
                      <th className="px-2 py-1.5">Nombre en el archivo</th>
                      <th className="px-2 py-1.5">Concepto</th>
                      <th className="px-2 py-1.5 text-right">Monto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resueltas.slice(0, 300).map((f) => (
                      <tr key={f.n} className={`border-t border-campo-50 ${f.error ? "bg-red-50" : !f.conceptoFinal ? "bg-amber-50/50" : ""}`}>
                        <td className="px-2 py-1">{f.n}</td>
                        <td className="px-2 py-1">{f.fecha ?? "—"}</td>
                        <td className="px-2 py-1">{f.etiqueta}</td>
                        <td className="px-2 py-1">{f.error ? <span className="text-red-600">{f.error}</span> : f.conceptoFinal ? conceptoPorId.get(f.conceptoFinal)?.concepto : "—"}</td>
                        <td className="px-2 py-1 text-right tabular-nums">{f.monto != null ? mxn(f.monto, 2) : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button className="btn-primary" disabled={importando || listas.length === 0} onClick={importar}>
                {importando ? "Importando…" : `Importar ${listas.length} gastos`}
              </button>
            </>
          )}
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-campo-100 bg-campo-50 px-4 py-2.5">
          <h3 className="text-sm font-semibold text-campo-800">Gastos registrados ({visibles.length})</h3>
          <select className="input !w-auto !py-1 text-xs" value={filtroConcepto} onChange={(e) => setFiltroConcepto(e.target.value)}>
            <option value="">Todos los conceptos</option>
            {opcionesConcepto}
          </select>
          <span className="ml-auto text-sm font-medium tabular-nums">{mxn(totalVisible, 2)}</span>
        </div>
        {lotes.length > 0 && (
          <div className="flex flex-wrap gap-2 border-b border-campo-100 px-4 py-2 text-xs text-campo-600">
            Importaciones:
            {lotes.map((l) => (
              <span key={l} className="inline-flex items-center gap-1 rounded-full bg-campo-50 px-2 py-0.5">
                {l}
                <button className="text-red-500 hover:underline" onClick={() => borrarLote(l)}>
                  eliminar
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-white text-left text-xs text-campo-500">
              <tr>
                <th className="px-4 py-2 font-medium">Fecha</th>
                <th className="px-2 py-2 font-medium">Concepto</th>
                <th className="px-2 py-2 font-medium">Cultivo</th>
                <th className="px-2 py-2 font-medium">Descripción</th>
                <th className="px-2 py-2 text-right font-medium">Monto MXN</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibles.slice(0, 500).map((g) => (
                <tr key={g.id} className="border-t border-campo-50">
                  <td className="px-4 py-1.5 tabular-nums">{g.fecha.split("-").reverse().join("/")}</td>
                  <td className="px-2 py-1.5">{conceptoPorId.get(g.concepto_id)?.concepto ?? "—"}</td>
                  <td className="px-2 py-1.5 text-campo-600">{g.cultivos?.nombre ?? <span className="text-campo-400">Indirecto (ciclo)</span>}</td>
                  <td className="px-2 py-1.5 text-campo-600">{g.descripcion ?? ""}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{mxn(Number(g.monto_mxn), 2)}</td>
                  <td className="px-2 text-right">
                    <button className="text-campo-300 hover:text-red-600" onClick={() => borrar(g)} title="Eliminar">
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
              {visibles.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-campo-500">
                    Sin gastos en este ciclo.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {visibles.length > 500 && <p className="px-4 py-2 text-xs text-campo-500">Mostrando los primeros 500; usa el filtro por concepto.</p>}
        </div>
      </div>
    </div>
  );
}
