"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { cargarTablero, DatosTablero, usd } from "@/lib/presupuestos";

export default function EditarPresupuestoPage() {
  const { id } = useParams<{ id: string }>();
  const supabase = createClient();
  const [datos, setDatos] = useState<DatosTablero | null>(null);
  const [montos, setMontos] = useState<Record<string, string>>({});
  const [tc, setTc] = useState("");
  const [haOv, setHaOv] = useState("");
  const [nombre, setNombre] = useState("");
  const [faltantes, setFaltantes] = useState<any[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rubros, setRubros] = useState<{ grupo: string; tipo: "directo" | "indirecto" }[]>([]);
  const [nuevo, setNuevo] = useState({ rubro: "", rubroNuevo: "", tipo: "directo", concepto: "", monto: "" });

  async function cargar() {
    try {
      const d = await cargarTablero(supabase, id);
      setDatos(d);
      setMontos(Object.fromEntries(d.partidas.map((p) => [p.id, String(p.usd_por_ha)])));
      setTc(String(d.pres.tipo_cambio));
      setHaOv(d.pres.hectareas_override != null ? String(d.pres.hectareas_override) : "");
      setNombre(d.pres.nombre);
      const { data: todos } = await supabase.from("pres_conceptos").select("*").eq("activo", true).order("orden");
      const tienen = new Set(d.partidas.map((p) => p.concepto_id));
      setFaltantes((todos ?? []).filter((c: any) => !tienen.has(c.id)));
      const vistos = new Map<string, "directo" | "indirecto">();
      for (const c of (todos ?? []) as any[]) if (!vistos.has(c.grupo)) vistos.set(c.grupo, c.tipo);
      setRubros(Array.from(vistos.entries()).map(([grupo, tipo]) => ({ grupo, tipo })));
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const grupos = useMemo(() => {
    if (!datos) return [];
    const m = new Map<string, typeof datos.partidas>();
    for (const p of datos.partidas) {
      const k = `${p.concepto.tipo}|${p.concepto.grupo}`;
      m.set(k, [...(m.get(k) ?? []), p]);
    }
    return Array.from(m.entries());
  }, [datos]);

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!datos) return <p className="text-sm text-campo-500">Cargando…</p>;

  const num = (s: string) => Number(String(s).replace(/,/g, "")) || 0;
  const totDir = datos.partidas.filter((p) => p.concepto.tipo === "directo").reduce((s, p) => s + num(montos[p.id] ?? "0"), 0);
  const totInd = datos.partidas.filter((p) => p.concepto.tipo === "indirecto").reduce((s, p) => s + num(montos[p.id] ?? "0"), 0);

  async function guardar() {
    setError(null);
    setMsg(null);
    const tcN = num(tc);
    if (tcN <= 0) return setError("El tipo de cambio debe ser mayor que cero.");
    const { error: e1 } = await supabase
      .from("pres_presupuestos")
      .update({ tipo_cambio: tcN, hectareas_override: haOv.trim() === "" ? null : num(haOv), nombre: nombre.trim() || datos!.pres.nombre })
      .eq("id", id);
    if (e1) return setError(e1.message);
    for (const p of datos!.partidas) {
      const nuevo = num(montos[p.id] ?? "0");
      if (nuevo !== p.usd_por_ha) {
        const { error: e2 } = await supabase.from("pres_partidas").update({ usd_por_ha: nuevo }).eq("id", p.id);
        if (e2) return setError(e2.message);
      }
    }
    setMsg("Presupuesto guardado.");
    cargar();
  }

  async function agregarConcepto(c: any) {
    const { error } = await supabase.from("pres_partidas").insert({ presupuesto_id: id, concepto_id: c.id, usd_por_ha: 0 });
    if (error) setError(error.message);
    else cargar();
  }

  async function agregarNuevo() {
    setError(null);
    setMsg(null);
    const esNuevoRubro = nuevo.rubro === "__nuevo";
    const grupo = (esNuevoRubro ? nuevo.rubroNuevo : nuevo.rubro).trim().toUpperCase();
    const concepto = nuevo.concepto.trim().toUpperCase();
    if (!grupo) return setError("Elige un rubro o escribe uno nuevo.");
    if (!concepto) return setError("Escribe el nombre del concepto.");
    const tipo = esNuevoRubro ? nuevo.tipo : rubros.find((r) => r.grupo === grupo)?.tipo ?? "directo";
    // ¿ya existe en el catálogo?
    const { data: ya } = await supabase.from("pres_conceptos").select("*").eq("grupo", grupo).eq("concepto", concepto).maybeSingle();
    let conceptoId = ya?.id as string | undefined;
    if (!conceptoId) {
      const { data: maxO } = await supabase.from("pres_conceptos").select("orden").order("orden", { ascending: false }).limit(1);
      const orden = ((maxO ?? [])[0]?.orden ?? 0) + 1;
      const { data: creado, error: e1 } = await supabase.from("pres_conceptos").insert({ grupo, concepto, tipo, orden }).select("id").single();
      if (e1) return setError(e1.message);
      conceptoId = creado.id;
    }
    if (datos!.partidas.some((p) => p.concepto_id === conceptoId)) return setError("Ese concepto ya está en este presupuesto.");
    const { error: e2 } = await supabase.from("pres_partidas").insert({ presupuesto_id: id, concepto_id: conceptoId, usd_por_ha: num(nuevo.monto) });
    if (e2) return setError(e2.message);
    setNuevo({ rubro: nuevo.rubro, rubroNuevo: nuevo.rubroNuevo, tipo: nuevo.tipo, concepto: "", monto: "" });
    setMsg(`Agregado: ${grupo} · ${concepto}. Los cambios de montos que no hayas guardado se conservan abajo.`);
    // recarga sin pisar lo que estás editando
    const d = await cargarTablero(supabase, id);
    setDatos(d);
    setMontos((m) => ({ ...Object.fromEntries(d.partidas.map((p) => [p.id, String(p.usd_por_ha)])), ...m }));
    const { data: todos } = await supabase.from("pres_conceptos").select("*").eq("activo", true).order("orden");
    const tienen = new Set(d.partidas.map((p) => p.concepto_id));
    setFaltantes((todos ?? []).filter((c: any) => !tienen.has(c.id)));
    const vistos = new Map<string, "directo" | "indirecto">();
    for (const c of (todos ?? []) as any[]) if (!vistos.has(c.grupo)) vistos.set(c.grupo, c.tipo);
    setRubros(Array.from(vistos.entries()).map(([g, t]) => ({ grupo: g, tipo: t })));
  }

  async function quitar(p: any) {
    if (!confirm(`¿Quitar ${p.concepto.concepto} de este presupuesto?`)) return;
    const { error } = await supabase.from("pres_partidas").delete().eq("id", p.id);
    if (error) setError(error.message);
    else cargar();
  }

  async function eliminarPresupuesto() {
    if (!confirm("¿Eliminar este presupuesto completo? Los gastos capturados no se borran.")) return;
    const { error } = await supabase.from("pres_presupuestos").delete().eq("id", id);
    if (error) setError(error.message);
    else window.location.href = "/presupuestos";
  }

  return (
    <div className="max-w-3xl space-y-4">
      <div>
        <a href={`/presupuestos/${id}`} className="text-xs text-campo-500 hover:underline">
          ← Volver al tablero
        </a>
        <h1 className="text-2xl font-semibold text-campo-900">Editar presupuesto</h1>
        <p className="text-sm text-campo-600">
          Ciclo {datos.cicloClave} · {datos.cultivoNombre}. Montos en dólares por hectárea.
        </p>
      </div>

      <div className="card grid gap-3 p-4 sm:grid-cols-3">
        <label className="text-xs text-campo-600 sm:col-span-3">
          Nombre
          <input className="input mt-1" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </label>
        <label className="text-xs text-campo-600">
          Tipo de cambio (MXN por USD)
          <input className="input mt-1" inputMode="decimal" value={tc} onChange={(e) => setTc(e.target.value)} />
        </label>
        <label className="text-xs text-campo-600">
          Hectáreas (vacío = las del programa: {datos.haPrograma.toFixed(2)})
          <input className="input mt-1" inputMode="decimal" value={haOv} onChange={(e) => setHaOv(e.target.value)} placeholder={datos.haPrograma.toFixed(2)} />
        </label>
        <div className="text-xs text-campo-600">
          Total por hectárea
          <p className="mt-1 text-lg font-semibold text-campo-900">{usd(totDir + totInd)}</p>
          <p>
            {usd(totDir)} directos · {usd(totInd)} indirectos
          </p>
        </div>
      </div>

      {grupos.map(([k, ps]) => (
        <div key={k} className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-campo-100 bg-campo-50 px-4 py-2">
            <h3 className="text-sm font-semibold text-campo-800">{ps[0].concepto.grupo}</h3>
            <span className={`rounded-full px-2 py-0.5 text-xs ${ps[0].concepto.tipo === "directo" ? "bg-campo-100 text-campo-700" : "bg-blue-50 text-blue-700"}`}>
              {ps[0].concepto.tipo}
            </span>
          </div>
          <table className="w-full text-sm">
            <tbody>
              {ps.map((p) => (
                <tr key={p.id} className="border-b border-campo-50">
                  <td className="px-4 py-1.5">{p.concepto.concepto}</td>
                  <td className="w-40 px-2 py-1.5">
                    <div className="flex items-center gap-1">
                      <span className="text-campo-400">$</span>
                      <input
                        className="input !py-1 text-right"
                        inputMode="decimal"
                        value={montos[p.id] ?? ""}
                        onChange={(e) => setMontos({ ...montos, [p.id]: e.target.value })}
                      />
                    </div>
                  </td>
                  <td className="w-10 px-2 text-right">
                    <button className="text-campo-300 hover:text-red-600" title="Quitar" onClick={() => quitar(p)}>
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      <div className="card space-y-3 p-4">
        <p className="text-sm font-medium text-campo-800">Agregar concepto o rubro nuevo</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-xs text-campo-600">
            Rubro
            <select className="input mt-1" value={nuevo.rubro} onChange={(e) => setNuevo({ ...nuevo, rubro: e.target.value })}>
              <option value="">— elegir —</option>
              {rubros.map((r) => (
                <option key={r.grupo} value={r.grupo}>
                  {r.grupo} ({r.tipo})
                </option>
              ))}
              <option value="__nuevo">+ Rubro nuevo…</option>
            </select>
          </label>
          {nuevo.rubro === "__nuevo" && (
            <>
              <label className="text-xs text-campo-600">
                Nombre del rubro nuevo
                <input className="input mt-1" value={nuevo.rubroNuevo} onChange={(e) => setNuevo({ ...nuevo, rubroNuevo: e.target.value })} />
              </label>
              <label className="text-xs text-campo-600">
                El rubro es
                <select className="input mt-1" value={nuevo.tipo} onChange={(e) => setNuevo({ ...nuevo, tipo: e.target.value })}>
                  <option value="directo">Directo (solo de este cultivo)</option>
                  <option value="indirecto">Indirecto (se reparte entre cultivos)</option>
                </select>
              </label>
            </>
          )}
          <label className="text-xs text-campo-600">
            Concepto
            <input className="input mt-1" value={nuevo.concepto} onChange={(e) => setNuevo({ ...nuevo, concepto: e.target.value })} />
          </label>
          <label className="text-xs text-campo-600">
            USD por hectárea
            <input className="input mt-1" inputMode="decimal" value={nuevo.monto} onChange={(e) => setNuevo({ ...nuevo, monto: e.target.value })} />
          </label>
        </div>
        <button className="btn-secondary" onClick={agregarNuevo}>
          + Agregar al presupuesto
        </button>
      </div>

      {faltantes.length > 0 && (
        <div className="card p-4">
          <p className="mb-2 text-sm font-medium text-campo-800">Conceptos del catálogo que no están en este presupuesto</p>
          <div className="flex flex-wrap gap-2">
            {faltantes.map((c) => (
              <button key={c.id} className="btn-secondary !py-1 text-xs" onClick={() => agregarConcepto(c)}>
                + {c.grupo} · {c.concepto}
              </button>
            ))}
          </div>
        </div>
      )}

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {msg && <p className="rounded-md bg-campo-50 px-3 py-2 text-sm text-campo-700">{msg}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" onClick={guardar}>
          Guardar
        </button>
        <a className="btn-secondary" href={`/presupuestos/${id}`}>
          Ver tablero
        </a>
        <button className="btn-danger ml-auto" onClick={eliminarPresupuesto}>
          Eliminar presupuesto
        </button>
      </div>
    </div>
  );
}
