import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { EMPRESA } from "@/lib/administrativo";
import { LOGO_AGROEXPORT_ALTO_PX, LOGO_AGROEXPORT_ANCHO_PX, LOGO_AGROEXPORT_JPEG } from "@/lib/pdf/logoAgroexport";
import { Calculo, DatosTablero, mxn, usd } from "@/lib/presupuestos";

type RGB = [number, number, number];
const VERDE: RGB = [47, 125, 70];
const VERDE_CLARO: RGB = [207, 229, 212];
const AMBAR: RGB = [217, 154, 28];
const ROJO: RGB = [200, 69, 59];
const AZUL: RGB = [59, 110, 165];
const GRIS: RGB = [120, 130, 122];

const colorPct = (p: number, pres: number): RGB => (pres <= 0 ? GRIS : p > 1 ? ROJO : p >= 0.9 ? AMBAR : VERDE);

export function generarPdfPresupuesto(d: DatosTablero, c: Calculo, periodo: string, moneda: "USD" | "MXN") {
  const doc = new jsPDF({ unit: "mm", format: "letter" });
  const W = doc.internal.pageSize.getWidth();
  const tc = d.pres.tipo_cambio;
  const k = moneda === "USD" ? 1 : tc;
  const f = (n: number) => (moneda === "USD" ? usd(n * k) : mxn(n * k));
  const f2 = (n: number) => (moneda === "USD" ? usd(n * k, 2) : mxn(n * k, 2));

  // Encabezado
  const logoW = 20;
  const logoH = (logoW * LOGO_AGROEXPORT_ALTO_PX) / LOGO_AGROEXPORT_ANCHO_PX;
  doc.addImage(LOGO_AGROEXPORT_JPEG, "JPEG", 14, 8, logoW, logoH);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(EMPRESA.nombre, 38, 14);
  doc.setFontSize(16);
  doc.setTextColor(...VERDE);
  doc.text("Reporte de presupuesto", 38, 22);
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`${d.pres.nombre} · Ciclo ${d.cicloClave} · ${d.haCultivo.toFixed(2)} ha`, 38, 28);
  doc.text(`Periodo: ${periodo} · Cifras en ${moneda}${moneda === "MXN" ? "" : ""} · TC ${tc.toFixed(2)} · Emitido ${new Date().toLocaleDateString("es-MX")}`, 38, 33);

  // KPIs
  const t = c.total;
  const kpis: [string, string, string, RGB][] = [
    ["PRESUPUESTO", f(t.presupuestoUsd), `${f(c.usdPorHaPresupuestado)}/ha`, [31, 45, 36]],
    ["EJERCIDO", f(t.ejercidoUsd), `${f(c.usdPorHaReal)}/ha real`, colorPct(t.pct, t.presupuestoUsd)],
    ["DISPONIBLE", f(t.disponibleUsd), t.disponibleUsd < 0 ? "Excedido" : "Por ejercer", t.disponibleUsd < 0 ? ROJO : [31, 45, 36]],
    ["AVANCE", `${(t.pct * 100).toFixed(1)}%`, `${f(c.directo.ejercidoUsd)} dir. · ${f(c.indirecto.ejercidoUsd)} ind.`, colorPct(t.pct, t.presupuestoUsd)],
  ];
  const bw = (W - 28 - 9) / 4;
  kpis.forEach(([titulo, valor, sub, col], i) => {
    const x = 14 + i * (bw + 3);
    doc.setDrawColor(220, 228, 221);
    doc.roundedRect(x, 40, bw, 20, 1.5, 1.5);
    doc.setFontSize(7);
    doc.setTextColor(110, 124, 113);
    doc.text(titulo, x + 3, 45);
    doc.setFontSize(13);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...col);
    doc.text(valor, x + 3, 52);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(110, 124, 113);
    doc.text(sub, x + 3, 57, { maxWidth: bw - 5 });
  });
  doc.setTextColor(0, 0, 0);

  // Barras por rubro
  let y = 68;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Presupuesto contra ejercido por rubro", 14, y);
  y += 4;
  const max = Math.max(1, ...c.grupos.map((g) => Math.max(g.presupuestoUsd, g.ejercidoUsd)));
  const x0 = 62;
  const wMax = W - 14 - x0 - 22;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  for (const g of c.grupos) {
    doc.setTextColor(40, 50, 43);
    doc.text(g.grupo + (g.tipo === "indirecto" ? " (ind.)" : ""), x0 - 2, y + 3.4, { align: "right" });
    doc.setFillColor(...VERDE_CLARO);
    doc.rect(x0, y, (g.presupuestoUsd / max) * wMax, 5, "F");
    doc.setFillColor(...colorPct(g.pct, g.presupuestoUsd));
    doc.rect(x0, y + 1.2, (g.ejercidoUsd / max) * wMax, 2.6, "F");
    doc.text(g.presupuestoUsd > 0 ? `${Math.round(g.pct * 100)}%` : "—", x0 + (Math.max(g.presupuestoUsd, g.ejercidoUsd) / max) * wMax + 2, y + 3.6);
    y += 6.4;
  }
  doc.setTextColor(0, 0, 0);

  // Curva acumulada
  y += 4;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("Gasto acumulado por semana", 14, y);
  y += 3;
  const cx = 24;
  const cw = W - 14 - cx - 4;
  const ch = 34;
  doc.setDrawColor(225, 232, 226);
  doc.rect(cx, y, cw, ch);
  const lim = t.presupuestoUsd;
  const m2 = Math.max(lim, ...c.semanas.map((s) => s.acumulado), 1) * 1.05;
  const py = (v: number) => y + ch - (v / m2) * ch;
  doc.setDrawColor(...ROJO);
  doc.setLineDashPattern([1.5, 1.5], 0);
  doc.line(cx, py(lim), cx + cw, py(lim));
  doc.setLineDashPattern([], 0);
  doc.setFontSize(7);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(...ROJO);
  doc.text(`Presupuesto ${f(lim)}`, cx + cw - 1, py(lim) - 1, { align: "right" });
  doc.setTextColor(110, 124, 113);
  doc.text(f(m2 / 1.05), cx - 1.5, y + 2.5, { align: "right" });
  doc.text("0", cx - 1.5, y + ch, { align: "right" });
  if (c.semanas.length === 0) {
    doc.text("Sin gastos en el periodo", cx + cw / 2, y + ch / 2, { align: "center" });
  } else {
    doc.setDrawColor(...AZUL);
    doc.setLineWidth(0.6);
    const n = c.semanas.length;
    const px = (i: number) => cx + (n === 1 ? cw / 2 : (i / (n - 1)) * cw);
    for (let i = 1; i < n; i++) doc.line(px(i - 1), py(c.semanas[i - 1].acumulado), px(i), py(c.semanas[i].acumulado));
    doc.setFillColor(...AZUL);
    c.semanas.forEach((s, i) => doc.circle(px(i), py(s.acumulado), 0.7, "F"));
    doc.setLineWidth(0.2);
    const paso = Math.max(1, Math.ceil(n / 8));
    c.semanas.forEach((s, i) => {
      if (i % paso === 0) doc.text(`${s.semana.slice(8, 10)}/${s.semana.slice(5, 7)}`, px(i), y + ch + 4, { align: "center" });
    });
  }
  doc.setTextColor(0, 0, 0);

  // Tablas
  const tabla = (titulo: string, tipo: "directo" | "indirecto", startY: number) => {
    const gr = c.grupos.filter((g) => g.tipo === tipo);
    const body: any[] = [];
    for (const g of gr) {
      body.push([
        { content: g.grupo, styles: { fontStyle: "bold", fillColor: [238, 244, 239] } },
        { content: d.haCultivo > 0 ? f2(g.presupuestoUsd / d.haCultivo) : "—", styles: { fontStyle: "bold", halign: "right", fillColor: [238, 244, 239] } },
        { content: f(g.presupuestoUsd), styles: { fontStyle: "bold", halign: "right", fillColor: [238, 244, 239] } },
        { content: f(g.ejercidoUsd), styles: { fontStyle: "bold", halign: "right", fillColor: [238, 244, 239] } },
        { content: f(g.disponibleUsd), styles: { fontStyle: "bold", halign: "right", fillColor: [238, 244, 239], textColor: g.disponibleUsd < 0 ? ROJO : 0 } },
        { content: g.presupuestoUsd > 0 ? `${(g.pct * 100).toFixed(0)}%` : "—", styles: { fontStyle: "bold", halign: "right", fillColor: [238, 244, 239], textColor: colorPct(g.pct, g.presupuestoUsd) } },
      ]);
      for (const p of g.partidas) {
        body.push([
          { content: "   " + p.concepto.concepto },
          { content: f2(p.usdPorHa), styles: { halign: "right" } },
          { content: f(p.presupuestoUsd), styles: { halign: "right" } },
          { content: f(p.ejercidoUsd), styles: { halign: "right" } },
          { content: f(p.disponibleUsd), styles: { halign: "right", textColor: p.disponibleUsd < 0 ? ROJO : 0 } },
          { content: p.presupuestoUsd > 0 ? `${(p.pct * 100).toFixed(0)}%` : "—", styles: { halign: "right", textColor: colorPct(p.pct, p.presupuestoUsd) } },
        ]);
      }
    }
    const src = tipo === "directo" ? c.directo : c.indirecto;
    body.push([
      { content: `TOTAL ${titulo.toUpperCase()}`, styles: { fontStyle: "bold", fillColor: [207, 229, 212] } },
      { content: d.haCultivo > 0 ? f2(src.presupuestoUsd / d.haCultivo) : "—", styles: { fontStyle: "bold", halign: "right", fillColor: [207, 229, 212] } },
      { content: f(src.presupuestoUsd), styles: { fontStyle: "bold", halign: "right", fillColor: [207, 229, 212] } },
      { content: f(src.ejercidoUsd), styles: { fontStyle: "bold", halign: "right", fillColor: [207, 229, 212] } },
      { content: f(src.presupuestoUsd - src.ejercidoUsd), styles: { fontStyle: "bold", halign: "right", fillColor: [207, 229, 212] } },
      { content: src.presupuestoUsd > 0 ? `${((src.ejercidoUsd / src.presupuestoUsd) * 100).toFixed(0)}%` : "—", styles: { fontStyle: "bold", halign: "right", fillColor: [207, 229, 212] } },
    ]);
    autoTable(doc, {
      startY,
      head: [[titulo, ...[`${moneda}/ha`, "Presupuesto", "Ejercido", "Disponible", "Avance"].map((h) => ({ content: h, styles: { halign: "right" as const } }))]],
      body,
      styles: { fontSize: 8, cellPadding: 1.4 },
      headStyles: { fillColor: VERDE, textColor: 255, halign: "left" },
      columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } },
      margin: { left: 14, right: 14 },
    });
  };

  doc.addPage();
  tabla("Directos", "directo", 16);
  let yy = (doc as any).lastAutoTable.finalY + 6;
  if (yy > 230) {
    doc.addPage();
    yy = 16;
  }
  tabla("Indirectos", "indirecto", yy);
  yy = (doc as any).lastAutoTable.finalY + 5;
  doc.setFontSize(7.5);
  doc.setTextColor(110, 124, 113);
  const nota =
    c.factorIndirectos < 1
      ? `Indirectos prorrateados por hectáreas: este cultivo lleva ${(c.factorIndirectos * 100).toFixed(1)}% de los indirectos del ciclo.`
      : "Este cultivo lleva el 100% de los indirectos del ciclo.";
  doc.text(`${nota} Gasto en pesos convertido al tipo de cambio presupuestado (${tc.toFixed(2)}).`, 14, yy, { maxWidth: W - 28 });

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(140, 150, 142);
    doc.text(`Página ${i} de ${n}`, W - 14, doc.internal.pageSize.getHeight() - 8, { align: "right" });
  }
  doc.save(`Presupuesto ${d.pres.nombre}.pdf`);
}
