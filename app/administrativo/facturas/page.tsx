"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { dinero, fechaMx, norm } from "@/lib/administrativo";
import { fechaLocalHoy } from "@/lib/fechaLocal";
import { traerTodo } from "@/lib/utils/traerTodo";
import FacturaForm, { FacturaEdit } from "@/components/administrativo/FacturaForm";

const COLOR_PAGO: Record<string, string> = {
  PENDIENTE: "bg-yellow-100 text-yellow-800",
  ABONADA: "bg-blue-100 text-blue-800",
  LIQUIDADA: "bg-green-100 text-green-800",
  CANCELADA: "bg-gray-100 text-gray-600",
};
const COLOR_EST: Record<string, string> = {
  RECIBIDA: "bg-campo-50 text-campo-700",
  REVISADA: "bg-emerald-50 text-emerald-700",
  CANCELADA: "bg-gray-100 text-gray-500",
};

const diasEntre = (a: string, b: string) => Math.round((new Date(b + "T12:00:00").getTime() - new Date(a + "T12:00:00").getTime()) / 86400000);

export default function FacturasPage() {
  const supabase = createClient();
  const hoy = fechaLocalHoy();
  const [tab, setTab] = useState<"facturas" | "sinfactura">("facturas");
  const [facturas, setFacturas] = useState<any[]>([]);
  const [provs, setProvs] = useState<Record<string, string>>({});
  const [ocPorFactura, setOcPorFactura] = useState<Record<string, { id: string; folio: string }[]>>({});
  const [ocsSin, setOcsSin] = useState<any[]>([]);
  const [lineasOc, setLineasOc] = useState<Record<string, any[]>>({});
  const [ocAbierta, setOcAbierta] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<"TODAS" | "PENDIENTE" | "ABONADA" | "LIQUIDADA" | "VENCIDAS">("TODAS");
  const [busqueda, setBusqueda] = useState("");
  const [abierta, setAbierta] = useState<string | null>(null);
  const [pagos, setPagos] = useState<Record<string, any[]>>({});
  const [form, setForm] = useState<{ edit?: FacturaEdit | null; inicial?: { proveedor_id?: string; oc_id?: string } } | null>(null);
  const [abono, setAbono] = useState({ fecha: hoy, monto: "", forma: "TRANSFERENCIA", referencia: "" });
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function cargar() {
    setLoading(true);
    const [fRes, pRes, lRes, oRes] = await Promise.all([
      traerTodo((d, h) => supabase.from("adm_facturas_resumen").select("*").order("fecha_factura", { ascending: false }).order("id").range(d, h)),
      supabase.from("adm_proveedores").select("id, nombre"),
      traerTodo((d, h) => supabase.from("adm_factura_oc").select("factura_id, oc_id, adm_ordenes_compra(folio)").order("factura_id").order("oc_id").range(d, h)),
      traerTodo((d, h) =>
        supabase
          .from("adm_ordenes_compra")
          .select("id, folio, fecha, proveedor_id, proveedor_nombre, subtotal, ieps, iva, total, moneda, estatus, solicitante, condiciones_pago, notas")
          .neq("estatus", "CANCELADA")
          .order("fecha", { ascending: false })
          .order("id")
          .range(d, h)
      ),
    ]);
    if (fRes.error || lRes.error || oRes.error) setError(String(fRes.error ?? lRes.error ?? oRes.error));
    setFacturas((fRes.data ?? []).map((x: any) => ({ ...x, total: Number(x.total), pagado: Number(x.pagado), saldo: Number(x.saldo) })));
    setProvs(Object.fromEntries(((pRes.data ?? []) as any[]).map((p) => [p.id, p.nombre])));
    const m: Record<string, { id: string; folio: string }[]> = {};
    const ligadas = new Set<string>();
    for (const l of (lRes.data ?? []) as any[]) {
      (m[l.factura_id] = m[l.factura_id] ?? []).push({ id: l.oc_id, folio: l.adm_ordenes_compra?.folio ?? "?" });
      ligadas.add(l.oc_id);
    }
    setOcPorFactura(m);
    const sin = ((oRes.data ?? []) as any[]).filter((o) => !ligadas.has(o.id));
    setOcsSin(sin);
    // conceptos de las OC sin factura (para ver el desglose al picarle)
    const mapaL: Record<string, any[]> = {};
    for (let i = 0; i < sin.length; i += 80) {
      const { data: lin } = await supabase
        .from("adm_oc_lineas")
        .select("id, oc_id, descripcion, cantidad, unidad, precio_unitario, cantidad_recibida, orden")
        .in("oc_id", sin.slice(i, i + 80).map((o) => o.id))
        .order("orden");
      for (const l of (lin ?? []) as any[]) (mapaL[l.oc_id] = mapaL[l.oc_id] ?? []).push(l);
    }
    setLineasOc(mapaL);
    setLoading(false);
  }
  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function cargarPagos(id: string) {
    const { data } = await supabase.from("adm_factura_pagos").select("*").eq("factura_id", id).order("fecha").order("created_at");
    setPagos((p) => ({ ...p, [id]: data ?? [] }));
  }

  function abrirOCerrar(f: any) {
    if (abierta === f.id) return setAbierta(null);
    setAbierta(f.id);
    setError(null);
    setMensaje(null);
    setAbono({ fecha: hoy, monto: f.saldo > 0 ? String(f.saldo) : "", forma: "TRANSFERENCIA", referencia: "" });
    cargarPagos(f.id);
  }

  async function verPdf(f: any) {
    if (!f.pdf_path) return;
    const w = window.open("", "_blank");
    const { data, error } = await supabase.storage.from("administrativo").createSignedUrl(f.pdf_path, 300);
    if (error || !data) {
      w?.close();
      return setError("No se pudo abrir el PDF: " + (error?.message ?? ""));
    }
    if (w) w.location.href = data.signedUrl;
    else window.location.href = data.signedUrl;
  }

  async function guardarAbono(f: any) {
    setError(null);
    setMensaje(null);
    const monto = Number(String(abono.monto).replace(/[$,\s]/g, ""));
    if (!(monto > 0)) return setError("Escribe el monto del abono.");
    if (monto > f.saldo + 0.01) return setError(`El abono (${dinero(monto, f.moneda)}) es mayor que el saldo (${dinero(f.saldo, f.moneda)}).`);
    const { error } = await supabase.from("adm_factura_pagos").insert({
      factura_id: f.id,
      fecha: abono.fecha,
      monto,
      forma: abono.forma,
      referencia: abono.referencia.trim() || null,
    });
    if (error) return setError(error.message);
    setMensaje(monto >= f.saldo - 0.01 ? "Factura liquidada." : "Abono registrado.");
    await cargar();
    await cargarPagos(f.id);
    setAbono({ fecha: hoy, monto: "", forma: "TRANSFERENCIA", referencia: "" });
  }

  async function borrarPago(f: any, p: any) {
    if (!confirm(`¿Eliminar el abono de ${dinero(Number(p.monto), f.moneda)}?`)) return;
    const { error } = await supabase.from("adm_factura_pagos").delete().eq("id", p.id);
    if (error) return setError(error.message);
    await cargar();
    await cargarPagos(f.id);
  }

  async function cambiarEstatus(f: any, estatus: string) {
    const { error } = await supabase.from("adm_facturas").update({ estatus }).eq("id", f.id);
    if (error) return setError(error.message);
    cargar();
  }

  async function editar(f: any) {
    setForm({
      edit: {
        id: f.id,
        proveedor_id: f.proveedor_id,
        folio: f.folio,
        uuid_fiscal: f.uuid_fiscal,
        fecha_factura: f.fecha_factura,
        fecha_recepcion: f.fecha_recepcion,
        moneda: f.moneda,
        subtotal: Number(f.subtotal),
        iva: Number(f.iva),
        total: f.total,
        condicion: f.condicion,
        dias_credito: f.dias_credito,
        estatus: f.estatus,
        pdf_path: f.pdf_path,
        pdf_nombre: f.pdf_nombre,
        notas: f.notas,
        oc_ids: (ocPorFactura[f.id] ?? []).map((o) => o.id),
      },
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function eliminar(f: any) {
    if (!confirm(`¿Eliminar la factura ${f.folio} de ${provs[f.proveedor_id]}? Se borran también sus abonos y el PDF. No se puede deshacer.`)) return;
    const { error } = await supabase.from("adm_facturas").delete().eq("id", f.id);
    if (error) return setError(error.message);
    if (f.pdf_path) await supabase.storage.from("administrativo").remove([f.pdf_path]);
    setAbierta(null);
    setMensaje("Factura eliminada.");
    cargar();
  }

  // ---------- derivados ----------
  const activas = facturas.filter((f) => f.estatus !== "CANCELADA");
  const kpis = useMemo(() => {
    const por: Record<string, { saldo: number; vencido: number; proximo: number }> = {};
    for (const f of activas) {
      if (f.saldo <= 0.009) continue;
      const k = (por[f.moneda] = por[f.moneda] ?? { saldo: 0, vencido: 0, proximo: 0 });
      k.saldo += f.saldo;
      if (f.fecha_vencimiento < hoy) k.vencido += f.saldo;
      else if (diasEntre(hoy, f.fecha_vencimiento) <= 7) k.proximo += f.saldo;
    }
    return por;
  }, [activas, hoy]);

  const visibles = facturas.filter((f) => {
    if (filtro === "VENCIDAS" ? !f.vencida : filtro !== "TODAS" && f.estado_pago !== filtro) return false;
    if (busqueda.trim()) {
      const q = norm(busqueda);
      const hay = norm(`${f.folio} ${provs[f.proveedor_id] ?? ""} ${(ocPorFactura[f.id] ?? []).map((o) => o.folio).join(" ")}`);
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const sinVisibles = ocsSin.filter((o) => !busqueda.trim() || norm(`${o.folio} ${o.proveedor_nombre ?? ""}`).includes(norm(busqueda)));

  const chip = (k: typeof filtro, t: string) => (
    <button key={k} onClick={() => setFiltro(k)} className={`rounded-full px-3 py-1 text-xs ${filtro === k ? "bg-campo-600 text-white" : "bg-white text-campo-700 ring-1 ring-campo-200"}`}>
      {t}
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <a href="/administrativo" className="text-xs text-campo-500 hover:underline">
            ← Administrativo
          </a>
          <h1 className="text-2xl font-semibold text-campo-900">Facturas</h1>
          <p className="text-sm text-campo-600">Facturas de proveedores ligadas a órdenes de compra, con su PDF, condiciones de pago y abonos.</p>
        </div>
        <button className="btn-primary" onClick={() => (setForm({}), window.scrollTo({ top: 0, behavior: "smooth" }))}>
          + Nueva factura
        </button>
      </div>

      {form && (
        <FacturaForm
          key={form.edit?.id ?? `${form.inicial?.oc_id ?? "nueva"}`}
          edit={form.edit}
          inicial={form.inicial}
          onCancelar={() => setForm(null)}
          onGuardada={(m) => {
            setForm(null);
            setMensaje(m);
            cargar();
          }}
        />
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi titulo="Por pagar" valor={Object.entries(kpis).map(([m, k]) => dinero(k.saldo, m)).join(" + ") || "$0.00"} />
        <Kpi titulo="Vencido" rojo valor={Object.entries(kpis).map(([m, k]) => dinero(k.vencido, m)).join(" + ") || "$0.00"} />
        <Kpi titulo="Vence en 7 días" valor={Object.entries(kpis).map(([m, k]) => dinero(k.proximo, m)).join(" + ") || "$0.00"} />
        <button className="text-left" onClick={() => setTab("sinfactura")}>
          <Kpi titulo="OC sin factura" rojo={ocsSin.length > 0} valor={String(ocsSin.length)} sub="Ver cuáles" />
        </button>
      </div>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {mensaje && <p className="rounded-md bg-campo-50 px-3 py-2 text-sm text-campo-700">{mensaje}</p>}

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex overflow-hidden rounded-md border border-campo-200 text-sm">
          {(["facturas", "sinfactura"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`px-4 py-2 ${tab === t ? "bg-campo-600 text-white" : "bg-white text-campo-700"}`}>
              {t === "facturas" ? `Facturas (${facturas.length})` : `OC sin factura (${ocsSin.length})`}
            </button>
          ))}
        </div>
        <input className="input !w-64" placeholder="Buscar folio, proveedor u OC…" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
        {tab === "facturas" && (
          <div className="flex flex-wrap gap-1.5">
            {chip("TODAS", "Todas")}
            {chip("PENDIENTE", "Pendientes")}
            {chip("ABONADA", "Abonadas")}
            {chip("LIQUIDADA", "Liquidadas")}
            {chip("VENCIDAS", "Vencidas")}
          </div>
        )}
      </div>

      {loading && <p className="text-sm text-campo-500">Cargando…</p>}

      {tab === "sinfactura" && !loading && (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-campo-50 text-left text-xs text-campo-500">
              <tr>
                <th className="px-4 py-2 font-medium">OC</th>
                <th className="px-2 py-2 font-medium">Fecha</th>
                <th className="px-2 py-2 font-medium">Proveedor</th>
                <th className="px-2 py-2 font-medium">Estatus</th>
                <th className="px-2 py-2 text-right font-medium">Total</th>
                <th className="px-2 py-2 text-right font-medium">Días</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {sinVisibles.map((o) => {
                const abierta = ocAbierta === o.id;
                const lineas = lineasOc[o.id] ?? [];
                return (
                  <Fragment key={o.id}>
                    <tr className="cursor-pointer border-t border-campo-50 hover:bg-campo-50" onClick={() => setOcAbierta(abierta ? null : o.id)}>
                      <td className="px-4 py-2 font-medium">
                        <span className="mr-1.5 inline-block w-3 text-campo-400">{abierta ? "▾" : "▸"}</span>
                        <a className="hover:underline" href={`/administrativo/ordenes/${o.id}`} onClick={(e) => e.stopPropagation()}>
                          {o.folio}
                        </a>
                      </td>
                      <td className="px-2 py-2">{fechaMx(o.fecha)}</td>
                      <td className="px-2 py-2">{o.proveedor_nombre ?? "—"}</td>
                      <td className="px-2 py-2 text-xs">{o.estatus}</td>
                      <td className="px-2 py-2 text-right tabular-nums">{dinero(Number(o.total), o.moneda)}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-campo-500">{o.fecha ? diasEntre(o.fecha, hoy) : "—"}</td>
                      <td className="px-2 py-2 text-right">
                        <button
                          className="btn-secondary !py-1 text-xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            setForm({ inicial: { proveedor_id: o.proveedor_id ?? undefined, oc_id: o.id } });
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          Registrar factura
                        </button>
                      </td>
                    </tr>
                    {abierta && (
                      <tr className="bg-campo-50/50">
                        <td colSpan={7} className="px-4 pb-3 pt-1">
                          <table className="w-full text-xs">
                            <thead className="text-left text-campo-500">
                              <tr>
                                <th className="py-1 pr-2 font-medium">Concepto</th>
                                <th className="px-2 py-1 text-right font-medium">Cantidad</th>
                                <th className="px-2 py-1 text-right font-medium">Recibido</th>
                                <th className="px-2 py-1 text-right font-medium">Precio</th>
                                <th className="py-1 pl-2 text-right font-medium">Importe</th>
                              </tr>
                            </thead>
                            <tbody>
                              {lineas.map((l) => (
                                <tr key={l.id} className="border-t border-campo-100">
                                  <td className="py-1 pr-2 text-campo-800">{l.descripcion}</td>
                                  <td className="px-2 py-1 text-right tabular-nums">
                                    {Number(l.cantidad).toLocaleString("es-MX")} {l.unidad ?? ""}
                                  </td>
                                  <td className="px-2 py-1 text-right tabular-nums text-campo-600">{Number(l.cantidad_recibida ?? 0).toLocaleString("es-MX")}</td>
                                  <td className="px-2 py-1 text-right tabular-nums">{dinero(Number(l.precio_unitario) || 0, o.moneda)}</td>
                                  <td className="py-1 pl-2 text-right tabular-nums">{dinero((Number(l.cantidad) || 0) * (Number(l.precio_unitario) || 0), o.moneda)}</td>
                                </tr>
                              ))}
                              {lineas.length === 0 && (
                                <tr>
                                  <td colSpan={5} className="py-2 text-campo-500">
                                    Esta orden no tiene conceptos capturados.
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                          <p className="mt-1.5 text-right text-xs text-campo-600">
                            Subtotal {dinero(Number(o.subtotal), o.moneda)} · {Number(o.ieps) > 0 && <>IEPS {dinero(Number(o.ieps), o.moneda)} · </>}IVA {dinero(Number(o.iva), o.moneda)} · <b className="text-campo-900">Total {dinero(Number(o.total), o.moneda)}</b>
                          </p>
                          {(o.solicitante || o.condiciones_pago || o.notas) && (
                            <p className="text-xs text-campo-500">
                              {o.solicitante && <>Solicitó: {o.solicitante}. </>}
                              {o.condiciones_pago && <>Condiciones: {o.condiciones_pago}. </>}
                              {o.notas && <>Notas: {o.notas}</>}
                            </p>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
              {sinVisibles.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-campo-500">
                    Todas las órdenes de compra tienen factura.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "facturas" && !loading && (
        <div className="space-y-2">
          {visibles.map((f) => {
            const open = abierta === f.id;
            const restantes = diasEntre(hoy, f.fecha_vencimiento);
            return (
              <div key={f.id} className="card overflow-hidden">
                <button className="grid w-full grid-cols-2 items-center gap-2 px-4 py-3 text-left hover:bg-campo-50 md:grid-cols-[1.1fr_1.6fr_1fr_1fr_1fr_auto]" onClick={() => abrirOCerrar(f)}>
                  <span>
                    <span className="font-semibold text-campo-900">{f.folio}</span>
                    <span className={`ml-2 rounded-full px-2 py-0.5 text-[10px] ${COLOR_EST[f.estatus]}`}>{f.estatus}</span>
                  </span>
                  <span className="truncate text-sm text-campo-700">{provs[f.proveedor_id] ?? "—"}</span>
                  <span className="text-xs text-campo-600">
                    {f.condicion === "CONTADO" ? "Contado" : `Crédito ${f.dias_credito} días`}
                    <br />
                    <span className={f.vencida ? "font-medium text-red-600" : ""}>
                      Vence {fechaMx(f.fecha_vencimiento)}
                      {f.saldo > 0.009 && f.estatus !== "CANCELADA" && ` (${restantes < 0 ? `vencida hace ${-restantes} d` : restantes === 0 ? "hoy" : `en ${restantes} d`})`}
                    </span>
                  </span>
                  <span className="text-sm tabular-nums">{dinero(f.total, f.moneda)}</span>
                  <span className="text-xs text-campo-600">
                    Abonado {dinero(f.pagado, f.moneda)}
                    <br />
                    Saldo <b className="text-campo-800">{dinero(f.saldo, f.moneda)}</b>
                  </span>
                  <span className={`justify-self-end rounded-full px-2.5 py-1 text-xs font-medium ${COLOR_PAGO[f.estado_pago]}`}>{f.estado_pago}</span>
                </button>

                {open && (
                  <div className="space-y-3 border-t border-campo-100 bg-campo-50/40 px-4 py-3 text-sm">
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-campo-700">
                      <span>Fecha factura: {fechaMx(f.fecha_factura)}</span>
                      <span>Recibida: {fechaMx(f.fecha_recepcion)}</span>
                      <span>
                        Subtotal {dinero(Number(f.subtotal), f.moneda)} · IVA {dinero(Number(f.iva), f.moneda)}
                      </span>
                      {f.uuid_fiscal && <span className="text-xs text-campo-500">UUID {f.uuid_fiscal}</span>}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-campo-600">OC:</span>
                      {(ocPorFactura[f.id] ?? []).length === 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">sin OC ligada</span>}
                      {(ocPorFactura[f.id] ?? []).map((o) => (
                        <a key={o.id} href={`/administrativo/ordenes/${o.id}`} className="rounded-full bg-white px-2.5 py-0.5 text-xs ring-1 ring-campo-200 hover:bg-campo-50">
                          {o.folio}
                        </a>
                      ))}
                    </div>
                    {f.notas && <p className="text-campo-600">Notas: {f.notas}</p>}

                    <div className="flex flex-wrap gap-2">
                      {f.pdf_path ? (
                        <button className="btn-secondary !py-1" onClick={() => verPdf(f)}>
                          Ver PDF
                        </button>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2 py-1 text-xs text-amber-800">Sin PDF (súbelo con “Editar”)</span>
                      )}
                      <button className="btn-secondary !py-1" onClick={() => editar(f)}>
                        Editar
                      </button>
                      {f.estatus === "RECIBIDA" && (
                        <button className="btn-secondary !py-1" onClick={() => cambiarEstatus(f, "REVISADA")}>
                          Marcar revisada
                        </button>
                      )}
                      {f.estatus === "REVISADA" && (
                        <button className="btn-secondary !py-1" onClick={() => cambiarEstatus(f, "RECIBIDA")}>
                          Regresar a recibida
                        </button>
                      )}
                      {f.estatus !== "CANCELADA" ? (
                        <button className="btn-secondary !py-1" onClick={() => confirm("¿Cancelar esta factura? Deja de contar en lo que se debe.") && cambiarEstatus(f, "CANCELADA")}>
                          Cancelar factura
                        </button>
                      ) : (
                        <button className="btn-secondary !py-1" onClick={() => cambiarEstatus(f, "RECIBIDA")}>
                          Reactivar
                        </button>
                      )}
                      <button className="btn-danger !py-1 ml-auto" onClick={() => eliminar(f)}>
                        Eliminar
                      </button>
                    </div>

                    <div className="rounded-md border border-campo-100 bg-white">
                      <p className="border-b border-campo-100 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-campo-500">Abonos</p>
                      {(pagos[f.id] ?? []).length === 0 && <p className="px-3 py-3 text-xs text-campo-500">Sin abonos todavía.</p>}
                      {(pagos[f.id] ?? []).map((p) => (
                        <div key={p.id} className="flex items-center gap-3 border-b border-campo-50 px-3 py-1.5 text-sm">
                          <span className="w-24 tabular-nums">{fechaMx(p.fecha)}</span>
                          <span className="w-28 tabular-nums font-medium">{dinero(Number(p.monto), f.moneda)}</span>
                          <span className="text-xs text-campo-600">{p.forma}</span>
                          <span className="text-xs text-campo-500">{p.referencia}</span>
                          <button className="ml-auto text-campo-300 hover:text-red-600" title="Eliminar abono" onClick={() => borrarPago(f, p)}>
                            ✕
                          </button>
                        </div>
                      ))}
                      {f.estatus !== "CANCELADA" && f.saldo > 0.009 && (
                        <div className="grid gap-2 p-3 sm:grid-cols-5">
                          <input type="date" className="input" value={abono.fecha} onChange={(e) => setAbono({ ...abono, fecha: e.target.value })} />
                          <input className="input" inputMode="decimal" placeholder="Monto" value={abono.monto} onChange={(e) => setAbono({ ...abono, monto: e.target.value })} />
                          <select className="input" value={abono.forma} onChange={(e) => setAbono({ ...abono, forma: e.target.value })}>
                            <option value="TRANSFERENCIA">Transferencia</option>
                            <option value="EFECTIVO">Efectivo</option>
                            <option value="CHEQUE">Cheque</option>
                            <option value="OTRO">Otro</option>
                          </select>
                          <input className="input" placeholder="Referencia (opcional)" value={abono.referencia} onChange={(e) => setAbono({ ...abono, referencia: e.target.value })} />
                          <button className="btn-primary" onClick={() => guardarAbono(f)}>
                            {Number(abono.monto) >= f.saldo - 0.01 ? "Liquidar" : "Registrar abono"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {visibles.length === 0 && <p className="py-8 text-center text-sm text-campo-500">No hay facturas con ese filtro.</p>}
        </div>
      )}
    </div>
  );
}

function Kpi({ titulo, valor, sub, rojo }: { titulo: string; valor: string; sub?: string; rojo?: boolean }) {
  return (
    <div className="card p-4">
      <p className="text-xs uppercase tracking-wide text-campo-500">{titulo}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums ${rojo ? "text-red-600" : "text-campo-900"}`}>{valor}</p>
      {sub && <p className="text-xs text-campo-500">{sub}</p>}
    </div>
  );
}
