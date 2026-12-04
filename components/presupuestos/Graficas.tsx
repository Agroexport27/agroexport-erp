"use client";

import { useState } from "react";

const VERDE = "#2f7d46";
const VERDE_CLARO = "#cfe5d4";
const AZUL = "#3b6ea5";
const AMBAR = "#d99a1c";
const ROJO = "#c8453b";
const GRIS = "#9aa59b";

const compacto = (n: number) =>
  Math.abs(n) >= 1_000_000
    ? (n / 1_000_000).toFixed(1) + "M"
    : Math.abs(n) >= 1000
    ? (n / 1000).toFixed(n >= 100000 ? 0 : 1) + "k"
    : n.toFixed(0);

function colorPct(p: number, pres: number) {
  if (pres <= 0) return GRIS;
  return p > 1 ? ROJO : p >= 0.9 ? AMBAR : VERDE;
}

/** Barras horizontales: presupuesto (fondo) contra ejercido (relleno) */
export function BarrasPresupuesto({
  filas,
  formato,
}: {
  filas: { nombre: string; presupuesto: number; ejercido: number }[];
  formato: (n: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const alto = 30;
  const ancho = 640;
  const izq = 170;
  const der = 70;
  const max = Math.max(1, ...filas.map((f) => Math.max(f.presupuesto, f.ejercido)));
  const h = filas.length * alto + 28;
  const x = (v: number) => izq + (v / max) * (ancho - izq - der);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${ancho} ${h}`} className="w-full min-w-[520px]" role="img" aria-label="Presupuesto contra ejercido">
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={x(t)} x2={x(t)} y1={0} y2={h - 22} stroke="#e8ece8" />
            <text x={x(t)} y={h - 8} fontSize="10" fill="#6b7a6e" textAnchor="middle">
              {compacto(t)}
            </text>
          </g>
        ))}
        {filas.map((f, i) => {
          const y = i * alto + 4;
          const pct = f.presupuesto > 0 ? f.ejercido / f.presupuesto : 0;
          return (
            <g key={f.nombre} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} opacity={hover == null || hover === i ? 1 : 0.55}>
              <text x={izq - 8} y={y + 15} fontSize="11" fill="#2d3b30" textAnchor="end">
                {f.nombre.length > 24 ? f.nombre.slice(0, 23) + "…" : f.nombre}
              </text>
              <rect x={izq} y={y + 2} width={Math.max(0, x(f.presupuesto) - izq)} height={20} rx={3} fill={VERDE_CLARO} />
              <rect x={izq} y={y + 6} width={Math.max(0, x(f.ejercido) - izq)} height={12} rx={3} fill={colorPct(pct, f.presupuesto)} />
              <text x={Math.max(x(f.presupuesto), x(f.ejercido)) + 6} y={y + 16} fontSize="10.5" fill="#2d3b30">
                {f.presupuesto > 0 ? Math.round(pct * 100) + "%" : "—"}
              </text>
              {hover === i && (
                <g>
                  <rect x={izq + 4} y={y - 2} width={230} height={28} rx={4} fill="#1f2d24" opacity={0.94} />
                  <text x={izq + 12} y={y + 16} fontSize="11" fill="#fff">
                    Pres. {formato(f.presupuesto)} · Ejerc. {formato(f.ejercido)}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
      <Leyenda items={[{ c: VERDE_CLARO, t: "Presupuesto" }, { c: VERDE, t: "Ejercido (verde <90%)" }, { c: AMBAR, t: "90–100%" }, { c: ROJO, t: "Excedido" }]} />
    </div>
  );
}

function Leyenda({ items }: { items: { c: string; t: string }[] }) {
  return (
    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-campo-600">
      {items.map((i) => (
        <span key={i.t} className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: i.c }} />
          {i.t}
        </span>
      ))}
    </div>
  );
}

/** Dona: partes con etiqueta y valor */
export function Dona({
  partes,
  formato,
  centro,
}: {
  partes: { nombre: string; valor: number; color: string }[];
  formato: (n: number) => string;
  centro: { titulo: string; valor: string };
}) {
  const total = partes.reduce((s, p) => s + p.valor, 0);
  const R = 70;
  const r = 46;
  let ang = -Math.PI / 2;
  const arcos = partes.map((p) => {
    const frac = total > 0 ? p.valor / total : 0;
    const a0 = ang;
    const a1 = ang + frac * Math.PI * 2;
    ang = a1;
    const g = a1 - a0 > Math.PI ? 1 : 0;
    const P = (rad: number, a: number) => `${100 + rad * Math.cos(a)} ${100 + rad * Math.sin(a)}`;
    const completo = frac > 0.9999;
    const d = completo
      ? `M ${P(R, 0)} A ${R} ${R} 0 1 1 ${P(R, Math.PI)} A ${R} ${R} 0 1 1 ${P(R, 0)} M ${P(r, 0)} A ${r} ${r} 0 1 0 ${P(r, Math.PI)} A ${r} ${r} 0 1 0 ${P(r, 0)}`
      : `M ${P(R, a0)} A ${R} ${R} 0 ${g} 1 ${P(R, a1)} L ${P(r, a1)} A ${r} ${r} 0 ${g} 0 ${P(r, a0)} Z`;
    return { ...p, d, frac };
  });
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg viewBox="0 0 200 200" className="h-44 w-44 shrink-0" role="img" aria-label="Distribución">
        {total === 0 && <circle cx="100" cy="100" r={(R + r) / 2} fill="none" stroke="#e8ece8" strokeWidth={R - r} />}
        {arcos.map((a) => (
          <path key={a.nombre} d={a.d} fill={a.color} fillRule="evenodd" />
        ))}
        <text x="100" y="96" textAnchor="middle" fontSize="11" fill="#6b7a6e">
          {centro.titulo}
        </text>
        <text x="100" y="114" textAnchor="middle" fontSize="15" fontWeight="600" fill="#1f2d24">
          {centro.valor}
        </text>
      </svg>
      <ul className="space-y-1.5 text-sm">
        {arcos.map((a) => (
          <li key={a.nombre} className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 rounded-sm" style={{ background: a.color }} />
            <span className="text-campo-700">{a.nombre}</span>
            <span className="font-medium text-campo-900">{formato(a.valor)}</span>
            <span className="text-xs text-campo-500">{total > 0 ? Math.round(a.frac * 100) : 0}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Línea acumulada contra la línea del presupuesto total */
export function CurvaAcumulada({
  puntos,
  limite,
  formato,
}: {
  puntos: { semana: string; acumulado: number; usd: number }[];
  limite: number;
  formato: (n: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 240;
  const m = { l: 52, r: 14, t: 14, b: 30 };
  if (puntos.length === 0) {
    return <p className="py-10 text-center text-sm text-campo-500">Todavía no hay gastos registrados en este periodo.</p>;
  }
  const max = Math.max(limite, ...puntos.map((p) => p.acumulado)) * 1.05 || 1;
  const n = puntos.length;
  const x = (i: number) => m.l + (n === 1 ? (W - m.l - m.r) / 2 : (i / (n - 1)) * (W - m.l - m.r));
  const y = (v: number) => H - m.b - (v / max) * (H - m.t - m.b);
  const linea = puntos.map((p, i) => `${i === 0 ? "M" : "L"} ${x(i)} ${y(p.acumulado)}`).join(" ");
  const area = `${linea} L ${x(n - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const cadaN = Math.max(1, Math.ceil(n / 8));
  const fmtFecha = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
  return (
    <div className="w-full overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[520px]" role="img" aria-label="Gasto acumulado por semana">
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={m.l} x2={W - m.r} y1={y(t)} y2={y(t)} stroke="#e8ece8" />
            <text x={m.l - 6} y={y(t) + 3} fontSize="10" textAnchor="end" fill="#6b7a6e">
              {compacto(t)}
            </text>
          </g>
        ))}
        <line x1={m.l} x2={W - m.r} y1={y(limite)} y2={y(limite)} stroke={ROJO} strokeDasharray="5 4" />
        <text x={W - m.r} y={y(limite) - 4} fontSize="10" textAnchor="end" fill={ROJO}>
          Presupuesto {formato(limite)}
        </text>
        <path d={area} fill={AZUL} opacity={0.12} />
        <path d={linea} fill="none" stroke={AZUL} strokeWidth={2.2} />
        {puntos.map((p, i) => (
          <g key={p.semana} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
            <circle cx={x(i)} cy={y(p.acumulado)} r={hover === i ? 5 : 3} fill={AZUL} />
            <rect x={x(i) - 12} y={m.t} width={24} height={H - m.t - m.b} fill="transparent" />
            {i % cadaN === 0 && (
              <text x={x(i)} y={H - 10} fontSize="10" textAnchor="middle" fill="#6b7a6e">
                {fmtFecha(p.semana)}
              </text>
            )}
          </g>
        ))}
        {hover != null && (
          <g>
            <rect x={Math.min(Math.max(x(hover) - 80, 4), W - 170)} y={y(puntos[hover].acumulado) - 46} width={166} height={38} rx={4} fill="#1f2d24" opacity={0.94} />
            <text x={Math.min(Math.max(x(hover) - 72, 12), W - 162)} y={y(puntos[hover].acumulado) - 30} fontSize="10.5" fill="#fff">
              Semana del {fmtFecha(puntos[hover].semana)}: {formato(puntos[hover].usd)}
            </text>
            <text x={Math.min(Math.max(x(hover) - 72, 12), W - 162)} y={y(puntos[hover].acumulado) - 16} fontSize="10.5" fill="#fff">
              Acumulado: {formato(puntos[hover].acumulado)}
            </text>
          </g>
        )}
      </svg>
      <Leyenda items={[{ c: AZUL, t: "Gasto acumulado" }, { c: ROJO, t: "Presupuesto total" }]} />
    </div>
  );
}

/** Barra de progreso con semáforo, para las tablas */
export function BarraProgreso({ pct, presupuesto }: { pct: number; presupuesto: number }) {
  const c = colorPct(pct, presupuesto);
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-campo-100">
        <div className="h-full rounded-full" style={{ width: `${Math.min(100, pct * 100)}%`, background: c }} />
      </div>
      <span className="w-10 text-right text-xs tabular-nums" style={{ color: c }}>
        {presupuesto > 0 ? Math.round(pct * 100) + "%" : "—"}
      </span>
    </div>
  );
}

export const PALETA = { VERDE, AZUL, AMBAR, ROJO, GRIS, VERDE_CLARO };
