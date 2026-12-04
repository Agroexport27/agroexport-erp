"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { calcular, cargarTablero, pctTxt, semaforo, COLOR_SEMAFORO, usd } from "@/lib/presupuestos";

type Resumen = { id: string; nombre: string; ciclo: string; cultivo: string; ha: number; pres: number; ej: number; pct: number };

export default function PresupuestosPage() {
  const supabase = createClient();
  const [filas, setFilas] = useState<Resumen[]>([]);
  const [ciclos, setCiclos] = useState<any[]>([]);
  const [cultivos, setCultivos] = useState<any[]>([]);
  const [todos, setTodos] = useState<any[]>([]);
  const [nuevo, setNuevo] = useState({ ciclo_id: "", cultivo_id: "", copiar: "", tc: "18" });
  const [abrirNuevo, setAbrirNuevo] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function cargar() {
    setLoading(true);
    const { data: lista } = await supabase.from("pres_presupuestos").select("id, nombre, ciclos(clave), cultivos(nombre)").order("created_at", { ascending: false });
    setTodos(lista ?? []);
    const res: Resumen[] = [];
    for (const p of (lista ?? []) as any[]) {
      try {
        const d = await cargarTablero(supabase, p.id);
        const c = calcular(d);
        res.push({ id: p.id, nombre: p.nombre, ciclo: p.ciclos?.clave, cultivo: p.cultivos?.nombre, ha: d.haCultivo, pres: c.total.presupuestoUsd, ej: c.total.ejercidoUsd, pct: c.total.pct });
      } catch (e: any) {
        setError(e.message);
      }
    }
    setFilas(res);
    setLoading(false);
  }

  useEffect(() => {
    cargar();
    supabase.from("ciclos").select("id, clave").order("clave", { ascending: false }).then(({ data }) => setCiclos(data ?? []));
    supabase.from("cultivos").select("id, nombre").order("nombre").then(({ data }) => setCultivos(data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function crear() {
    setError(null);
    if (!nuevo.ciclo_id || !nuevo.cultivo_id) {
      setError("Elige ciclo y cultivo.");
      return;
    }
    const ciclo = ciclos.find((c) => c.id === nuevo.ciclo_id)?.clave;
    const cultivo = cultivos.find((c) => c.id === nuevo.cultivo_id)?.nombre;
    const { data: pres, error } = await supabase
      .from("pres_presupuestos")
      .insert({ ciclo_id: nuevo.ciclo_id, cultivo_id: nuevo.cultivo_id, nombre: `${cultivo} ${ciclo}`, tipo_cambio: Number(nuevo.tc) || 18 })
      .select("id")
      .single();
    if (error) {
      setError(error.code === "23505" ? "Ya existe un presupuesto de ese cultivo en ese ciclo." : error.message);
      return;
    }
    let filasP: { presupuesto_id: string; concepto_id: string; usd_por_ha: number }[] = [];
    if (nuevo.copiar) {
      const { data } = await supabase.from("pres_partidas").select("concepto_id, usd_por_ha").eq("presupuesto_id", nuevo.copiar);
      filasP = (data ?? []).map((p: any) => ({ presupuesto_id: pres.id, concepto_id: p.concepto_id, usd_por_ha: p.usd_por_ha }));
    } else {
      const { data } = await supabase.from("pres_conceptos").select("id").eq("activo", true);
      filasP = (data ?? []).map((c: any) => ({ presupuesto_id: pres.id, concepto_id: c.id, usd_por_ha: 0 }));
    }
    if (filasP.length) {
      const { error: e2 } = await supabase.from("pres_partidas").insert(filasP);
      if (e2) {
        setError(e2.message);
        return;
      }
    }
    window.location.href = `/presupuestos/${pres.id}/editar`;
  }

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-campo-900">Presupuestos</h1>
          <p className="mt-1 text-sm text-campo-600">
            Un presupuesto por ciclo y cultivo, en dólares por hectárea. Primavera = ciclos AÑO-1, otoño = AÑO-2. Los indirectos se reparten entre los cultivos del ciclo según sus hectáreas.
          </p>
        </div>
        <div className="flex gap-2">
          <a className="btn-secondary" href="/presupuestos/gastos">
            Gastos
          </a>
          <a className="btn-secondary" href="/presupuestos/conceptos">
            Conceptos y actividades
          </a>
          <button className="btn-primary" onClick={() => setAbrirNuevo(!abrirNuevo)}>
            + Nuevo presupuesto
          </button>
        </div>
      </div>

      {error && <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

      {abrirNuevo && (
        <div className="card mt-4 grid gap-3 p-4 sm:grid-cols-4">
          <label className="text-xs text-campo-600">
            Ciclo
            <select className="input mt-1" value={nuevo.ciclo_id} onChange={(e) => setNuevo({ ...nuevo, ciclo_id: e.target.value })}>
              <option value="">—</option>
              {ciclos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.clave}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-campo-600">
            Cultivo
            <select className="input mt-1" value={nuevo.cultivo_id} onChange={(e) => setNuevo({ ...nuevo, cultivo_id: e.target.value })}>
              <option value="">—</option>
              {cultivos.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-campo-600">
            Copiar montos de
            <select className="input mt-1" value={nuevo.copiar} onChange={(e) => setNuevo({ ...nuevo, copiar: e.target.value })}>
              <option value="">En ceros (los capturo)</option>
              {todos.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-campo-600">
            Tipo de cambio (pesos por dólar)
            <input className="input mt-1" inputMode="decimal" value={nuevo.tc} onChange={(e) => setNuevo({ ...nuevo, tc: e.target.value })} />
          </label>
          <div className="sm:col-span-4">
            <button className="btn-primary" onClick={crear}>
              Crear y editar montos
            </button>
          </div>
        </div>
      )}

      <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {loading && <p className="text-sm text-campo-500">Cargando…</p>}
        {!loading && filas.length === 0 && <p className="text-sm text-campo-500">Todavía no hay presupuestos. Crea el primero con “Nuevo presupuesto”.</p>}
        {filas.map((f) => {
          const s = semaforo(f.pct, f.pres);
          return (
            <a key={f.id} href={`/presupuestos/${f.id}`} className="card p-4 transition-colors hover:border-campo-300">
              <div className="flex items-baseline justify-between">
                <p className="font-semibold text-campo-900">{f.nombre}</p>
                <span className="text-xs text-campo-500">{f.ha.toFixed(1)} ha</span>
              </div>
              <p className="mt-2 text-2xl font-semibold tabular-nums" style={{ color: COLOR_SEMAFORO[s] }}>
                {pctTxt(f.pct)}
              </p>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-campo-100">
                <div className="h-full rounded-full" style={{ width: `${Math.min(100, f.pct * 100)}%`, background: COLOR_SEMAFORO[s] }} />
              </div>
              <p className="mt-2 text-xs text-campo-600">
                Ejercido {usd(f.ej)} de {usd(f.pres)}
              </p>
            </a>
          );
        })}
      </div>
    </div>
  );
}
