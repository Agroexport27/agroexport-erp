"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { dinero, fechaMx } from "@/lib/administrativo";
import { fechaLocalHoy } from "@/lib/fechaLocal";
import { generarPdfOrdenCompra } from "@/lib/pdf/ordenCompra";

const COLOR: Record<string, string> = {
  PENDIENTE: "bg-yellow-100 text-yellow-800",
  PARCIAL: "bg-blue-100 text-blue-800",
  COMPLETADA: "bg-green-100 text-green-800",
  CANCELADA: "bg-gray-100 text-gray-600",
};

export default function OrdenesCompraPage() {
  const supabase = createClient();
  const router = useRouter();
  const [filas, setFilas] = useState<any[]>([]);
  const [lineasPor, setLineasPor] = useState<Record<string, any[]>>({});
  const [campos, setCampos] = useState<{ id: string; nombre: string }[]>([]);
  const [filtro, setFiltro] = useState<"ABIERTAS" | "COMPLETADA" | "TODAS">("ABIERTAS");
  const [busqueda, setBusqueda] = useState("");
  const [abierta, setAbierta] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);

  // Recepción de la orden abierta
  const [recFecha, setRecFecha] = useState(fechaLocalHoy());
  const [recCampo, setRecCampo] = useState("");
  const [recCant, setRecCant] = useState<Record<string, string>>({});
  const [trabajando, setTrabajando] = useState(false);

  async function cargar() {
    setLoading(true);
    let q = supabase
      .from("adm_ordenes_compra")
      .select("*, adm_solicitudes:solicitud_id(folio)")
      .order("created_at", { ascending: false })
      .limit(500);
    if (filtro === "ABIERTAS") q = q.in("estatus", ["PENDIENTE", "PARCIAL"]);
    if (filtro === "COMPLETADA") q = q.eq("estatus", "COMPLETADA");
    const { data, error } = await q;
    if (error) {
      setError(error.message);
      setLoading(false);
      return;
    }
    setFilas(data ?? []);
    const ids = (data ?? []).map((o: any) => o.id);
    if (ids.length > 0) {
      const { data: lin } = await supabase
        .from("adm_oc_lineas")
        .select("*")
        .in("oc_id", ids)
        .order("orden");
      const mapa: Record<string, any[]> = {};
      for (const l of (lin ?? []) as any[]) (mapa[l.oc_id] = mapa[l.oc_id] ?? []).push(l);
      setLineasPor(mapa);
    } else setLineasPor({});
    setLoading(false);
  }

  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtro]);

  useEffect(() => {
    supabase
      .from("campos")
      .select("id, nombre")
      .eq("activo", true)
      .order("nombre")
      .then(({ data }) => setCampos(data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function abrirOCerrar(o: any) {
    if (abierta === o.id) {
      setAbierta(null);
      return;
    }
    setAbierta(o.id);
    setRecFecha(fechaLocalHoy());
    setRecCampo(o.campo_id ?? "");
    setRecCant({});
    setError(null);
    setMensaje(null);
  }

  // PDF directo desde la lista (con los datos guardados de la orden)
  function descargarPdf(o: any) {
    generarPdfOrdenCompra({
      folio: o.folio,
      fecha: o.fecha,
      estatus: o.estatus,
      solicitudFolio: o.adm_solicitudes?.folio ?? null,
      proveedor: {
        nombre: o.proveedor_nombre ?? "",
        rfc: o.proveedor_rfc,
        contacto: o.proveedor_contacto,
        direccion: o.proveedor_direccion,
      },
      solicitante: o.solicitante,
      campo: campos.find((c) => c.id === o.campo_id)?.nombre ?? null,
      fechaEntrega: o.fecha_entrega,
      lugarEntrega: o.lugar_entrega,
      condicionesPago: o.condiciones_pago,
      moneda: o.moneda,
      ivaPct: Number(o.iva_pct) || 0,
      iepsPct: Number(o.ieps_pct) || 0,
      notas: o.notas,
      autorizo: o.autorizada_nombre ?? null,
      autorizoFecha: o.autorizada_at ? String(o.autorizada_at).slice(0, 10) : null,
      lineas: (lineasPor[o.id] ?? []).map((l) => ({
        descripcion: l.descripcion,
        cantidad: Number(l.cantidad),
        unidad: l.unidad ?? "",
        precio: Number(l.precio_unitario) || 0,
      })),
    });
  }

  // Quita un concepto de la orden (aunque ya esté autorizada); solo si no tiene recepciones.
  async function quitarConcepto(o: any, l: any) {
    setError(null);
    setMensaje(null);
    if (Number(l.cantidad_recibida) > 0) {
      setError("Ese concepto ya tiene recepciones. Elimina primero la recepción (desde \"Abrir\").");
      return;
    }
    if ((lineasPor[o.id] ?? []).length <= 1) {
      setError("Es el único concepto de la orden. Si ya no se compra, cancela o elimina la orden.");
      return;
    }
    if (!confirm(`¿Quitar "${l.descripcion}" de la orden ${o.folio}?`)) return;
    const { error } = await supabase.from("adm_oc_lineas").delete().eq("id", l.id);
    if (error) {
      setError(error.message);
      return;
    }
    await supabase.rpc("adm_recalcular_totales_oc", { p_oc: o.id });
    await supabase.rpc("adm_recalcular_estatus_oc", { p_oc: o.id });
    setMensaje(`Se quitó el concepto de ${o.folio}.`);
    cargar();
  }

  async function nueva() {
    const { data, error } = await supabase.from("adm_ordenes_compra").insert({}).select("id").single();
    if (error || !data) {
      setError(error?.message ?? "No se pudo crear");
      return;
    }
    router.push(`/administrativo/ordenes/${data.id}`);
  }

  // Registra lo recibido (parcial o todo lo pendiente) y recalcula el estatus.
  async function recibir(o: any, todoPendiente: boolean) {
    setError(null);
    setMensaje(null);
    const lineas = lineasPor[o.id] ?? [];
    const items = lineas
      .map((l) => {
        const falta = Math.max(Number(l.cantidad) - Number(l.cantidad_recibida), 0);
        const cant = todoPendiente ? falta : parseFloat(recCant[l.id] ?? "");
        return { linea: l, cantidad: cant };
      })
      .filter((x) => x.cantidad > 0);

    // Orden sin nada pendiente (o sin conceptos): solo se marca como completada.
    if (todoPendiente && items.length === 0) {
      if (!confirm(`¿Marcar la orden ${o.folio} como completada?`)) return;
      setTrabajando(true);
      const { error } = await supabase.from("adm_ordenes_compra").update({ estatus: "COMPLETADA" }).eq("id", o.id);
      setTrabajando(false);
      if (error) setError(error.message);
      else {
        setMensaje(`Orden ${o.folio} completada.`);
        cargar();
      }
      return;
    }
    if (items.length === 0) {
      setError("Captura la cantidad recibida de al menos un concepto.");
      return;
    }
    if (items.some((x) => x.linea.tipo_item !== "libre") && !recCampo) {
      setError("Elige el campo al que entra el inventario.");
      return;
    }
    if (
      todoPendiente &&
      !confirm(`¿Completar la orden ${o.folio}? Se registra la recepción de todo lo pendiente y lo de agroquímicos / empaque entra al inventario.`)
    )
      return;

    setTrabajando(true);
    const { error } = await supabase.rpc("adm_recibir_oc", {
      p_oc: o.id,
      p_fecha: recFecha,
      p_campo: recCampo || null,
      p_lineas: items.map((x) => ({ linea_id: x.linea.id, cantidad: x.cantidad })),
      p_obs: null,
    });
    setTrabajando(false);
    if (error) {
      setError(error.message);
      return;
    }
    setRecCant({});
    setMensaje(todoPendiente ? `Orden ${o.folio} completada.` : `Recepción registrada en ${o.folio}.`);
    cargar();
  }

  const q = busqueda.trim().toLowerCase();
  const visibles = filas.filter(
    (o) =>
      !q ||
      o.folio?.toLowerCase().includes(q) ||
      o.proveedor_nombre?.toLowerCase().includes(q) ||
      o.adm_solicitudes?.folio?.toLowerCase().includes(q)
  );

  return (
    <div>
      <h1 className="text-2xl font-semibold text-campo-900">Órdenes de compra</h1>
      <p className="mb-4 text-sm text-campo-600">
        Se generan solas al autorizar una solicitud, o puedes crear una directa. Pica una orden para ver sus conceptos y completarla.
      </p>
      {error && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>
      )}
      {mensaje && (
        <div className="mb-4 rounded-md border border-campo-200 bg-campo-50 px-4 py-2 text-sm text-campo-700">{mensaje}</div>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button className="btn-primary" onClick={nueva}>
          + Nueva orden de compra
        </button>
        {(["ABIERTAS", "COMPLETADA", "TODAS"] as const).map((f) => (
          <button key={f} className={filtro === f ? "btn-primary" : "btn-secondary"} onClick={() => setFiltro(f)}>
            {f === "ABIERTAS" ? "Pendientes / parciales" : f === "COMPLETADA" ? "Completadas" : "Todas"}
          </button>
        ))}
        <input
          className="input max-w-xs"
          placeholder="Buscar folio o proveedor"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
      </div>

      {loading && <p className="text-sm text-campo-400">Cargando…</p>}
      {!loading && visibles.length === 0 && <p className="text-sm text-campo-400">Sin órdenes.</p>}

      {visibles.map((o) => {
        const lin = lineasPor[o.id] ?? [];
        const esAbierta = abierta === o.id;
        const puedeCompletar = o.estatus !== "COMPLETADA" && o.estatus !== "CANCELADA";
        return (
          <div key={o.id} className="card mb-2 overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 px-4 py-2">
              <button className="text-left" onClick={() => abrirOCerrar(o)}>
                <span className="text-sm font-semibold text-campo-900">{o.folio}</span>
                <span className="ml-2 text-xs text-campo-500">
                  {fechaMx(o.fecha)} · {o.proveedor_nombre || "Sin proveedor"}
                  {o.adm_solicitudes?.folio ? ` · ${o.adm_solicitudes.folio}` : ""}
                </span>
              </button>
              <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${COLOR[o.estatus]}`}>{o.estatus}</span>
              <span className="text-xs text-campo-500">{lin.length} concepto(s)</span>
              <span className="text-xs font-medium text-campo-800">{dinero(Number(o.total), o.moneda)}</span>
              <span className="ml-auto flex flex-wrap gap-1">
                <button className="btn-secondary text-xs" onClick={() => descargarPdf(o)}>
                  PDF
                </button>
                {puedeCompletar && (
                  <button className="btn-primary text-xs" onClick={() => abrirOCerrar(o)}>
                    {esAbierta ? "Cerrar" : "Completar"}
                  </button>
                )}
                <a className="btn-secondary text-xs" href={`/administrativo/ordenes/${o.id}`}>
                  Abrir
                </a>
              </span>
            </div>

            {esAbierta && (
              <div className="border-t border-campo-100 bg-campo-50/40 px-4 py-3 text-sm">
                {o.notas && (
                  <p className="mb-2 text-campo-700">
                    <b>Notas:</b> {o.notas}
                  </p>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead className="text-left text-xs font-medium text-campo-500">
                      <tr>
                        <th className="py-1">Concepto</th>
                        <th className="py-1 text-right">Pedido</th>
                        <th className="py-1 text-right">Precio</th>
                        <th className="py-1 text-right">Importe</th>
                        <th className="py-1 text-right">Recibido</th>
                        {puedeCompletar && <th className="w-36 py-1">Recibo ahora</th>}
                        {o.estatus !== "CANCELADA" && <th className="w-8 py-1"></th>}
                      </tr>
                    </thead>
                    <tbody>
                      {lin.map((l) => {
                        const pedido = Number(l.cantidad);
                        const rec = Number(l.cantidad_recibida);
                        const falta = Math.max(pedido - rec, 0);
                        return (
                          <tr key={l.id} className="border-t border-campo-100">
                            <td className="py-1 text-campo-800">
                              {l.descripcion}
                              {l.tipo_item !== "libre" && <span className="ml-1 text-[10px] text-campo-500">↔ inventario</span>}
                            </td>
                            <td className="py-1 text-right text-campo-700">
                              {pedido} {l.unidad ?? ""}
                            </td>
                            <td className="py-1 text-right text-campo-700">
                              {Number(l.precio_unitario).toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                            </td>
                            <td className="py-1 text-right text-campo-700">
                              {(pedido * Number(l.precio_unitario)).toLocaleString("es-MX", { minimumFractionDigits: 2 })}
                            </td>
                            <td className={`py-1 text-right ${falta === 0 ? "text-green-700" : "text-campo-700"}`}>{rec}</td>
                            {puedeCompletar && (
                              <td className="py-1">
                                <div className="flex gap-1">
                                  <input
                                    type="number"
                                    step="any"
                                    className="input"
                                    value={recCant[l.id] ?? ""}
                                    onChange={(e) => setRecCant((p) => ({ ...p, [l.id]: e.target.value }))}
                                  />
                                  {falta > 0 && (
                                    <button
                                      className="btn-secondary px-2 text-xs"
                                      title="Recibir todo lo que falta"
                                      onClick={() => setRecCant((p) => ({ ...p, [l.id]: String(falta) }))}
                                    >
                                      Todo
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                            {o.estatus !== "CANCELADA" && (
                              <td className="py-1 text-right">
                                <button
                                  className="btn-danger px-2 text-xs"
                                  title="Quitar este concepto de la orden"
                                  onClick={() => quitarConcepto(o, l)}
                                >
                                  ✕
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                      {lin.length === 0 && (
                        <tr>
                          <td className="py-2 text-campo-400" colSpan={7}>
                            Esta orden no tiene conceptos.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <p className="mt-1 text-right text-xs text-campo-600">
                  Subtotal {dinero(Number(o.subtotal), o.moneda)} ·{" "}
                  {Number(o.ieps) > 0 && <>IEPS {dinero(Number(o.ieps), o.moneda)} · </>}
                  IVA {dinero(Number(o.iva), o.moneda)} ·{" "}
                  <b>Total {dinero(Number(o.total), o.moneda)}</b>
                </p>

                {puedeCompletar && (
                  <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-campo-100 pt-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-campo-600">Fecha de recepción</label>
                      <input type="date" className="input" value={recFecha} onChange={(e) => setRecFecha(e.target.value)} />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-campo-600">Campo (inventario)</label>
                      <select className="input" value={recCampo} onChange={(e) => setRecCampo(e.target.value)}>
                        <option value="">—</option>
                        {campos.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.nombre}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button className="btn-primary" disabled={trabajando} onClick={() => recibir(o, true)}>
                      {trabajando ? "…" : "✓ Completar orden"}
                    </button>
                    <button className="btn-secondary" disabled={trabajando} onClick={() => recibir(o, false)}>
                      Registrar recepción parcial
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
