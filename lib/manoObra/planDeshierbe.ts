/**
 * Regla de cálculo del plan de deshierbe / limpieza (Mano de obra).
 *
 *  - Se trabaja 6 días a la semana (el domingo no). Cada cuadro se recorre completo
 *    en esos 6 días, así que la "vuelta" regresa al octavo día.
 *  - Hectáreas por día = hectáreas del cuadro / 6.
 *  - Una persona limpia 1 hectárea por día, así que la gente por día es
 *    hectáreas/día redondeado hacia arriba. Ej.: 10 ha → 1.67 ha/día → 2 personas.
 *  - Una sola vez, al quitar el agribon (30 días después del trasplante): deshierbe
 *    fuerte de 5 jornales por hectárea, repartido en los mismos 6 días de trabajo.
 *    Se suma al mantenimiento de esos días.
 */
export const REGLA_DESHIERBE = {
  diasTrabajoSemana: 6,
  haPorPersonaDia: 1,
  ventanaDias: 60, // el mantenimiento corre del trasplante a +60 días
  diaDeshierbeFuerte: 30, // días después del trasplante (retiro de agribon)
  jornalesHaFuerte: 5,
} as const;

export function sumarDiasISO(fechaISO: string, dias: number): string {
  const d = new Date(fechaISO + "T12:00:00");
  d.setDate(d.getDate() + dias);
  return d.toISOString().slice(0, 10);
}

export const esDomingoISO = (fechaISO: string) => new Date(fechaISO + "T12:00:00").getDay() === 0;

/** Hectáreas que se limpian cada día de trabajo */
export function haPorDia(ha: number): number {
  return ha / REGLA_DESHIERBE.diasTrabajoSemana;
}

/** Personas por día para mantener limpio (redondeo hacia arriba) */
export function jornalesMantenimientoDia(ha: number): number {
  if (!(ha > 0)) return 0;
  return Math.ceil(haPorDia(ha) / REGLA_DESHIERBE.haPorPersonaDia - 1e-9);
}

/** Personas por día durante el deshierbe fuerte (5 jornales/ha repartidos en 6 días) */
export function jornalesFuerteDia(ha: number): number {
  if (!(ha > 0)) return 0;
  return Math.ceil((ha * REGLA_DESHIERBE.jornalesHaFuerte) / REGLA_DESHIERBE.diasTrabajoSemana - 1e-9);
}

/** Los 6 días de trabajo del deshierbe fuerte: desde el día 30 (o el lunes siguiente si cae en domingo) */
export function diasDeshierbeFuerte(fechaTrasplante: string): string[] {
  let d = sumarDiasISO(fechaTrasplante, REGLA_DESHIERBE.diaDeshierbeFuerte);
  const dias: string[] = [];
  while (dias.length < REGLA_DESHIERBE.diasTrabajoSemana) {
    if (!esDomingoISO(d)) dias.push(d);
    d = sumarDiasISO(d, 1);
  }
  return dias;
}

export type JornalesDia = { mant: number; fuerte: number; total: number };

export function jornalesDeshierbeDia(ha: number, fechaTrasplante: string, dia: string): JornalesDia {
  const fin = sumarDiasISO(fechaTrasplante, REGLA_DESHIERBE.ventanaDias);
  const trabaja = !esDomingoISO(dia);
  const mant = trabaja && dia >= fechaTrasplante && dia <= fin ? jornalesMantenimientoDia(ha) : 0;
  const fuerte = diasDeshierbeFuerte(fechaTrasplante).includes(dia) ? jornalesFuerteDia(ha) : 0;
  return { mant, fuerte, total: mant + fuerte };
}
