"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { dinero } from "@/lib/administrativo";
import { fechaLocalHoy } from "@/lib/fechaLocal";

export type FacturaEdit = {
  id: string;
  proveedor_id: string;
  folio: string;
  uuid_fiscal: string | null;
  fecha_factura: string;
  fecha_recepcion: string | null;
  moneda: string;
  subtotal: number;
  iva: number;
  total: number;
  condicion: "CONTADO" | "CREDITO";
  dias_credito: number;
  estatus: string;
  pdf_path: string | null;
  pdf_nombre: string | null;
  notas: string | null;
  oc_ids: string[];
};

const MAX_MB = 15;

export default function FacturaForm({
  edit,
  inicial,
  onGuardada,
  onCancelar,
}: {
  edit?: FacturaEdit | null;
  inicial?: { proveedor_id?: string; oc_id?: string };
  onGuardada: (mensaje: string) => void;
  onCancelar: () => void;
}) {
  const supabase = createClient();
  const [proveedores, setProveedores] = useState<{ id: string; nombre: string }[]>([]);
  const [ocs, setOcs] = useState<any[]>([]);
  const [facturadas, setFacturadas] = useState<Record<string, string[]>>({}); // oc_id -> folios de factura
  const [f, setF] = useState({
    proveedor_id: edit?.proveedor_id ?? inicial?.proveedor_id ?? "",
    folio: edit?.folio ?? "",
    uuid_fiscal: edit?.uuid_fiscal ?? "",
    fecha_factura: edit?.fecha_factura ?? fechaLocalHoy(),
    fecha_recepcion: edit?.fecha_recepcion ?? fechaLocalHoy(),
    moneda: edit?.moneda ?? "MXN",
    subtotal: edit ? String(edit.subtotal) : "",
    iva: edit ? String(edit.iva) : "",
    total: edit ? String(edit.total) : "",
    condicion: edit?.condicion ?? "CONTADO",
    dias_credito: edit ? String(edit.dias_credito) : "0",
    estatus: edit?.estatus ?? "RECIBIDA",
    notas: edit?.notas ?? "",
  });
  const [ocSel, setOcSel] = useState<Set<string>>(new Set(edit?.oc_ids ?? (inicial?.oc_id ? [inicial.oc_id] : [])));
  const [archivo, setArchivo] = useState<File | null>(null);
  const [quitarPdf, setQuitarPdf] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const totalManual = useRef(!!edit);
  const inputArchivo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    supabase
      .from("adm_proveedores")
      .select("id, nombre")
      .eq("activo", true)
      .order("nombre")
      .then(({ data }) => setProveedores(data ?? []));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // OC del proveedor elegido
  useEffect(() => {
    if (!f.proveedor_id) return setOcs([]);
    (async () => {
      const { data } = await supabase
        .from("adm_ordenes_compra")
        .select("id, folio, fecha, total, moneda, estatus")
        .eq("proveedor_id", f.proveedor_id)
        .neq("estatus", "CANCELADA")
        .order("fecha", { ascending: false });
      const lista = data ?? [];
      setOcs(lista);
      if (lista.length) {
        const { data: v } = await supabase
          .from("adm_factura_oc")
          .select("oc_id, adm_facturas(folio)")
          .in(
            "oc_id",
            lista.map((o: any) => o.id)
          );
        const m: Record<string, string[]> = {};
        for (const x of (v ?? []) as any[]) (m[x.oc_id] = m[x.oc_id] ?? []).push(x.adm_facturas?.folio);
        setFacturadas(m);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [f.proveedor_id]);

  const num = (s: string) => Number(String(s).replace(/[$,\s]/g, "")) || 0;

  // total = subtotal + iva mientras no lo hayas escrito tú
  function cambiarMonto(campo: "subtotal" | "iva" | "total", valor: string) {
    const nuevo = { ...f, [campo]: valor };
    if (campo === "total") totalManual.current = true;
    else if (!totalManual.current) nuevo.total = String(Math.round((num(nuevo.subtotal) + num(nuevo.iva)) * 100) / 100);
    setF(nuevo);
  }

  const sumaOc = useMemo(() => ocs.filter((o) => ocSel.has(o.id)).reduce((s, o) => s + Number(o.total), 0), [ocs, ocSel]);
  const venc = useMemo(() => {
    if (!f.fecha_factura) return "";
    const d = new Date(f.fecha_factura + "T12:00:00");
    d.setDate(d.getDate() + (f.condicion === "CREDITO" ? Math.round(num(f.dias_credito)) : 0));
    return d.toISOString().slice(0, 10);
  }, [f.fecha_factura, f.condicion, f.dias_credito]);

  function alternarOc(id: string) {
    const s = new Set(ocSel);
    s.has(id) ? s.delete(id) : s.add(id);
    setOcSel(s);
  }

  async function guardar() {
    setError(null);
    if (!f.proveedor_id) return setError("Elige el proveedor.");
    if (!f.folio.trim()) return setError("Escribe el folio de la factura.");
    if (!f.fecha_factura) return setError("Escribe la fecha de la factura.");
    const total = num(f.total);
    if (!(total > 0)) return setError("El total debe ser mayor que cero.");
    const dias = f.condicion === "CREDITO" ? Math.round(num(f.dias_credito)) : 0;
    if (f.condicion === "CREDITO" && dias <= 0) return setError("Para crédito escribe los días de crédito.");
    if (archivo) {
      if (archivo.type !== "application/pdf" && !archivo.name.toLowerCase().endsWith(".pdf")) return setError("El archivo debe ser un PDF.");
      if (archivo.size > MAX_MB * 1024 * 1024) return setError(`El PDF pesa más de ${MAX_MB} MB.`);
    }
    setGuardando(true);
    try {
      let pdf_path = edit?.pdf_path ?? null;
      let pdf_nombre = edit?.pdf_nombre ?? null;
      let subioNuevo = false;
      if (archivo) {
        const ruta = `facturas/${crypto.randomUUID()}.pdf`;
        const { error: eUp } = await supabase.storage.from("administrativo").upload(ruta, archivo, { contentType: "application/pdf" });
        if (eUp) throw new Error("No se pudo subir el PDF: " + eUp.message);
        pdf_path = ruta;
        pdf_nombre = archivo.name;
        subioNuevo = true;
      } else if (quitarPdf) {
        pdf_path = null;
        pdf_nombre = null;
      }
      const fila = {
        proveedor_id: f.proveedor_id,
        folio: f.folio.trim(),
        uuid_fiscal: f.uuid_fiscal.trim() || null,
        fecha_factura: f.fecha_factura,
        fecha_recepcion: f.fecha_recepcion || null,
        moneda: f.moneda,
        subtotal: num(f.subtotal),
        iva: num(f.iva),
        total,
        condicion: f.condicion,
        dias_credito: dias,
        estatus: f.estatus,
        pdf_path,
        pdf_nombre,
        notas: f.notas.trim() || null,
      };
      let id = edit?.id;
      if (edit) {
        const { error: e } = await supabase.from("adm_facturas").update(fila).eq("id", edit.id);
        if (e) throw e;
      } else {
        const { data, error: e } = await supabase.from("adm_facturas").insert(fila).select("id").single();
        if (e) {
          if (subioNuevo && pdf_path) await supabase.storage.from("administrativo").remove([pdf_path]);
          throw e;
        }
        id = data.id;
      }
      // vínculo con OC: se reemplaza el conjunto
      await supabase.from("adm_factura_oc").delete().eq("factura_id", id!);
      if (ocSel.size) {
        const { error: eL } = await supabase.from("adm_factura_oc").insert(Array.from(ocSel).map((oc_id) => ({ factura_id: id, oc_id })));
        if (eL) throw eL;
      }
      // PDF anterior ya no se usa
      if (edit?.pdf_path && edit.pdf_path !== pdf_path) await supabase.storage.from("administrativo").remove([edit.pdf_path]);
      onGuardada(edit ? "Factura actualizada." : "Factura registrada.");
    } catch (e: any) {
      setError(e?.code === "23505" ? "Ya existe una factura con ese folio de ese proveedor." : e?.message ?? String(e));
    } finally {
      setGuardando(false);
    }
  }

  const lbl = "text-xs text-campo-600";
  return (
    <div className="card space-y-4 p-4">
      <h2 className="text-base font-semibold text-campo-900">{edit ? "Editar factura" : "Nueva factura"}</h2>
      <div className="grid gap-3 sm:grid-cols-4">
        <label className={`${lbl} sm:col-span-2`}>
          Proveedor
          <select className="input mt-1" value={f.proveedor_id} onChange={(e) => (setF({ ...f, proveedor_id: e.target.value }), setOcSel(new Set()))}>
            <option value="">—</option>
            {proveedores.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className={lbl}>
          Folio de la factura
          <input className="input mt-1" value={f.folio} onChange={(e) => setF({ ...f, folio: e.target.value })} placeholder="Ej. HM006579" />
        </label>
        <label className={lbl}>
          Folio fiscal / UUID (opcional)
          <input className="input mt-1" value={f.uuid_fiscal} onChange={(e) => setF({ ...f, uuid_fiscal: e.target.value })} />
        </label>
        <label className={lbl}>
          Fecha de la factura
          <input type="date" className="input mt-1" value={f.fecha_factura} onChange={(e) => setF({ ...f, fecha_factura: e.target.value })} />
        </label>
        <label className={lbl}>
          Fecha en que la recibimos
          <input type="date" className="input mt-1" value={f.fecha_recepcion} onChange={(e) => setF({ ...f, fecha_recepcion: e.target.value })} />
        </label>
        <label className={lbl}>
          Moneda
          <select className="input mt-1" value={f.moneda} onChange={(e) => setF({ ...f, moneda: e.target.value })}>
            <option value="MXN">Pesos (MXN)</option>
            <option value="USD">Dólares (USD)</option>
          </select>
        </label>
        <label className={lbl}>
          Estado de la factura
          <select className="input mt-1" value={f.estatus} onChange={(e) => setF({ ...f, estatus: e.target.value })}>
            <option value="RECIBIDA">Recibida</option>
            <option value="REVISADA">Revisada</option>
            <option value="CANCELADA">Cancelada</option>
          </select>
        </label>
        <label className={lbl}>
          Subtotal
          <input className="input mt-1" inputMode="decimal" value={f.subtotal} onChange={(e) => cambiarMonto("subtotal", e.target.value)} />
        </label>
        <label className={lbl}>
          IVA
          <input className="input mt-1" inputMode="decimal" value={f.iva} onChange={(e) => cambiarMonto("iva", e.target.value)} />
        </label>
        <label className={lbl}>
          Total
          <input className="input mt-1 font-semibold" inputMode="decimal" value={f.total} onChange={(e) => cambiarMonto("total", e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className={lbl}>
            Pago
            <select className="input mt-1" value={f.condicion} onChange={(e) => setF({ ...f, condicion: e.target.value as any, dias_credito: e.target.value === "CREDITO" ? f.dias_credito : "0" })}>
              <option value="CONTADO">Contado</option>
              <option value="CREDITO">Crédito</option>
            </select>
          </label>
          <label className={lbl}>
            Días
            <input className="input mt-1" inputMode="numeric" disabled={f.condicion !== "CREDITO"} value={f.dias_credito} onChange={(e) => setF({ ...f, dias_credito: e.target.value })} />
          </label>
        </div>
        <p className={`${lbl} sm:col-span-4`}>
          Vence: <b className="text-campo-800">{venc ? venc.split("-").reverse().join("/") : "—"}</b>
          {f.condicion === "CONTADO" && " (contado: vence el día de la factura)"}
        </p>
      </div>

      <div>
        <p className="mb-1 text-sm font-medium text-campo-800">Órdenes de compra que cubre esta factura</p>
        {!f.proveedor_id && <p className="text-xs text-campo-500">Elige primero el proveedor.</p>}
        {f.proveedor_id && ocs.length === 0 && <p className="text-xs text-campo-500">Este proveedor no tiene órdenes de compra.</p>}
        <div className="max-h-48 space-y-1 overflow-auto">
          {ocs.map((o) => {
            const otras = (facturadas[o.id] ?? []).filter((x) => x && x !== edit?.folio);
            return (
              <label key={o.id} className="flex cursor-pointer items-center gap-2 rounded border border-campo-100 px-2 py-1.5 text-sm hover:bg-campo-50">
                <input type="checkbox" checked={ocSel.has(o.id)} onChange={() => alternarOc(o.id)} />
                <span className="font-medium">{o.folio}</span>
                <span className="text-campo-500">{o.fecha?.split("-").reverse().join("/")}</span>
                <span className="ml-auto tabular-nums">{dinero(Number(o.total), o.moneda)}</span>
                {otras.length > 0 ? (
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">ya en factura {otras.join(", ")}</span>
                ) : (
                  <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700">sin factura</span>
                )}
              </label>
            );
          })}
        </div>
        {ocSel.size > 0 && (
          <p className="mt-1 text-xs text-campo-600">
            Suma de las OC elegidas: <b>{dinero(sumaOc, f.moneda)}</b>
            {num(f.total) > 0 && Math.abs(sumaOc - num(f.total)) > 0.5 && <span className="text-amber-700"> · difiere del total de la factura ({dinero(num(f.total), f.moneda)}); puede ser normal si es parcial o hay otros cargos.</span>}
          </p>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className={lbl}>
          PDF de la factura
          {edit?.pdf_path && !archivo && !quitarPdf && (
            <p className="mt-1 text-campo-700">
              Actual: {edit.pdf_nombre ?? "factura.pdf"}{" "}
              <button className="text-red-600 hover:underline" onClick={() => setQuitarPdf(true)}>
                quitar
              </button>
            </p>
          )}
          {quitarPdf && <p className="mt-1 text-amber-700">Se quitará el PDF al guardar.</p>}
          <input ref={inputArchivo} type="file" accept="application/pdf,.pdf" className="mt-1 block text-sm" onChange={(e) => (setArchivo(e.target.files?.[0] ?? null), setQuitarPdf(false))} />
          <p className="mt-0.5 text-campo-400">PDF de hasta {MAX_MB} MB.</p>
        </div>
        <label className={lbl}>
          Notas
          <textarea className="input mt-1" rows={2} value={f.notas} onChange={(e) => setF({ ...f, notas: e.target.value })} />
        </label>
      </div>

      {error && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button className="btn-primary" disabled={guardando} onClick={guardar}>
          {guardando ? "Guardando…" : "Guardar factura"}
        </button>
        <button className="btn-secondary" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
