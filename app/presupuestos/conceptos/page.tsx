"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Concepto, norm } from "@/lib/presupuestos";

export default function ConceptosPresupuestoPage() {
  const supabase = createClient();
  const [conceptos, setConceptos] = useState<Concepto[]>([]);
  const [actividades, setActividades] = useState<{ id: string; nombre: string }[]>([]);
  const [alias, setAlias] = useState<Record<string, string>>({}); // alias_norm -> concepto_id
  const [nuevo, setNuevo] = useState({ grupo: "", concepto: "", tipo: "directo" });
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  async function cargar() {
    const [c, a, al] = await Promise.all([
      supabase.from("pres_conceptos").select("*").order("orden"),
      supabase.from("actividades").select("id, nombre").eq("activo", true).order("nombre"),
      supabase.from("pres_alias").select("alias_norm, concepto_id"),
    ]);
    setConceptos((c.data ?? []) as Concepto[]);
    setActividades((a.data ?? []) as any[]);
    setAlias(Object.fromEntries(((al.data ?? []) as any[]).map((x) => [x.alias_norm, x.concepto_id])));
  }
  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function asignar(nombre: string, conceptoId: string) {
    setError(null);
    setMsg(null);
    const k = norm(nombre);
    const { error } = conceptoId
      ? await supabase.from("pres_alias").upsert({ alias_norm: k, alias: nombre, concepto_id: conceptoId }, { onConflict: "alias_norm" })
      : await supabase.from("pres_alias").delete().eq("alias_norm", k);
    if (error) return setError(error.message);
    setAlias((a) => {
      const n = { ...a };
      if (conceptoId) n[k] = conceptoId;
      else delete n[k];
      return n;
    });
  }

  async function agregar() {
    setError(null);
    if (!nuevo.grupo.trim() || !nuevo.concepto.trim()) return setError("Escribe rubro y concepto.");
    const orden = Math.max(0, ...conceptos.map((c) => c.orden)) + 1;
    const { error } = await supabase.from("pres_conceptos").insert({ grupo: nuevo.grupo.trim().toUpperCase(), concepto: nuevo.concepto.trim().toUpperCase(), tipo: nuevo.tipo, orden });
    if (error) return setError(error.code === "23505" ? "Ya existe ese concepto en ese rubro." : error.message);
    setNuevo({ grupo: "", concepto: "", tipo: "directo" });
    setMsg("Concepto agregado. Para usarlo en un presupuesto, agrégalo desde “Editar presupuesto”.");
    cargar();
  }

  async function alternarActivo(c: Concepto) {
    const { error } = await supabase.from("pres_conceptos").update({ activo: !c.activo }).eq("id", c.id);
    if (error) setError(error.message);
    else cargar();
  }

  const opciones = conceptos.filter((c) => c.activo);

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <a href="/presupuestos" className="text-xs text-campo-500 hover:underline">
          ← Presupuestos
        </a>
        <h1 className="text-2xl font-semibold text-campo-900">Conceptos y actividades</h1>
        <p className="text-sm text-campo-600">Aquí defines a qué concepto del presupuesto se va cada actividad de nómina, para que los Excel se carguen solos por actividad.</p>
      </div>
      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {msg && <p className="rounded-md bg-campo-50 px-3 py-2 text-sm text-campo-700">{msg}</p>}

      <div className="card overflow-hidden">
        <div className="border-b border-campo-100 bg-campo-50 px-4 py-2.5 text-sm font-semibold text-campo-800">Actividad de nómina → concepto del presupuesto</div>
        <table className="w-full text-sm">
          <tbody>
            {actividades.map((a) => (
              <tr key={a.id} className="border-b border-campo-50">
                <td className="px-4 py-1.5">{a.nombre}</td>
                <td className="w-72 px-2 py-1.5">
                  <select className="input !py-1" value={alias[norm(a.nombre)] ?? ""} onChange={(e) => asignar(a.nombre, e.target.value)}>
                    <option value="">Sin asignar</option>
                    {opciones.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.grupo} · {c.concepto}
                      </option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-campo-100 bg-campo-50 px-4 py-2.5 text-sm font-semibold text-campo-800">Catálogo de conceptos</div>
        <div className="grid gap-2 border-b border-campo-100 p-4 sm:grid-cols-4">
          <input className="input" placeholder="Rubro (ej. INSUMOS)" value={nuevo.grupo} onChange={(e) => setNuevo({ ...nuevo, grupo: e.target.value })} />
          <input className="input" placeholder="Concepto" value={nuevo.concepto} onChange={(e) => setNuevo({ ...nuevo, concepto: e.target.value })} />
          <select className="input" value={nuevo.tipo} onChange={(e) => setNuevo({ ...nuevo, tipo: e.target.value })}>
            <option value="directo">Directo</option>
            <option value="indirecto">Indirecto</option>
          </select>
          <button className="btn-primary" onClick={agregar}>
            Agregar concepto
          </button>
        </div>
        <table className="w-full text-sm">
          <tbody>
            {conceptos.map((c) => (
              <tr key={c.id} className={`border-b border-campo-50 ${c.activo ? "" : "text-campo-300"}`}>
                <td className="px-4 py-1.5">{c.grupo}</td>
                <td className="px-2 py-1.5">{c.concepto}</td>
                <td className="px-2 py-1.5 text-xs">{c.tipo}</td>
                <td className="px-2 py-1.5 text-right">
                  <button className="text-xs text-campo-500 hover:underline" onClick={() => alternarActivo(c)}>
                    {c.activo ? "Desactivar" : "Activar"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
