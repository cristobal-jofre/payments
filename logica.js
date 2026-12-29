// Cálculos puros: sin pantalla ni red, para poder probarlos.

export const mesDe = (fecha) => fecha.slice(0, 7);

export function sumarMeses(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

export function hoyLocal(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Reparte un gasto en los meses que le tocan, desde el mes de la compra. */
export function reparto(g) {
  const n = g.cuotas || 1;
  const inicio = mesDe(g.fecha);
  const base = g.valorCuota > 0 ? g.valorCuota : Math.trunc(g.monto / n);
  return Array.from({ length: n }, (_, i) => ({
    mes: sumarMeses(inicio, i),
    numero: i + 1,
    // Sin interés, la última cuota absorbe los pesos que sobran al dividir.
    monto: !g.valorCuota && i === n - 1 ? g.monto - base * (n - 1) : base,
  }));
}

/** Lo que cuenta en un mes: gastos de una vez y la cuota que corresponde. */
export function movimientosDelMes(gastos, mes) {
  const lista = [];
  for (const g of gastos) {
    const parte = reparto(g).find((c) => c.mes === mes);
    if (parte) lista.push({ gasto: g, monto: parte.monto, numero: parte.numero });
  }
  return lista.sort((a, b) =>
    b.gasto.fecha.localeCompare(a.gasto.fecha) || String(b.gasto.creado).localeCompare(String(a.gasto.creado)));
}

export const total = (movs) => movs.reduce((s, m) => s + m.monto, 0);

export function agrupar(movs, campo) {
  const r = new Map();
  for (const m of movs) r.set(m.gasto[campo] || '', (r.get(m.gasto[campo] || '') || 0) + m.monto);
  return [...r].map(([nombre, monto]) => ({ nombre, monto })).sort((a, b) => b.monto - a.monto);
}

/** Compras en cuotas que siguen vigentes en el mes dado o más adelante. */
export function cuotasVigentes(gastos, mes) {
  return gastos.filter((g) => g.cuotas > 1).map((g) => {
    const partes = reparto(g);
    const futuras = partes.filter((c) => c.mes > mes);
    return {
      gasto: g,
      actual: partes.find((c) => c.mes === mes) || null,
      quedan: futuras.length,
      deuda: futuras.reduce((s, c) => s + c.monto, 0),
      termina: partes[partes.length - 1].mes,
      valor: partes[0].monto,
    };
  }).filter((c) => c.actual || c.quedan).sort((a, b) => a.termina.localeCompare(b.termina));
}

export function comprometido(gastos, mes) {
  const r = new Map();
  for (const g of gastos) if (g.cuotas > 1) {
    for (const c of reparto(g)) if (c.mes > mes) r.set(c.mes, (r.get(c.mes) || 0) + c.monto);
  }
  return [...r].map(([m, monto]) => ({ mes: m, monto })).sort((a, b) => a.mes.localeCompare(b.mes));
}

/** Meses con movimientos hasta el actual, del más reciente al más antiguo. */
export function mesesConGastos(gastos, actual) {
  const meses = new Set([actual]);
  for (const g of gastos) for (const c of reparto(g)) if (c.mes <= actual) meses.add(c.mes);
  return [...meses].sort().reverse();
}

export const normal = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function categoriaRecordada(gastos, comercio) {
  const n = normal(comercio);
  if (!n) return '';
  const g = gastos.filter((x) => x.categoria && normal(x.comercio) === n)
    .sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
  return g ? g.categoria : '';
}

/** Aplica un cambio local; sirve al guardar y al rehacer lo pendiente sobre datos nuevos. */
export function aplicar(datos, op) {
  const d = { ...datos };
  if (op.accion === 'guardar') {
    const previo = d.gastos.find((g) => g.id === op.gasto.id);
    if (previo && op.nuevo) return d;
    const g = { origen: 'manual', creado: op.creado, ...previo, ...op.gasto, revisar: '' };
    d.gastos = previo ? d.gastos.map((x) => (x.id === g.id ? g : x)) : [...d.gastos, g];
  } else if (op.accion === 'borrar') {
    const resto = d.gastos.filter((g) => g.id !== op.id);
    d.gastos = op.borrado ? resto : [...resto, op.gasto];
  } else if (op.accion === 'categoria') {
    if (!d.categorias.some((c) => normal(c) === normal(op.nombre))) d.categorias = [...d.categorias, op.nombre];
  }
  return d;
}
