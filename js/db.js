import { ALMACENES, DB_NOMBRE, DB_VERSION, ESQUEMA, $, estado, mostrarAviso } from './base.js';
import { hojasDe, indexar } from './arbol.js';

function activarMemoria() {
  estado.usandoMemoria = true;
  estado.db = null;
  for (const s of [...ALMACENES, 'ajustes']) estado.mem[s] = estado.mem[s] || new Map();
  $('#franja-memoria').classList.remove('oculto');
}

export async function iniciarDB() {
  try {
    estado.db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NOMBRE, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const s of ALMACENES) {
          if (db.objectStoreNames.contains(s)) continue;
          const st = db.createObjectStore(s, { keyPath: 'id' });
          if (s === 'mensajes') st.createIndex('conversacionId', 'conversacionId', { unique: false });
        }
        if (!db.objectStoreNames.contains('ajustes')) {
          db.createObjectStore('ajustes', { keyPath: 'clave' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('bloqueada'));
    });
    estado.db.onversionchange = () => estado.db.close();
  } catch {
    activarMemoria();
  }
}

const claveDe = (store, item) => (store === 'ajustes' ? item.clave : item.id);
const clonar = (v) => (v === undefined ? undefined : structuredClone(v));

// Ejecuta fn dentro de una transacción. fn recibe (almacén, entregar).
export function transaccion(stores, modo, fn) {
  return new Promise((resolve, reject) => {
    let resultado;
    const t = estado.db.transaction(stores, modo);
    const fallar = () => {
      const e = t.error || new Error('No se pudo guardar');
      if (e.name === 'QuotaExceededError') {
        mostrarAviso('No queda espacio. Eliminá chats con adjuntos o exportá una copia.', { error: true });
      }
      reject(e);
    };
    t.oncomplete = () => resolve(resultado);
    t.onerror = fallar;
    t.onabort = fallar;
    fn((s) => t.objectStore(s), (v) => { resultado = v; });
  });
}

export async function dbGet(store, id) {
  if (id === null || id === undefined) return undefined;
  if (estado.usandoMemoria) return clonar(estado.mem[store].get(id));
  return transaccion([store], 'readonly', (s, dar) => {
    const r = s(store).get(id);
    r.onsuccess = () => dar(r.result);
  });
}

export async function dbTodos(store) {
  if (estado.usandoMemoria) return Array.from(estado.mem[store].values(), clonar);
  return transaccion([store], 'readonly', (s, dar) => {
    const r = s(store).getAll();
    r.onsuccess = () => dar(r.result);
  });
}

export async function dbClaves(store) {
  if (estado.usandoMemoria) return Array.from(estado.mem[store].keys());
  return transaccion([store], 'readonly', (s, dar) => {
    const r = s(store).getAllKeys();
    r.onsuccess = () => dar(r.result);
  });
}

// ops: [{ store, poner }] o [{ store, borrar }]. Se aplica todo o nada.
export async function dbLote(ops) {
  if (!ops.length) return;
  if (estado.usandoMemoria) {
    for (const o of ops) {
      if (o.poner) estado.mem[o.store].set(claveDe(o.store, o.poner), clonar(o.poner));
      else estado.mem[o.store].delete(o.borrar);
    }
    return;
  }
  await transaccion([...new Set(ops.map((o) => o.store))], 'readwrite', (s) => {
    for (const o of ops) {
      if (o.poner) s(o.store).put(o.poner);
      else s(o.store).delete(o.borrar);
    }
  });
}

export const dbPoner = (store, item) => dbLote([{ store, poner: item }]);
export const dbBorrar = (store, id) => dbLote([{ store, borrar: id }]);

// Lee, modifica y guarda en una sola transacción. No recrea lo que ya se eliminó.
export async function dbActualizar(store, id, fn) {
  if (id === null || id === undefined) return null;
  if (estado.usandoMemoria) {
    const it = estado.mem[store].get(id);
    if (!it) return null;
    fn(it);
    return clonar(it);
  }
  return transaccion([store], 'readwrite', (s, dar) => {
    const r = s(store).get(id);
    r.onsuccess = () => {
      if (!r.result) return dar(null);
      fn(r.result);
      s(store).put(r.result);
      dar(r.result);
    };
  });
}

export async function dbVaciar(stores) {
  if (estado.usandoMemoria) {
    stores.forEach((s) => estado.mem[s].clear());
    return;
  }
  await transaccion(stores, 'readwrite', (s) => stores.forEach((x) => s(x).clear()));
}

export async function mensajesDe(convId) {
  if (estado.usandoMemoria) {
    return Array.from(estado.mem.mensajes.values())
      .filter((m) => m.conversacionId === convId)
      .map(clonar);
  }
  return transaccion(['mensajes'], 'readonly', (s, dar) => {
    const r = s('mensajes').index('conversacionId').getAll(convId);
    r.onsuccess = () => dar(r.result);
  });
}

export const getAjuste = async (clave, defecto = null) => (await dbGet('ajustes', clave))?.valor ?? defecto;
export const setAjuste = (clave, valor) => dbPoner('ajustes', { clave, valor });

export async function migrar() {
  if ((await getAjuste('esquema', 0)) >= ESQUEMA) return;
  const convs = await dbTodos('conversaciones');
  if (convs.length) {
    // La primera versión guardaba la demo mezclada con lo real.
    const sinClave = !(await getAjuste('clave', ''));
    const mensajes = await dbTodos('mensajes');
    const ops = [];
    for (const m of mensajes) {
      if (m.estado === 'escribiendo') m.estado = 'cortado';
      if (sinClave && m.rol === 'assistant') m.demo = true;
      ops.push({ store: 'mensajes', poner: m });
    }
    for (const c of convs) {
      c.posicion = null;
      c.ramas = hojasDe(indexar(mensajes.filter((m) => m.conversacionId === c.id))).length;
      if (sinClave) c.demo = true;
      ops.push({ store: 'conversaciones', poner: c });
    }
    if (sinClave) {
      for (const g of await dbTodos('gastos')) {
        ops.push({ store: 'gastos', poner: { ...g, demo: true } });
      }
    }
    ops.push({ store: 'ajustes', poner: { clave: 'demoSembrada', valor: true } });
    await dbLote(ops);
  }
  await setAjuste('esquema', ESQUEMA);
}

let persistenciaPedida = false;
export function pedirPersistencia() {
  if (persistenciaPedida || !navigator.storage?.persist) return;
  persistenciaPedida = true;
  navigator.storage.persist().catch(() => {});
}
