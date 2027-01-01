export function indexar(mensajes) {
  const porId = new Map(mensajes.map((m) => [m.id, m]));
  const hijos = new Map();
  for (const m of [...mensajes].sort((a, b) => a.creado - b.creado)) {
    const p = m.padreId ?? null;
    if (!hijos.has(p)) hijos.set(p, []);
    hijos.get(p).push(m);
  }
  return { porId, hijos };
}

export function caminoHasta(idx, hojaId) {
  const camino = [];
  const vistos = new Set();
  let m = idx.porId.get(hojaId);
  while (m && !vistos.has(m.id)) {
    vistos.add(m.id);
    camino.push(m);
    m = m.padreId ? idx.porId.get(m.padreId) : null;
  }
  return camino.reverse();
}

export const hermanosDe = (idx, m) => idx.hijos.get(m.padreId ?? null) || [m];

// Hojas en el orden del árbol, con la cantidad de bifurcaciones que las separan de la raíz.
export function hojasDe(idx) {
  const res = [];
  const vistos = new Set();
  const pendientes = (idx.hijos.get(null) || []).map((m) => ({ m, nivel: 0 })).reverse();
  if (pendientes.length > 1) pendientes.forEach((p) => { p.nivel = 1; });
  while (pendientes.length) {
    const { m, nivel } = pendientes.pop();
    if (vistos.has(m.id)) continue;
    vistos.add(m.id);
    const hijos = idx.hijos.get(m.id) || [];
    if (!hijos.length) res.push({ hoja: m, nivel });
    for (const h of [...hijos].reverse()) {
      pendientes.push({ m: h, nivel: nivel + (hijos.length > 1 ? 1 : 0) });
    }
  }
  return res;
}

export function descendientesDe(idx, raizId) {
  const res = [];
  const vistos = new Set();
  const cola = [raizId];
  while (cola.length) {
    const id = cola.shift();
    if (vistos.has(id)) continue;
    vistos.add(id);
    res.push(id);
    for (const h of idx.hijos.get(id) || []) cola.push(h.id);
  }
  return res;
}

// El mensaje más profundo donde la rama se separa de las demás; sin bifurcaciones, el primero.
export function nodoPropio(idx, hojaId) {
  const camino = caminoHasta(idx, hojaId);
  return [...camino].reverse().find((m) => hermanosDe(idx, m).length > 1) || camino[0];
}

export function hojaDebajoDe(idx, m) {
  const dentro = new Set(descendientesDe(idx, m.id));
  if (m.ultimaHojaId && dentro.has(m.ultimaHojaId) && !(idx.hijos.get(m.ultimaHojaId) || []).length) {
    return m.ultimaHojaId;
  }
  let h = m;
  const vistos = new Set();
  while ((idx.hijos.get(h.id) || []).length && !vistos.has(h.id)) {
    vistos.add(h.id);
    h = idx.hijos.get(h.id).at(-1);
  }
  return h.id;
}
