import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export type LineaPdf = {
  actividad: string;
  campo: string;
  cuadro: string;
  hectareas: number | null;
  detalle: string;
  dias: number[]; // lunes a domingo
  notas: string;
};

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const fmt = (n: number) => (n ? String(Number.isInteger(n) ? n : n.toFixed(1)) : "");
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fechaLarga = (iso: string) => iso.split("-").reverse().join("/");

export function generarPdfPlanSemanal({
  ciclo,
  campo,
  semana,
  dias,
  maquinaria,
  manoObra,
}: {
  ciclo: string;
  campo: string;
  semana: string;
  dias: string[]; // 7 fechas ISO
  maquinaria: LineaPdf[];
  manoObra: LineaPdf[];
}) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "letter" });
  const W = doc.internal.pageSize.getWidth();

  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.setTextColor(47, 125, 70);
  doc.text("Plan semanal", 14, 14);
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text("Agroexport de Sonora", W - 14, 14, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.text(`Semana del ${fechaLarga(dias[0])} al ${fechaLarga(dias[6])}  ·  Ciclo ${ciclo}  ·  ${campo}`, 14, 20);

  const head = [["Actividad", "Campo / cuadro", "Ha", ...DIAS.map((d, i) => `${d}\n${fechaCorta(dias[i])}`), "Notas"]];

  const bloque = (titulo: string, unidad: string, lineas: LineaPdf[], y: number) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(31, 45, 36);
    doc.text(`${titulo}`, 14, y);
    const anchoTitulo = doc.getTextWidth(titulo);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(110, 124, 113);
    doc.text(`(cantidad por día: ${unidad})`, 14 + anchoTitulo + 3, y);
    doc.setTextColor(0, 0, 0);
    if (lineas.length === 0) {
      doc.setFontSize(9);
      doc.text("Sin actividades planeadas.", 16, y + 6);
      return y + 12;
    }
    let anterior = "";
    const body = lineas.map((l) => {
      const mostrar = l.actividad !== anterior;
      anterior = l.actividad;
      const lugar = [l.campo, l.cuadro].filter(Boolean).join(" · ") || "General";
      return [
        { content: mostrar ? l.actividad : "", styles: { fontStyle: "bold" as const } },
        l.detalle ? `${lugar}\n${l.detalle}` : lugar,
        l.hectareas ? l.hectareas.toFixed(1) : "",
        ...l.dias.map(fmt),
        l.notas,
      ];
    });
    const tot = dias.map((_, i) => lineas.reduce((s, l) => s + (l.dias[i] || 0), 0));
    autoTable(doc, {
      startY: y + 2,
      head,
      body,
      foot: [[{ content: "TOTAL POR DÍA", colSpan: 3, styles: { halign: "right" as const } }, ...tot.map(fmt), ""]],
      styles: { fontSize: 8, cellPadding: 1.4, valign: "middle" },
      headStyles: { fillColor: [47, 125, 70], fontSize: 7.5, halign: "center" },
      footStyles: { fillColor: [220, 233, 223], textColor: [31, 45, 36], halign: "center", fontStyle: "bold" },
      columnStyles: {
        0: { cellWidth: 36 },
        1: { cellWidth: 52 },
        2: { cellWidth: 10, halign: "right" },
        3: { halign: "center", cellWidth: 12 },
        4: { halign: "center", cellWidth: 12 },
        5: { halign: "center", cellWidth: 12 },
        6: { halign: "center", cellWidth: 12 },
        7: { halign: "center", cellWidth: 12 },
        8: { halign: "center", cellWidth: 12 },
        9: { halign: "center", cellWidth: 12 },
        10: { cellWidth: "auto" },
      },
      didParseCell: (d) => {
        // domingo en gris claro
        if (d.section === "body" && d.column.index === 9) d.cell.styles.fillColor = [244, 246, 244];
      },
      margin: { left: 14, right: 14 },
    });
    return (doc as any).lastAutoTable.finalY + 8;
  };

  let y = 28;
  y = bloque("MAQUINARIA", "equipos", maquinaria, y);
  if (y > 150) {
    doc.addPage();
    y = 16;
  }
  bloque("MANO DE OBRA", "personas", manoObra, y);

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(140, 150, 142);
    doc.text(`Página ${i} de ${n}`, W - 14, doc.internal.pageSize.getHeight() - 7, { align: "right" });
  }
  doc.save(`Plan semanal ${dias[0]}.pdf`);
}
