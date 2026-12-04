import { traerTodo } from "@/lib/utils/traerTodo";

export type Concepto = { id: string; grupo: string; concepto: string; tipo: "directo" | "indirecto"; orden: number; activo: boolean };
export type Presupuesto = {
  id: string;
  ciclo_id: string;
  cultivo_id: string;
  nombre: string;
  tipo_cambio: number;
  hectareas_override: number | null;
  notas: string | null;
};
export type Gasto = {
  id: string;
  ciclo_id: string;
  cultivo_id: string | null;
  concepto_id: string;
  fecha: string;
  monto_mxn: number;
  descripcion: string | null;
  origen: string;
  referencia: string | null;
  lote: string | null;
};
export type Partida = { id: string; concepto_id: string; usd_por_ha: number; concepto: Concepto };

export type DatosTablero = {
  pres: Presupuesto;
  cicloClave: string;
  cultivoNombre: string;
  haCultivo: number; // las que se usan (override o programa)
  haPrograma: number; // las del programa de siembra
  haCiclo: number; // todas las hectáreas productivas del ciclo
  haPorVariedad: { variedad: string; ha: number }[];
  partidas: Partida[];
  gastos: Gasto[];
};

export type FilaPartida = {
  concepto: Concepto;
  usdPorHa: number;
  presupuestoUsd: number;
  ejercidoMxn: number;
  ejercidoUsd: number;
  disponibleUsd: number;
  pct: number; // 0..n (ejercido / presupuesto)
  movimientos: number;
};
export type FilaGrupo = {
  grupo: string;
  tipo: "directo" | "indirecto";
  presupuestoUsd: number;
  ejercidoUsd: number;
  disponibleUsd: number;
  pct: number;
  partidas: FilaPartida[];
};
export type Calculo = {
  grupos: FilaGrupo[];
  directo: { presupuestoUsd: number; ejercidoUsd: number };
  indirecto: { presupuestoUsd: number; ejercidoUsd: number };
  total: { presupuestoUsd: number; ejercidoUsd: number; disponibleUsd: number; pct: number; ejercidoMxn: number; presupuestoMxn: number };
  usdPorHaPresupuestado: number;
  usdPorHaReal: number;
  factorIndirectos: number;
  semanas: { semana: string; usd: number; acumulado: number }[];
  sinConcepto: number;
};

export const norm = (s: string) =>
  (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

export const usd = (n: number, dec = 0) =>
  (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });
export const mxn = (n: number, dec = 0) =>
  (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("es-MX", { minimumFractionDigits: dec, maximumFractionDigits: dec });
export const pctTxt = (p: number) => `${(p * 100).toFixed(p >= 1 ? 0 : 1)}%`;

export function semaforo(p: number, presupuesto: number): "verde" | "ambar" | "rojo" | "gris" {
  if (presupuesto <= 0) return "gris";
  if (p > 1) return "rojo";
  if (p >= 0.9) return "ambar";
  return "verde";
}
export const COLOR_SEMAFORO = { verde: "#3f8f4f", ambar: "#d99a1c", rojo: "#c8453b", gris: "#9aa59b" } as const;

export async function cargarTablero(supabase: any, presId: string): Promise<DatosTablero> {
  const { data: pres, error } = await supabase
    .from("pres_presupuestos")
    .select("*, ciclos(clave), cultivos(nombre)")
    .eq("id", presId)
    .single();
  if (error || !pres) throw new Error(error?.message ?? "Presupuesto no encontrado");

  const [{ data: cc }, { data: partidas }, gastosRes] = await Promise.all([
    supabase.from("cuadro_ciclo").select("hectareas, variedades(nombre, cultivo_id, cultivos(nombre))").eq("ciclo_id", pres.ciclo_id),
    supabase.from("pres_partidas").select("id, concepto_id, usd_por_ha, pres_conceptos(*)").eq("presupuesto_id", presId),
    traerTodo((d, h) =>
      supabase
        .from("pres_gastos")
        .select("*")
        .eq("ciclo_id", pres.ciclo_id)
        .or(`cultivo_id.eq.${pres.cultivo_id},cultivo_id.is.null`)
        .order("id")
        .range(d, h)
    ),
  ]);
  if (gastosRes.error) throw new Error(gastosRes.error);

  let haCiclo = 0;
  let haPrograma = 0;
  const porVar: Record<string, number> = {};
  for (const r of (cc ?? []) as any[]) {
    const ha = Number(r.hectareas ?? 0);
    if (r.variedades?.cultivos?.nombre === "Solarizado") continue;
    haCiclo += ha;
    if (r.variedades?.cultivo_id === pres.cultivo_id) {
      haPrograma += ha;
      const v = r.variedades?.nombre ?? "—";
      porVar[v] = (porVar[v] ?? 0) + ha;
    }
  }
  const haCultivo = pres.hectareas_override != null ? Number(pres.hectareas_override) : haPrograma;

  return {
    pres: { ...pres, tipo_cambio: Number(pres.tipo_cambio) },
    cicloClave: pres.ciclos?.clave ?? "",
    cultivoNombre: pres.cultivos?.nombre ?? "",
    haCultivo,
    haPrograma,
    haCiclo: Math.max(haCiclo, haCultivo),
    haPorVariedad: Object.entries(porVar).map(([variedad, ha]) => ({ variedad, ha })).sort((a, b) => b.ha - a.ha),
    partidas: ((partidas ?? []) as any[])
      .map((p) => ({ id: p.id, concepto_id: p.concepto_id, usd_por_ha: Number(p.usd_por_ha), concepto: p.pres_conceptos as Concepto }))
      .sort((a, b) => a.concepto.orden - b.concepto.orden),
    gastos: (gastosRes.data as any[]).map((g) => ({ ...g, monto_mxn: Number(g.monto_mxn) })),
  };
}

function inicioSemana(fecha: string): string {
  const d = new Date(fecha + "T12:00:00");
  const dia = (d.getDay() + 6) % 7; // lunes = 0
  d.setDate(d.getDate() - dia);
  return d.toISOString().slice(0, 10);
}

export function calcular(d: DatosTablero, desde?: string, hasta?: string): Calculo {
  const tc = d.pres.tipo_cambio || 1;
  const factor = d.haCiclo > 0 ? Math.min(1, d.haCultivo / d.haCiclo) : 1;
  const conceptoPorId = new Map(d.partidas.map((p) => [p.concepto_id, p.concepto]));

  const gastos = d.gastos.filter((g) => (!desde || g.fecha >= desde) && (!hasta || g.fecha <= hasta));

  // ejercido en pesos por concepto (indirectos prorrateados)
  const porConcepto = new Map<string, { mxn: number; n: number }>();
  let sinConcepto = 0;
  const semanasMxn = new Map<string, number>();
  for (const g of gastos) {
    const c = conceptoPorId.get(g.concepto_id);
    if (!c) {
      sinConcepto += g.monto_mxn;
      continue;
    }
    const parte = c.tipo === "indirecto" ? g.monto_mxn * factor : g.monto_mxn;
    const acc = porConcepto.get(g.concepto_id) ?? { mxn: 0, n: 0 };
    acc.mxn += parte;
    acc.n += 1;
    porConcepto.set(g.concepto_id, acc);
    const sem = inicioSemana(g.fecha);
    semanasMxn.set(sem, (semanasMxn.get(sem) ?? 0) + parte);
  }

  const grupos = new Map<string, FilaGrupo>();
  for (const p of d.partidas) {
    const acc = porConcepto.get(p.concepto_id) ?? { mxn: 0, n: 0 };
    const presUsd = p.usd_por_ha * d.haCultivo;
    const ejUsd = acc.mxn / tc;
    const fila: FilaPartida = {
      concepto: p.concepto,
      usdPorHa: p.usd_por_ha,
      presupuestoUsd: presUsd,
      ejercidoMxn: acc.mxn,
      ejercidoUsd: ejUsd,
      disponibleUsd: presUsd - ejUsd,
      pct: presUsd > 0 ? ejUsd / presUsd : ejUsd > 0 ? 9.99 : 0,
      movimientos: acc.n,
    };
    const key = `${p.concepto.tipo}|${p.concepto.grupo}`;
    const g = grupos.get(key) ?? {
      grupo: p.concepto.grupo,
      tipo: p.concepto.tipo,
      presupuestoUsd: 0,
      ejercidoUsd: 0,
      disponibleUsd: 0,
      pct: 0,
      partidas: [],
    };
    g.partidas.push(fila);
    g.presupuestoUsd += presUsd;
    g.ejercidoUsd += ejUsd;
    grupos.set(key, g);
  }
  const lista = Array.from(grupos.values());
  for (const g of lista) {
    g.disponibleUsd = g.presupuestoUsd - g.ejercidoUsd;
    g.pct = g.presupuestoUsd > 0 ? g.ejercidoUsd / g.presupuestoUsd : 0;
  }

  const suma = (t: "directo" | "indirecto") => ({
    presupuestoUsd: lista.filter((g) => g.tipo === t).reduce((s, g) => s + g.presupuestoUsd, 0),
    ejercidoUsd: lista.filter((g) => g.tipo === t).reduce((s, g) => s + g.ejercidoUsd, 0),
  });
  const directo = suma("directo");
  const indirecto = suma("indirecto");
  const presTot = directo.presupuestoUsd + indirecto.presupuestoUsd;
  const ejTot = directo.ejercidoUsd + indirecto.ejercidoUsd;

  const semanasOrd = Array.from(semanasMxn.entries()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  let acum = 0;
  const semanas = semanasOrd.map(([semana, mxnS]) => {
    const u = mxnS / tc;
    acum += u;
    return { semana, usd: u, acumulado: acum };
  });

  return {
    grupos: lista,
    directo,
    indirecto,
    total: {
      presupuestoUsd: presTot,
      ejercidoUsd: ejTot,
      disponibleUsd: presTot - ejTot,
      pct: presTot > 0 ? ejTot / presTot : 0,
      ejercidoMxn: ejTot * tc,
      presupuestoMxn: presTot * tc,
    },
    usdPorHaPresupuestado: d.haCultivo > 0 ? presTot / d.haCultivo : 0,
    usdPorHaReal: d.haCultivo > 0 ? ejTot / d.haCultivo : 0,
    factorIndirectos: factor,
    semanas,
    sinConcepto,
  };
}

/** Mapa nombre normalizado -> concepto (solo nombres sin ambigüedad) + alias guardados */
export async function cargarMapaConceptos(supabase: any) {
  const [{ data: conceptos }, { data: alias }] = await Promise.all([
    supabase.from("pres_conceptos").select("*").eq("activo", true).order("orden"),
    supabase.from("pres_alias").select("alias_norm, concepto_id"),
  ]);
  const lista = (conceptos ?? []) as Concepto[];
  const mapa = new Map<string, string>();
  const cuenta = new Map<string, number>();
  for (const c of lista) cuenta.set(norm(c.concepto), (cuenta.get(norm(c.concepto)) ?? 0) + 1);
  for (const c of lista) if (cuenta.get(norm(c.concepto)) === 1) mapa.set(norm(c.concepto), c.id);
  for (const a of (alias ?? []) as any[]) mapa.set(a.alias_norm, a.concepto_id);
  return { conceptos: lista, mapa };
}
