import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export type ItemCelda = { texto: string; maquinaria: boolean };
export type FilaPlanPdf = {
  cuadro: string;
  campo: string;
  hectareas: number | null;
  celdas: ItemCelda[][]; // 7 días
};

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fechaLarga = (iso: string) => iso.split("-").reverse().join("/");
const cant = (n: number) => (n ? (Number.isInteger(n) ? String(n) : n.toFixed(1)) : "-");

const ALTO_ITEM = 4.1;
type RGB = [number, number, number];
const VERDE_F: RGB = [220, 252, 231];
const VERDE_T: RGB = [22, 80, 40];
const NARANJA_F: RGB = [255, 237, 213];
const NARANJA_T: RGB = [140, 60, 0];

export function generarPdfPlanSemanal({
  ciclo,
  campo,
  dias,
  filas,
  totalGente,
  totalEquipos,
  notas,
}: {
  ciclo: string;
  campo: string;
  dias: string[]; // 7 fechas ISO
  filas: FilaPlanPdf[];
  totalGente: number[];
  totalEquipos: number[];
  notas: string[];
}) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "letter" });
  const W = doc.internal.pageSize.getWidth();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(47, 125, 70);
  doc.text("Plan semanal", 14, 13);
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text("Agroexport de Sonora", W - 14, 13, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(`Semana del ${fechaLarga(dias[0])} al ${fechaLarga(dias[6])}  ·  Ciclo ${ciclo}  ·  ${campo}`, 14, 19);

  // leyenda
  doc.setFontSize(8);
  doc.setFillColor(220, 252, 231);
  doc.setDrawColor(134, 214, 160);
  doc.roundedRect(W - 14 - 92, 15, 6, 3.6, 0.8, 0.8, "FD");
  doc.text("Mano de obra (personas)", W - 14 - 84, 18);
  doc.setFillColor(255, 237, 213);
  doc.setDrawColor(251, 176, 90);
  doc.roundedRect(W - 14 - 44, 15, 6, 3.6, 0.8, 0.8, "FD");
  doc.text("Maquinaria (equipos)", W - 14 - 36, 18);

  const maxItems = (f: FilaPlanPdf) => Math.max(1, ...f.celdas.map((c) => c.length));
  const body = filas.map((f) => [
    { content: `${f.cuadro}\n${[f.campo, f.hectareas ? `${f.hectareas.toFixed(1)} ha` : ""].filter(Boolean).join(" · ")}`, styles: { fontStyle: "bold" as const, minCellHeight: Math.max(10, maxItems(f) * ALTO_ITEM + 2.5) } },
    ...f.celdas.map(() => ({ content: "" })),
  ]);

  const colDia = (W - 28 - 40) / 7;
  autoTable(doc, {
    startY: 24,
    head: [["Cuadro", ...DIAS.map((d, i) => `${d} ${fechaCorta(dias[i])}`)]],
    body: body.length ? body : [[{ content: "Sin actividades planeadas.", colSpan: 8 }]],
    foot: [
      [
        { content: "TOTAL GENTE", styles: { fillColor: VERDE_F, textColor: VERDE_T } },
        ...totalGente.map((t) => ({ content: cant(t), styles: { fillColor: VERDE_F, textColor: VERDE_T, halign: "center" as const } })),
      ],
      [
        { content: "TOTAL EQUIPOS", styles: { fillColor: NARANJA_F, textColor: NARANJA_T } },
        ...totalEquipos.map((t) => ({ content: cant(t), styles: { fillColor: NARANJA_F, textColor: NARANJA_T, halign: "center" as const } })),
      ],
    ],
    styles: { fontSize: 8, cellPadding: 1.2, valign: "top", lineColor: [215, 224, 217], lineWidth: 0.2 },
    headStyles: { fillColor: [47, 125, 70], halign: "center", fontSize: 8 },
    footStyles: { fontStyle: "bold", fontSize: 9 },
    columnStyles: { 0: { cellWidth: 40 }, ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((i) => [i, { cellWidth: colDia }])) },
    margin: { left: 14, right: 14, bottom: 12 },
    didParseCell: (d) => {
      if (d.section === "body" && d.column.index === 7) d.cell.styles.fillColor = [246, 248, 246];
    },
    didDrawCell: (d) => {
      if (d.section !== "body" || d.column.index === 0 || !filas.length) return;
      const items = filas[d.row.index]?.celdas[d.column.index - 1] ?? [];
      doc.setFontSize(7.5);
      items.forEach((it, k) => {
        const x = d.cell.x + 1;
        const y = d.cell.y + 1 + k * ALTO_ITEM;
        if (it.maquinaria) {
          doc.setFillColor(255, 237, 213);
          doc.setTextColor(140, 60, 0);
        } else {
          doc.setFillColor(220, 252, 231);
          doc.setTextColor(22, 80, 40);
        }
        doc.roundedRect(x, y, d.cell.width - 2, ALTO_ITEM - 0.6, 0.6, 0.6, "F");
        doc.setFont("helvetica", "bold");
        doc.text(it.texto, x + 1, y + 2.5, { maxWidth: d.cell.width - 3.5 });
      });
      doc.setFont("helvetica", "normal");
      doc.setTextColor(0, 0, 0);
    },
  });

  let y = (doc as any).lastAutoTable.finalY + 6;
  if (notas.length) {
    if (y > 185) {
      doc.addPage();
      y = 16;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.text("Notas", 14, y);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    y += 4;
    for (const n of notas) {
      if (y > 200) {
        doc.addPage();
        y = 16;
      }
      doc.text(`• ${n}`, 16, y, { maxWidth: W - 32 });
      y += 4;
    }
  }

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(140, 150, 142);
    doc.text(`Página ${i} de ${n}`, W - 14, doc.internal.pageSize.getHeight() - 6, { align: "right" });
  }
  doc.save(`Plan semanal ${dias[0]}.pdf`);
}
