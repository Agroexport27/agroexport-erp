"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { calcular, cargarTablero, DatosTablero, FilaGrupo, mxn, pctTxt, semaforo, COLOR_SEMAFORO, usd } from "@/lib/presupuestos";
import { BarraProgreso, BarrasPresupuesto, CurvaAcumulada, Dona, PALETA } from "@/components/presupuestos/Graficas";
import { generarPdfPresupuesto } from "@/lib/pdf/presupuesto";
import { generarExcelPresupuesto } from "@/lib/excel/presupuesto";

export default function TableroPresupuestoPage() {
  const { id } = useParams<{ id: string }>();
  const supabase = createClient();
  const [datos, setDatos] = useState<DatosTablero | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [moneda, setMoneda] = useState<"USD" | "MXN">("USD");
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());
  const [verMovs, setVerMovs] = useState(false);
  const [conceptosNombre, setConceptosNombre] = useState<Record<string, string>>({});

  async function cargar() {
    try {
      setDatos(await cargarTablero(supabase, id));
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => {
    cargar();
    supabase
      .from("pres_conceptos")
      .select("id, concepto, grupo")
      .then(({ data }) => {
        const m: Record<string, string> = {};
        for (const c of (data ?? []) as any[]) m[c.id] = `${c.grupo} · ${c.concepto}`;
        setConceptosNombre(m);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const calc = useMemo(() => (datos ? calcular(datos, desde || undefined, hasta || undefined) : null), [datos, desde, hasta]);

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!datos || !calc) return <p className="text-sm text-campo-500">Cargando…</p>;

  const tc = datos.pres.tipo_cambio;
  const k = moneda === "USD" ? 1 : tc;
  const fmt = (n: number) => (moneda === "USD" ? usd(n * k) : mxn(n * k));
  const fmt2 = (n: number) => (moneda === "USD" ? usd(n * k, 2) : mxn(n * k, 2));
  const t = calc.total;
  const estado = semaforo(t.pct, t.presupuestoUsd);

  const gruposDirectos = calc.grupos.filter((g) => g.tipo === "directo");
  const gruposIndirectos = calc.grupos.filter((g) => g.tipo === "indirecto");
  const movimientos = datos.gastos
    .filter((g) => (!desde || g.fecha >= desde) && (!hasta || g.fecha <= hasta))
    .sort((a, b) => (a.fecha < b.fecha ? 1 : -1))
    .slice(0, 60);

  function alternar(key: string) {
    const s = new Set(abiertos);
    s.has(key) ? s.delete(key) : s.add(key);
    setAbiertos(s);
  }

  const periodo = desde || hasta ? `${desde || "inicio"} a ${hasta || "hoy"}` : "Todo el ciclo";

  function tablaGrupos(titulo: string, grupos: FilaGrupo[], nota?: string) {
    const totP = grupos.reduce((s, g) => s + g.presupuestoUsd, 0);
    const totE = grupos.reduce((s, g) => s + g.ejercidoUsd, 0);
    return (
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-campo-100 bg-campo-50 px-4 py-2.5">
          <h3 className="text-sm font-semibold text-campo-800">{titulo}</h3>
          {nota && <span className="text-xs text-campo-500">{nota}</span>}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-campo-100 text-left text-xs text-campo-500">
              <th className="px-4 py-2 font-medium">Concepto</th>
              <th className="px-2 py-2 text-right font-medium">{moneda}/ha</th>
              <th className="px-2 py-2 text-right font-medium">Presupuesto</th>
              <th className="px-2 py-2 text-right font-medium">Ejercido</th>
              <th className="px-2 py-2 text-right font-medium">Disponible</th>
              <th className="px-4 py-2 font-medium">Avance</th>
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => {
              const key = `${g.tipo}|${g.grupo}`;
              const abierto = abiertos.has(key);
              return (
                <GrupoFilas key={key}>
                  <tr className="cursor-pointer border-b border-campo-50 bg-white font-medium hover:bg-campo-50" onClick={() => alternar(key)}>
                    <td className="px-4 py-2 text-campo-900">
                      <span className="mr-1.5 inline-block w-3 text-campo-400">{abierto ? "▾" : "▸"}</span>
                      {g.grupo}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-campo-600">{datos!.haCultivo > 0 ? fmt(g.presupuestoUsd / datos!.haCultivo) : "—"}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmt(g.presupuestoUsd)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{fmt(g.ejercidoUsd)}</td>
                    <td className="px-2 py-2 text-right tabular-nums" style={{ color: g.disponibleUsd < 0 ? COLOR_SEMAFORO.rojo : undefined }}>
                      {fmt(g.disponibleUsd)}
                    </td>
                    <td className="px-4 py-2">
                      <BarraProgreso pct={g.pct} presupuesto={g.presupuestoUsd} />
                    </td>
                  </tr>
                  {abierto &&
                    g.partidas.map((p) => (
                      <tr key={p.concepto.id} className="border-b border-campo-50 bg-campo-50/40 text-campo-700">
                        <td className="py-1.5 pl-10 pr-2">
                          {p.concepto.concepto}
                          {p.movimientos > 0 && <span className="ml-2 text-xs text-campo-400">{p.movimientos} mov.</span>}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{fmt2(p.usdPorHa)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{fmt(p.presupuestoUsd)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{fmt(p.ejercidoUsd)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums" style={{ color: p.disponibleUsd < 0 ? COLOR_SEMAFORO.rojo : undefined }}>
                          {fmt(p.disponibleUsd)}
                        </td>
                        <td className="px-4 py-1.5">
                          <BarraProgreso pct={p.pct} presupuesto={p.presupuestoUsd} />
                        </td>
                      </tr>
                    ))}
                </GrupoFilas>
              );
            })}
            <tr className="bg-campo-100/60 font-semibold">
              <td className="px-4 py-2">Total {titulo.toLowerCase()}</td>
              <td className="px-2 py-2 text-right tabular-nums">{datos!.haCultivo > 0 ? fmt(totP / datos!.haCultivo) : "—"}</td>
              <td className="px-2 py-2 text-right tabular-nums">{fmt(totP)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{fmt(totE)}</td>
              <td className="px-2 py-2 text-right tabular-nums">{fmt(totP - totE)}</td>
              <td className="px-4 py-2">
                <BarraProgreso pct={totP > 0 ? totE / totP : 0} presupuesto={totP} />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <a href="/presupuestos" className="text-xs text-campo-500 hover:underline">
            ← Presupuestos
          </a>
          <h1 className="text-2xl font-semibold text-campo-900">{datos.pres.nombre}</h1>
          <p className="mt-0.5 text-sm text-campo-600">
            Ciclo {datos.cicloClave} · {datos.cultivoNombre} · {datos.haCultivo.toLocaleString("es-MX", { maximumFractionDigits: 2 })} ha
            {datos.pres.hectareas_override != null && <span className="text-amber-700"> (capturadas a mano)</span>} · TC {tc.toFixed(2)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn-secondary" href={`/presupuestos/${id}/editar`}>
            Editar presupuesto
          </a>
          <a className="btn-secondary" href="/presupuestos/gastos">
            Capturar / importar gastos
          </a>
          <button
            className="btn-secondary"
            onClick={() => generarExcelPresupuesto(datos, calc, periodo)}
          >
            Excel
          </button>
          <button className="btn-primary" onClick={() => generarPdfPresupuesto(datos, calc, periodo, moneda)}>
            PDF
          </button>
        </div>
      </div>

      <div className="card flex flex-wrap items-end gap-4 p-3">
        <label className="text-xs text-campo-600">
          Desde
          <input type="date" className="input mt-1" value={desde} onChange={(e) => setDesde(e.target.value)} />
        </label>
        <label className="text-xs text-campo-600">
          Hasta
          <input type="date" className="input mt-1" value={hasta} onChange={(e) => setHasta(e.target.value)} />
        </label>
        {(desde || hasta) && (
          <button className="btn-secondary" onClick={() => (setDesde(""), setHasta(""))}>
            Todo el ciclo
          </button>
        )}
        <div className="ml-auto inline-flex overflow-hidden rounded-md border border-campo-200 text-sm">
          {(["USD", "MXN"] as const).map((m) => (
            <button key={m} onClick={() => setMoneda(m)} className={`px-3 py-2 ${moneda === m ? "bg-campo-600 text-white" : "bg-white text-campo-700"}`}>
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Presupuesto" valor={fmt(t.presupuestoUsd)} sub={`${fmt(calc.usdPorHaPresupuestado)}/ha`} />
        <Kpi titulo="Ejercido" valor={fmt(t.ejercidoUsd)} sub={`${fmt(calc.usdPorHaReal)}/ha real`} color={COLOR_SEMAFORO[estado]} />
        <Kpi titulo="Disponible" valor={fmt(t.disponibleUsd)} sub={t.disponibleUsd < 0 ? "Presupuesto excedido" : `${datos.haCultivo > 0 ? fmt(t.disponibleUsd / datos.haCultivo) : "—"}/ha`} color={t.disponibleUsd < 0 ? COLOR_SEMAFORO.rojo : undefined} />
        <Kpi titulo="Avance" valor={pctTxt(t.pct)} sub={`${fmt(calc.directo.ejercidoUsd)} directos · ${fmt(calc.indirecto.ejercidoUsd)} indirectos`} color={COLOR_SEMAFORO[estado]} />
      </div>

      {calc.sinConcepto > 0 && (
        <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          Hay {mxn(calc.sinConcepto)} en gastos de conceptos que no están en este presupuesto; no se están contando.
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <h3 className="mb-2 text-sm font-semibold text-campo-800">Presupuesto contra ejercido por rubro</h3>
          <BarrasPresupuesto
            formato={fmt}
            filas={calc.grupos.map((g) => ({
              nombre: g.grupo + (g.tipo === "indirecto" ? " (ind.)" : ""),
              presupuesto: g.presupuestoUsd * k,
              ejercido: g.ejercidoUsd * k,
            }))}
          />
        </div>
        <div className="space-y-4">
          <div className="card p-4">
            <h3 className="mb-2 text-sm font-semibold text-campo-800">Composición del presupuesto</h3>
            <Dona
              formato={(n) => fmt(n / k)}
              centro={{ titulo: "Total", valor: fmt(t.presupuestoUsd) }}
              partes={[
                { nombre: "Directos", valor: calc.directo.presupuestoUsd * k, color: PALETA.VERDE },
                { nombre: "Indirectos", valor: calc.indirecto.presupuestoUsd * k, color: PALETA.AZUL },
              ]}
            />
          </div>
          <div className="card p-4">
            <h3 className="mb-2 text-sm font-semibold text-campo-800">Gasto acumulado por semana</h3>
            <CurvaAcumulada
              formato={(n) => fmt(n / k)}
              limite={t.presupuestoUsd * k}
              puntos={calc.semanas.map((s) => ({ ...s, usd: s.usd * k, acumulado: s.acumulado * k }))}
            />
          </div>
        </div>
      </div>

      {tablaGrupos("Directos", gruposDirectos, "Se miden solo contra este cultivo")}
      {tablaGrupos(
        "Indirectos",
        gruposIndirectos,
        calc.factorIndirectos < 1
          ? `Prorrateados: este cultivo lleva ${(calc.factorIndirectos * 100).toFixed(1)}% de los indirectos del ciclo (${datos.haCultivo.toFixed(1)} de ${datos.haCiclo.toFixed(1)} ha)`
          : "El cultivo lleva el 100% de los indirectos del ciclo"
      )}

      {datos.haPorVariedad.length > 0 && (
        <p className="text-xs text-campo-500">
          Hectáreas tomadas del programa de siembra: {datos.haPorVariedad.map((v) => `${v.variedad} ${v.ha.toFixed(2)}`).join(" · ")}.
        </p>
      )}

      <div className="card">
        <button className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold text-campo-800" onClick={() => setVerMovs(!verMovs)}>
          <span>Movimientos del periodo ({movimientos.length}{movimientos.length === 60 ? "+" : ""})</span>
          <span className="text-campo-400">{verMovs ? "▾" : "▸"}</span>
        </button>
        {verMovs && (
          <div className="overflow-x-auto border-t border-campo-100">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-campo-500">
                  <th className="px-4 py-2 font-medium">Fecha</th>
                  <th className="px-2 py-2 font-medium">Concepto</th>
                  <th className="px-2 py-2 font-medium">Detalle</th>
                  <th className="px-2 py-2 text-right font-medium">Pesos</th>
                  <th className="px-4 py-2 text-right font-medium">{moneda === "USD" ? "USD" : "MXN"} (al TC)</th>
                </tr>
              </thead>
              <tbody>
                {movimientos.map((g) => (
                  <tr key={g.id} className="border-t border-campo-50">
                    <td className="px-4 py-1.5 tabular-nums">{g.fecha.split("-").reverse().join("/")}</td>
                    <td className="px-2 py-1.5">{conceptosNombre[g.concepto_id] ?? "—"}</td>
                    <td className="px-2 py-1.5 text-campo-600">{g.descripcion ?? ""}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{mxn(g.monto_mxn, 2)}</td>
                    <td className="px-4 py-1.5 text-right tabular-nums">{moneda === "USD" ? usd(g.monto_mxn / tc, 2) : mxn(g.monto_mxn, 2)}</td>
                  </tr>
                ))}
                {movimientos.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-campo-500">
                      Sin movimientos en este periodo.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <p className="px-4 py-2 text-xs text-campo-500">Los gastos indirectos se muestran completos; en el tablero solo cuenta la parte proporcional a este cultivo.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function GrupoFilas({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function Kpi({ titulo, valor, sub, color }: { titulo: string; valor: string; sub?: string; color?: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs uppercase tracking-wide text-campo-500">{titulo}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums" style={{ color: color ?? "#1f2d24" }}>
        {valor}
      </p>
      {sub && <p className="mt-0.5 text-xs text-campo-500">{sub}</p>}
    </div>
  );
}
