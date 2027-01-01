import {
  ALMACENES,
  BOTON_ERROR,
  MAX_COPIA,
  VISTA_PREVIA,
  $,
  decimal,
  detenerChat,
  esperar,
  estado,
  formatoFecha,
  mostrarAviso,
  plural
} from './base.js';
import { hojasDe, indexar } from './arbol.js';
import {
  dbActualizar,
  dbClaves,
  dbGet,
  dbLote,
  dbTodos,
  dbVaciar,
  getAjuste,
  mensajesDe,
  setAjuste
} from './db.js';
import { abrirDialogo } from './navegacion.js';
import { cancelarBorrador } from './entrada.js';
import { activarChat } from './conversacion.js';

export async function renderDatos() {
  let espacio = estado.usandoMemoria ? 'Solo memoria' : 'No disponible';
  let protegido = 'No disponible';
  try {
    if (!estado.usandoMemoria && navigator.storage?.estimate) {
      espacio = decimal(((await navigator.storage.estimate()).usage || 0) / 1048576, 1) + ' MB';
    }
    if (navigator.storage?.persisted) {
      protegido = (await navigator.storage.persisted()) ? 'Sí' : 'No';
    }
  } catch { /* se muestra "No disponible" */ }
  $('#datos-espacio').textContent = espacio;
  $('#datos-protegido').textContent = protegido;
  const ult = await getAjuste('ultimaCopiaTs', 0);
  const convs = await dbTodos('conversaciones');
  const masVieja = Math.min(...convs.filter((c) => !c.demo).map((c) => c.creada), Date.now());
  $('#datos-ultima-copia').textContent = ult ? formatoFecha(ult) : 'Nunca';
  $('#datos-aviso-copia').classList.toggle('oculto', Date.now() - (ult || masVieja) < 30 * 86400000);
}

// Devuelve true solo si el archivo se entregó.
export async function guardarArchivo(obj, nombre) {
  const datos = JSON.stringify(obj);
  if (VISTA_PREVIA) {
    try {
      const descargas = await Promise.race([globalThis.claude?.use?.('downloads'), esperar(8000)]);
      if (descargas) {
        await descargas.save({ filename: nombre, data: datos });
        return true;
      }
    } catch { /* la persona no aceptó o no está disponible */ }
    mostrarAviso('Esta vista previa no guardó el archivo.', { error: true });
    return false;
  }
  const url = URL.createObjectURL(new Blob([datos], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

/* Una copia es un archivo externo: se reconstruye campo por campo y se descarta
   todo lo que no tenga la forma esperada. Nunca se confía en sus id ni en sus url. */
export function normalizarCopia(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.conversaciones) || !Array.isArray(data.mensajes)) {
    throw new Error('forma');
  }
  const okId = (v) => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
  const id = (v) => (okId(v) ? v : null);
  const txt = (v, max = 2e6) => (typeof v === 'string' ? v.slice(0, max) : '');
  const num = (v, def = 0) => (Number.isFinite(v) && v >= 0 ? v : def);
  const lista = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
  const fecha = (v) => Math.min(num(v, Date.now()), Date.now());

  const adjuntos = lista(data.adjuntos)
    .filter((a) => okId(a.id))
    .map((a) => {
      const comun = { id: a.id, nombre: txt(a.nombre, 120) || 'Adjunto', tamano: num(a.tamano) };
      const m = /^data:(image\/(?:jpeg|png|webp|gif)|application\/pdf);base64,/.exec(txt(a.dataUrl, 60));
      if (m && /^[A-Za-z0-9+/=]*$/.test(a.dataUrl.slice(m[0].length))) {
        return { ...comun, tipo: m[1], dataUrl: a.dataUrl };
      }
      return typeof a.textoPlano === 'string'
        ? { ...comun, tipo: 'text/plain', textoPlano: txt(a.textoPlano) }
        : null;
    })
    .filter(Boolean);

  const convIds = new Set(data.conversaciones.map((c) => id(c?.id)).filter(Boolean));
  let mensajes = lista(data.mensajes)
    .filter((m) => okId(m.id) && convIds.has(m.conversacionId) && ['user', 'assistant'].includes(m.rol))
    .map((m) => ({
      id: m.id,
      conversacionId: m.conversacionId,
      padreId: id(m.padreId),
      rol: m.rol,
      contenido: txt(m.contenido),
      razonamiento: txt(m.razonamiento),
      modeloId: txt(m.modeloId, 200),
      estado: ['completo', 'cortado', 'error'].includes(m.estado) ? m.estado : 'cortado',
      error:
        m.error && typeof m.error === 'object'
          ? {
              texto: txt(m.error.texto, 400),
              accion: Object.hasOwn(BOTON_ERROR, m.error.accion) ? m.error.accion : ''
            }
          : null,
      nota: txt(m.nota, 80),
      adjuntoIds: Array.isArray(m.adjuntoIds) ? m.adjuntoIds.filter(okId) : [],
      citas: lista(m.citas)
        .filter((c) => typeof c.url === 'string' && /^https?:\/\//.test(c.url))
        .map((c) => ({ url: c.url.slice(0, 2000), titulo: txt(c.titulo, 200) })),
      tokensEntrada: num(m.tokensEntrada),
      tokensSalida: num(m.tokensSalida),
      costo: num(m.costo),
      creado: num(m.creado, Date.now()),
      ultimaHojaId: id(m.ultimaHojaId),
      nombreRama: txt(m.nombreRama, 40),
      demo: m.demo === true
    }));

  // Un padre inexistente, de otro chat o en círculo dejaría mensajes inalcanzables.
  const porId = new Map(mensajes.map((m) => [m.id, m]));
  for (const m of mensajes) {
    if (m.padreId && porId.get(m.padreId)?.conversacionId !== m.conversacionId) m.padreId = null;
  }
  for (const m of mensajes) {
    const vistos = new Set([m.id]);
    for (let p = porId.get(m.padreId); p; p = porId.get(p.padreId)) {
      if (vistos.has(p.id)) {
        m.padreId = null;
        break;
      }
      vistos.add(p.id);
    }
  }
  mensajes = [...porId.values()];

  const porChat = new Map();
  for (const m of mensajes) {
    if (porChat.has(m.conversacionId)) porChat.get(m.conversacionId).push(m);
    else porChat.set(m.conversacionId, [m]);
  }
  const conversaciones = lista(data.conversaciones)
    .filter((c) => okId(c.id))
    .map((c) => {
      const propios = porChat.get(c.id) || [];
      const hojas = hojasDe(indexar(propios));
      const activa = propios.some((m) => m.id === c.hojaActivaId)
        ? c.hojaActivaId
        : hojas.at(-1)?.hoja.id || null;
      return {
        id: c.id,
        titulo: txt(c.titulo, 120) || 'Chat importado',
        creada: fecha(c.creada),
        actualizada: fecha(c.actualizada),
        fijada: c.fijada === true,
        hojaActivaId: activa,
        modeloId: txt(c.modeloId, 200),
        instruccionId: id(c.instruccionId),
        buscarWeb: false,
        borrador: txt(c.borrador, 1e5),
        posicion: null,
        ramas: hojas.length,
        demo: c.demo === true
      };
    });

  const instrucciones = lista(data.instrucciones)
    .filter((i) => okId(i.id) && txt(i.texto))
    .map((i) => ({
      id: i.id,
      nombre: txt(i.nombre, 80) || 'Instrucción',
      texto: txt(i.texto, 1e5),
      inicial: false
    }));

  const gastos = lista(data.gastos)
    .filter((g) => okId(g.id) && num(g.costo) > 0)
    .map((g) => ({
      id: g.id,
      fecha: fecha(g.fecha),
      modeloId: txt(g.modeloId, 200),
      conversacionId: id(g.conversacionId),
      costo: g.costo,
      demo: g.demo === true
    }));

  return { conversaciones, mensajes, adjuntos, instrucciones, gastos };
}

export async function restaurar(archivo) {
  if (archivo.size > MAX_COPIA) return mostrarAviso('La copia supera los 200 MB.', { error: true });
  let copia;
  try {
    copia = normalizarCopia(JSON.parse(await archivo.text()));
  } catch {
    return mostrarAviso('El archivo no es una copia válida de Rama.', { error: true });
  }
  const ops = [];
  const gana = new Set();
  for (const c of copia.conversaciones) {
    const previa = await dbGet('conversaciones', c.id);
    if (previa && previa.actualizada > c.actualizada) continue;
    gana.add(c.id);
    detenerChat(c.id);
    ops.push({ store: 'conversaciones', poner: c });
  }
  const yaHay = new Set(await dbClaves('mensajes'));
  for (const m of copia.mensajes) {
    const previo = yaHay.has(m.id) ? await dbGet('mensajes', m.id) : null;
    if (previo ? gana.has(m.conversacionId) && previo.conversacionId === m.conversacionId : true) {
      ops.push({ store: 'mensajes', poner: m });
    }
  }
  for (const s of ['adjuntos', 'instrucciones', 'gastos']) {
    const hay = new Set(await dbClaves(s));
    ops.push(...copia[s].filter((x) => !hay.has(x.id)).map((x) => ({ store: s, poner: x })));
  }
  await dbLote(ops);
  for (const c of copia.conversaciones) {
    if (gana.has(c.id) && !yaHay.size) continue; // ya viene contada
    const n = hojasDe(indexar(await mensajesDe(c.id))).length;
    await dbActualizar('conversaciones', c.id, (x) => { x.ramas = n; });
  }
  cancelarBorrador();
  await activarChat(estado.chatId || copia.conversaciones[0]?.id || null);
  await renderDatos();
  mostrarAviso(`Copia restaurada: ${plural(copia.conversaciones.length, 'chat', 'chats')}`);
}

export function iniciarCopia() {
  $('#btn-exportar-todo').addEventListener('click', async () => {
    const copia = { version: 1, exportada: Date.now() };
    for (const s of ALMACENES) copia[s] = await dbTodos(s);
    const hoy = new Date();
    const dia = [hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate()]
      .map((n) => String(n).padStart(2, '0'))
      .join('-');
    if (!(await guardarArchivo(copia, `rama-copia-${dia}.json`))) return;
    await setAjuste('ultimaCopiaTs', Date.now());
    await renderDatos();
    mostrarAviso('Copia exportada, sin la clave');
  });

  $('#btn-restaurar-copia').addEventListener('click', () => $('#input-restaurar').click());

  $('#input-restaurar').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (f) await restaurar(f);
    e.target.value = '';
  });

  $('#btn-borrar-todo').addEventListener('click', async () => {
    const r = await abrirDialogo({
      titulo: 'Borrar todo',
      desc: 'Se eliminan los chats, ramas, adjuntos, instrucciones y gastos de este teléfono. No se puede deshacer. La clave se borra aparte, en Clave y gasto.',
      nombre: { etiqueta: 'Escribí BORRAR para confirmar' },
      exige: 'BORRAR',
      aceptar: 'Borrar todo',
      peligro: true
    });
    if (!r) return;
    for (const id of estado.streams.keys()) detenerChat(id);
    cancelarBorrador();
    estado.adjuntosPorChat.clear();
    estado.adjuntos = [];
    estado.chatId = null;
    await dbVaciar(ALMACENES);
    await activarChat(null);
    await renderDatos();
    mostrarAviso('Se borraron todos los datos');
  });
}
