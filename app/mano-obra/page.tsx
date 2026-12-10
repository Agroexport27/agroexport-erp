const SECCIONES = [
  { nombre: "Plan semanal", desc: "Junta de los viernes: maquinaria y mano de obra por cuadro, con PDF", href: "/mano-obra/plan-semanal", listo: true },
  { nombre: "Plan de deshierbe", desc: "Cálculo automático de gente por día según hectáreas", href: "/mano-obra/plan-deshierbe", listo: true },
];

export default function ManoDeObraPage() {
  return (
    <div>
      <h1 className="text-2xl font-semibold text-campo-900">Mano de obra</h1>
      <p className="mt-1 text-sm text-campo-600">
        Planeación de la semana: lo que se trabaja en cada cuadro con maquinaria y con gente.
      </p>
      <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {SECCIONES.map((s) => (
          <a
            key={s.href}
            href={s.listo ? s.href : "#"}
            className={`card p-4 ${s.listo ? "hover:border-campo-300" : "cursor-not-allowed"}`}
          >
            <p className="text-sm font-medium text-campo-800">{s.nombre}</p>
            <p className="mt-0.5 text-xs text-campo-500">{s.desc}</p>
          </a>
        ))}
      </div>
    </div>
  );
}
