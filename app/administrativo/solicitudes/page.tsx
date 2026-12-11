"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import SolicitudForm from "@/components/administrativo/SolicitudForm";
import { fechaMx } from "@/lib/administrativo";
import { generarPdfSolicitudCompra } from "@/lib/pdf/solicitudCompra";

const COLOR: Record<string, string> = {
  PENDIENTE: "bg-yellow-100 text-yellow-800",
  AUTORIZADA: "bg-green-100 text-green-800",
  RECHAZADA: "bg-red-100 text-red-700",
  CANCELADA: "bg-gray-100 text-gray-600",
};

export default function SolicitudesPage() {
  const supabase = createClient();
  const [filas, setFilas] = useState<any[]>([]);
  const [lineasPor, setLineasPor] = useState<Record<string, any[]>>({});
  const [ordenesPor, setOrdenesPor] = useState<Record<string, any[]>>({});
  const [filtro, setFiltro] = useState<"PENDIENTE" | "AUTORIZADA" | "TODAS">("PENDIENTE");
  const [busqueda, setBusqueda] = useState("");
  // Al buscar se revisan todas las solicitudes, sin importar la pestaña elegida.
  const filtroEfectivo = busqueda.trim() ? "TODAS" : filtro;
  const [esAutorizador, setEsAutorizador] = useState(false);
  const [mostrarForm, setMostrarForm] = useState(false);
  const [editando, setEditando] = useState<any | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ texto: string; ocId?: string } | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);

  async function cargar() {
    setLoading(true);
    setError(null);
    let q = supabase
      .from("adm_solicitudes")
      .select("*, campos(nombre)")
      .order("created_at", { ascending: false })
      .limit(500);
    if (filtroEfectivo !== "TODAS") q = q.eq("estatus", filtroEfectivo);
    const { data, error } = await q;
    if (error) setError(error.message);
    else {
      setFilas(data ?? []);
      const ids = (data ?? []).map((s: any) => s.id);
      if (ids.length > 0) {
        const { data: lin } = await supabase
          .from("adm_solicitud_lineas")
          .select("solicitud_id, orden, descripcion, cantidad, unidad")
          .in("solicitud_id", ids)
          .order("orden");
        const mapa: Record<string, any[]> = {};
        for (const l of (lin ?? []) as any[]) (mapa[l.solicitud_id] = mapa[l.solicitud_id] ?? []).push(l);
        setLineasPor(mapa);
        const { data: ocs } = await supabase
          .from("adm_ordenes_compra")
          .select("id, folio, estatus, proveedor_nombre, solicitud_id")
          .in("solicitud_id", ids)
          .order("created_at");
        const mo: Record<string, any[]> = {};
        for (const o of (ocs ?? []) as any[]) (mo[o.solicitud_id] = mo[o.solicitud_id] ?? []).push(o);
        setOrdenesPor(mo);
      } else {
        setLineasPor({});
        setOrdenesPor({});
      }
    }
    setLoading(false);
  }

  useEffect(() => {
    supabase.rpc("adm_soy_autorizador").then(({ data }) => setEsAutorizador(!!data));
  }, []);
  useEffect(() => {
    cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtroEfectivo]);

  function descargarPdf(s: any) {
    generarPdfSolicitudCompra({
      folio: s.folio,
      fecha: s.fecha,
      estatus: s.estatus,
      urgente: !!s.urgente,
      solicitante: s.solicitante,
      campo: s.campos?.nombre ?? null,
      uso: s.uso,
      notas: s.notas,
      sinOrden: s.requiere_oc === false,
      monto: s.monto != null ? Number(s.monto) : null,
      autorizadaPor: s.autorizada_nombre ?? s.autorizada_por ?? null,
      autorizadaFecha: s.autorizada_at ? String(s.autorizada_at).slice(0, 10) : null,
      motivoRechazo: s.motivo_rechazo,
      ordenes: (ordenesPor[s.id] ?? []).map((o) => ({ folio: o.folio, proveedor: o.proveedor_nombre, estatus: o.estatus })),
      lineas: (lineasPor[s.id] ?? []).map((l) => ({
        descripcion: l.descripcion,
        cantidad: Number(l.cantidad),
        unidad: l.unidad ?? "",
      })),
    });
  }

  async function autorizar(s: any, conOrden: boolean | null) {
    const sinOrden = conOrden === false || (conOrden === null && s.requiere_oc === false);
    const msg = sinOrden
      ? `¿Autorizar la solicitud ${s.folio} SIN orden de compra?`
      : `¿Autorizar la solicitud ${s.folio}? Se generará la orden de compra.`;
    if (!confirm(msg)) return;
    setTrabajando(s.id);
    setError(null);
    const { data, error } = await supabase.rpc("adm_autorizar_solicitud", { p_id: s.id, p_generar_oc: conOrden });
    setTrabajando(null);
    if (error) {
      setError(error.message);
      return;
    }
    setMensaje(
      data
        ? { texto: `Solicitud ${s.folio} autorizada. Se generó su orden de compra.`, ocId: data as string }
        : { texto: `Solicitud ${s.folio} autorizada (sin orden de compra).` }
    );
    cargar();
  }

  async function rechazar(s: any) {
    const motivo = prompt(`Motivo del rechazo de ${s.folio} (opcional):`);
    if (motivo === null) return;
    setTrabajando(s.id);
    const { error } = await supabase.rpc("adm_rechazar_solicitud", { p_id: s.id, p_motivo: motivo || null });
    setTrabajando(null);
    if (error) setError(error.message);
    else cargar();
  }

  async function eliminar(s: any) {
    if (!confirm(`¿Eliminar la solicitud ${s.folio}? No se puede deshacer.`)) return;
    const { error } = await supabase.from("adm_solicitudes").delete().eq("id", s.id);
    if (error) setError(error.message);
    else cargar();
  }

  // Búsqueda por folio, solicitante, uso o concepto (ignora acentos y mayúsculas)
  const norm = (t: any) =>
    String(t ?? "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  const q = norm(busqueda.trim());
  const visibles = q
    ? filas.filter(
        (s) =>
          norm(s.folio).includes(q) ||
          norm(s.solicitante).includes(q) ||
          norm(s.uso).includes(q) ||
          (lineasPor[s.id] ?? []).some((l) => norm(l.descripcion).includes(q))
      )
    : filas;

  return (
    <div>
      <h1 className="text-2xl font-semibold text-campo-900">Solicitudes de compra</h1>
      <p className="mb-4 text-sm text-campo-600">
        Captura la solicitud. Un autorizador la aprueba con un botón y se genera sola la orden de compra.
      </p>

      {error && (
        <div className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error}</div>
      )}
      {mensaje && (
        <div className="mb-4 rounded-md border border-campo-200 bg-campo-50 px-4 py-2 text-sm text-campo-800">
          {mensaje.texto}{" "}
          {mensaje.ocId && (
            <a className="font-medium underline" href={`/administrativo/ordenes/${mensaje.ocId}`}>
              Abrir orden de compra →
            </a>
          )}
        </div>
      )}

      {!mostrarForm && !editando && (
        <button className="btn-primary mb-4" onClick={() => setMostrarForm(true)}>
          + Nueva solicitud
        </button>
      )}
      {(mostrarForm || editando) && (
        <SolicitudForm
          solicitud={editando ?? undefined}
          onGuardada={() => {
            setMostrarForm(false);
            setEditando(null);
            cargar();
          }}
          onCancelar={() => {
            setMostrarForm(false);
            setEditando(null);
          }}
        />
      )}

      <div className="mb-3 flex flex-wrap gap-2">
        {(["PENDIENTE", "AUTORIZADA", "TODAS"] as const).map((f) => (
          <button key={f} className={filtro === f ? "btn-primary" : "btn-secondary"} onClick={() => setFiltro(f)}>
            {f === "PENDIENTE" ? "Pendientes" : f === "AUTORIZADA" ? "Autorizadas" : "Todas"}
          </button>
        ))}
        <input
          className="input max-w-xs"
          placeholder="Buscar folio o concepto"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
        />
        {!esAutorizador && (
          <span className="self-center text-xs text-campo-400">
            Tu usuario no es autorizador: puedes capturar solicitudes, pero no autorizarlas.
          </span>
        )}
      </div>

      {loading && <p className="text-sm text-campo-400">Cargando…</p>}
      {!loading && visibles.length === 0 && (
        <p className="text-sm text-campo-400">{busqueda.trim() ? "Sin resultados para esa búsqueda." : "Sin solicitudes."}</p>
      )}

      {visibles.map((s) => {
        const lin = lineasPor[s.id] ?? [];
        const ordenes = ordenesPor[s.id] ?? [];
        return (
          <div key={s.id} className="card mb-2 overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 px-4 py-2">
              <button className="text-left" onClick={() => setAbierta(abierta === s.id ? null : s.id)}>
                <span className="text-sm font-semibold text-campo-900">{s.folio}</span>
                <span className="ml-2 text-xs text-campo-500">
                  {fechaMx(s.fecha)} · {s.solicitante || "—"} · {s.campos?.nombre ?? "—"}
                </span>
                {s.urgente && <span className="ml-2 rounded bg-red-100 px-1.5 text-[10px] font-semibold text-red-700">URGENTE</span>}
              </button>
              <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${COLOR[s.estatus]}`}>{s.estatus}</span>
              <span className="text-xs text-campo-500">{lin.length} concepto(s)</span>
              {s.requiere_oc === false && (
                <span className="rounded bg-campo-100 px-1.5 text-[10px] font-semibold text-campo-700">
                  SIN ORDEN DE COMPRA{s.monto != null ? ` · $${Number(s.monto).toLocaleString("es-MX", { minimumFractionDigits: 2 })}` : ""}
                </span>
              )}
              {ordenes.map((o) => (
                <a key={o.id} className="text-xs font-medium text-campo-700 underline" href={`/administrativo/ordenes/${o.id}`}>
                  {o.folio} ({o.estatus}){o.proveedor_nombre ? ` · ${o.proveedor_nombre}` : ""}
                </a>
              ))}
              <span className="ml-auto flex flex-wrap gap-1">
                <button className="btn-secondary text-xs" onClick={() => descargarPdf(s)}>
                  PDF
                </button>
                {s.estatus === "PENDIENTE" && (
                  <>
                    <button className="btn-secondary text-xs" onClick={() => setEditando(s)}>
                      Editar
                    </button>
                    {esAutorizador && (
                      <>
                        <button className="btn-primary text-xs" disabled={trabajando === s.id} onClick={() => autorizar(s, null)}>
                          {trabajando === s.id ? "…" : s.requiere_oc === false ? "✓ Autorizar (sin orden)" : "✓ Autorizar"}
                        </button>
                        {s.requiere_oc !== false && (
                          <button className="btn-secondary text-xs" disabled={trabajando === s.id} onClick={() => autorizar(s, false)}>
                            Autorizar sin orden
                          </button>
                        )}
                        <button className="btn-danger text-xs" disabled={trabajando === s.id} onClick={() => rechazar(s)}>
                          Rechazar
                        </button>
                      </>
                    )}
                  </>
                )}
                {s.estatus !== "AUTORIZADA" && (
                  <button className="btn-danger text-xs" onClick={() => eliminar(s)}>
                    Eliminar
                  </button>
                )}
              </span>
            </div>
            {abierta === s.id && (
              <div className="border-t border-campo-100 bg-campo-50/40 px-4 py-2 text-sm">
                {s.uso && <p className="text-campo-700"><b>Cultivo:</b> {s.uso}</p>}
                {s.notas && <p className="text-campo-700"><b>Notas:</b> {s.notas}</p>}
                {s.estatus !== "PENDIENTE" && (
                  <p className="text-xs text-campo-500">
                    {s.estatus === "AUTORIZADA" ? "Autorizada" : "Rechazada"} por {s.autorizada_nombre ?? s.autorizada_por} el{" "}
                    {s.autorizada_at ? new Date(s.autorizada_at).toLocaleString("es-MX") : "—"}
                    {s.motivo_rechazo ? ` — ${s.motivo_rechazo}` : ""}
                  </p>
                )}
                <table className="mt-2 w-full text-sm">
                  <tbody>
                    {lin.map((l, i) => (
                      <tr key={i} className="border-t border-campo-100">
                        <td className="py-1 text-campo-800">{l.descripcion}</td>
                        <td className="py-1 text-right text-campo-700">
                          {Number(l.cantidad)} {l.unidad ?? ""}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
