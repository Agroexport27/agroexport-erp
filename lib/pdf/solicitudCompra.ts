import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { EMPRESA, fechaMx } from "@/lib/administrativo";
import { LOGO_AGROEXPORT_ALTO_PX, LOGO_AGROEXPORT_ANCHO_PX, LOGO_AGROEXPORT_JPEG } from "@/lib/pdf/logoAgroexport";

export type SolicitudCompraPdf = {
  folio: string;
  fecha: string;
  estatus: string;
  urgente: boolean;
  solicitante?: string | null;
  campo?: string | null;
  uso?: string | null;
  notas?: string | null;
  sinOrden: boolean;
  monto?: number | null;
  autorizadaPor?: string | null;
  autorizadaFecha?: string | null;
  motivoRechazo?: string | null;
  ordenes: { folio: string; proveedor?: string | null; estatus: string }[];
  lineas: { descripcion: string; cantidad: number; unidad: string }[];
};

export function generarPdfSolicitudCompra(sol: SolicitudCompraPdf) {
  const doc = new jsPDF({ unit: "mm", format: "letter" });
  const W = doc.internal.pageSize.getWidth();
  const verde: [number, number, number] = [92, 140, 58];

  // Encabezado: logo + empresa
  const logoW = 24;
  const logoH = (logoW * LOGO_AGROEXPORT_ALTO_PX) / LOGO_AGROEXPORT_ANCHO_PX;
  doc.addImage(LOGO_AGROEXPORT_JPEG, "JPEG", 14, 8, logoW, logoH);
  const xEmp = 14 + logoW + 4;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(EMPRESA.nombre, xEmp, 15);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  let yEmp = 20;
  for (const t of [EMPRESA.rfc && `RFC: ${EMPRESA.rfc}`, EMPRESA.direccion, EMPRESA.telefono && `Tel. ${EMPRESA.telefono}`]) {
    if (t) {
      const partes = doc.splitTextToSize(String(t), W - 78 - xEmp - 4);
      doc.text(partes, xEmp, yEmp);
      yEmp += 3.8 * partes.length;
    }
  }

  doc.setFillColor(...verde);
  doc.rect(W - 78, 10, 64, 8, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.text("SOLICITUD DE COMPRA", W - 46, 15.5, { align: "center" });
  doc.setTextColor(0, 0, 0);
  doc.setFontSize(9);
  doc.text(`Folio: ${sol.folio}`, W - 76, 24);
  doc.setFont("helvetica", "normal");
  doc.text(`Fecha: ${fechaMx(sol.fecha)}`, W - 76, 29);
  doc.text(`Estatus: ${sol.estatus}${sol.urgente ? "  ·  URGENTE" : ""}`, W - 76, 34);

  // Datos generales
  const yBloque = 46;
  doc.setDrawColor(190);
  doc.rect(14, yBloque, W - 28, 24);
  doc.setFontSize(9);
  const datos: [string, string][] = [
    ["Solicita", sol.solicitante || "—"],
    ["Campo", sol.campo || "—"],
    ["Para qué / dónde se usa", sol.uso || "—"],
  ];
  let yy = yBloque + 6;
  for (const [k, v] of datos) {
    doc.setFont("helvetica", "bold");
    doc.text(`${k}:`, 17, yy);
    doc.setFont("helvetica", "normal");
    const partes = doc.splitTextToSize(v, W - 28 - 58);
    doc.text(partes[0] ?? "", 17 + 46, yy);
    yy += 6;
  }

  // Conceptos
  autoTable(doc, {
    startY: yBloque + 29,
    head: [["#", "Concepto", "Cantidad", "Unidad"]],
    body: sol.lineas.map((l, i) => [String(i + 1), l.descripcion, l.cantidad.toLocaleString("es-MX"), l.unidad]),
    styles: { fontSize: 9, cellPadding: 2 },
    headStyles: { fillColor: verde },
    columnStyles: {
      0: { cellWidth: 10, halign: "center" },
      2: { halign: "right", cellWidth: 28 },
      3: { cellWidth: 28 },
    },
    margin: { left: 14, right: 14 },
  });

  let y = (doc as any).lastAutoTable.finalY + 7;
  doc.setFontSize(9);

  if (sol.sinOrden) {
    doc.setFont("helvetica", "bold");
    doc.text("No requiere orden de compra", 14, y);
    if (sol.monto != null) {
      doc.text(
        `Monto: $${Number(sol.monto).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        W - 14,
        y,
        { align: "right" }
      );
    }
    y += 6;
  }

  if (sol.notas) {
    doc.setFont("helvetica", "bold");
    doc.text("Notas:", 14, y);
    doc.setFont("helvetica", "normal");
    const partes = doc.splitTextToSize(sol.notas, W - 28 - 14);
    doc.text(partes, 28, y);
    y += 5 * partes.length + 2;
  }

  if (sol.ordenes.length > 0) {
    doc.setFont("helvetica", "bold");
    doc.text("Órdenes de compra:", 14, y);
    doc.setFont("helvetica", "normal");
    sol.ordenes.forEach((o, i) => {
      doc.text(`${o.folio}${o.proveedor ? ` · ${o.proveedor}` : ""} (${o.estatus})`, 50, y + i * 5);
    });
    y += 5 * sol.ordenes.length + 2;
  }

  if (sol.motivoRechazo) {
    doc.setFont("helvetica", "bold");
    doc.text("Motivo de rechazo:", 14, y);
    doc.setFont("helvetica", "normal");
    doc.text(sol.motivoRechazo, 52, y);
    y += 6;
  }

  // Firmas: Solicitó y Autorizó, centradas
  let yF = Math.max(y + 25, 235);
  if (yF > 255) {
    doc.addPage();
    yF = 40;
  }
  doc.setDrawColor(120);
  const ancho = 70;
  const sep = 24;
  const x0 = (W - (2 * ancho + sep)) / 2;
  const firmas = [
    { rol: "Solicitó", nombre: sol.solicitante ?? "" },
    {
      rol: sol.estatus === "RECHAZADA" ? "Rechazó" : "Autorizó",
      nombre: sol.autorizadaPor ? `${sol.autorizadaPor}${sol.autorizadaFecha ? `\n${fechaMx(sol.autorizadaFecha)}` : ""}` : "",
    },
  ];
  firmas.forEach((f, i) => {
    const x = x0 + i * (ancho + sep);
    doc.line(x, yF, x + ancho, yF);
    doc.setFontSize(8);
    doc.setFont("helvetica", "bold");
    doc.text(f.rol, x + ancho / 2, yF + 4, { align: "center" });
    doc.setFont("helvetica", "normal");
    if (f.nombre) doc.text(f.nombre.split("\n"), x + ancho / 2, yF + 8, { align: "center" });
  });

  doc.save(`${sol.folio}.pdf`);
}
