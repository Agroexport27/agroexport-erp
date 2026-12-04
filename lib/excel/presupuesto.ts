import * as XLSX from "xlsx";
import { Calculo, DatosTablero } from "@/lib/presupuestos";

export function generarExcelPresupuesto(d: DatosTablero, c: Calculo, periodo: string) {
  const tc = d.pres.tipo_cambio;
  const libro = XLSX.utils.book_new();
  const r2 = (n: number) => Math.round(n * 100) / 100;

  const filas: any[] = [];
  for (const g of c.grupos) {
    for (const p of g.partidas) {
      filas.push({
        Tipo: g.tipo === "directo" ? "Directo" : "Indirecto",
        Rubro: g.grupo,
        Concepto: p.concepto.concepto,
        "USD por ha": r2(p.usdPorHa),
        "Presupuesto USD": r2(p.presupuestoUsd),
        "Ejercido MXN": r2(p.ejercidoMxn),
        "Ejercido USD": r2(p.ejercidoUsd),
        "Disponible USD": r2(p.disponibleUsd),
        "% avance": p.presupuestoUsd > 0 ? Math.round((p.ejercidoUsd / p.presupuestoUsd) * 1000) / 10 : null,
      });
    }
  }
  filas.push({
    Tipo: "TOTAL",
    "Presupuesto USD": r2(c.total.presupuestoUsd),
    "Ejercido MXN": r2(c.total.ejercidoMxn),
    "Ejercido USD": r2(c.total.ejercidoUsd),
    "Disponible USD": r2(c.total.disponibleUsd),
    "% avance": Math.round(c.total.pct * 1000) / 10,
  });
  const hoja = XLSX.utils.json_to_sheet(filas);
  hoja["!cols"] = [{ wch: 11 }, { wch: 24 }, { wch: 26 }, { wch: 11 }, { wch: 16 }, { wch: 15 }, { wch: 14 }, { wch: 15 }, { wch: 10 }];
  XLSX.utils.book_append_sheet(libro, hoja, "Presupuesto");

  const resumen = XLSX.utils.aoa_to_sheet([
    ["Presupuesto", d.pres.nombre],
    ["Ciclo", d.cicloClave],
    ["Cultivo", d.cultivoNombre],
    ["Hectáreas", d.haCultivo],
    ["Tipo de cambio", tc],
    ["Periodo", periodo],
    ["% de indirectos del ciclo que lleva el cultivo", Math.round(c.factorIndirectos * 1000) / 10],
  ]);
  resumen["!cols"] = [{ wch: 44 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(libro, resumen, "Resumen");

  const sem = XLSX.utils.json_to_sheet(c.semanas.map((s) => ({ "Semana (lunes)": s.semana, "USD": r2(s.usd), "Acumulado USD": r2(s.acumulado) })));
  XLSX.utils.book_append_sheet(libro, sem, "Semanal");

  XLSX.writeFile(libro, `Presupuesto ${d.pres.nombre}.xlsx`);
}
