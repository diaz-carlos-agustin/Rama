import {
  ICO_MAS_V,
  ICO_RAMA,
  TITULO_NUEVO,
  $,
  detenerChat,
  esc,
  esDemo,
  estado,
  formatoFecha,
  grupoFecha,
  ico,
  mostrarAviso,
  plural,
  uid
} from './base.js';
import {
  caminoHasta,
  descendientesDe,
  hermanosDe,
  hojaDebajoDe,
  hojasDe,
  indexar,
  nodoPropio
} from './arbol.js';
import { dbActualizar, dbClaves, dbGet, dbLote, dbTodos, mensajesDe } from './db.js';
import { abrirCapa, abrirDialogo, abrirMenu, cerrarCapa, cerrarTodas } from './navegacion.js';
import { nombreModelo } from './modelos.js';
import { cancelarBorrador, volcarBorrador } from './entrada.js';
import { activarChat, activarHoja, crearChat, renderChat } from './conversacion.js';

let deps = {
  guardarArchivo: async () => false
};

const cerrarEscritura = (m) => (m.estado === 'escribiendo' ? { ...m, estado: 'cortado' } : m);

export function nombreDeRama(idx, hojaId) {
  const n = nodoPropio(idx, hojaId);
  if (!n) return 'Rama';
  if (n.nombreRama) return n.nombreRama;
  if (hermanosDe(idx, n).length < 2) return 'Rama principal';
  const resumen = (m, max) => m.nombreRama || m.contenido.trim().replace(/\s+/g, ' ').slice(0, max) || 'Adjunto';
  if (n.rol !== 'assistant') return resumen(n, 40);
  // Misma pregunta, distinta respuesta: se distinguen por modelo y, si se repite, por número.
  const pregunta = idx.porId.get(n.padreId);
  const iguales = hermanosDe(idx, n).filter((h) => h.modeloId === n.modeloId);
  return `${pregunta ? resumen(pregunta, 28) + ' · ' : ''}${nombreModelo(n.modeloId)}${iguales.length > 1 ? ` (${iguales.indexOf(n) + 1})` : ''}`;
}

export async function chatNuevo() {
  const libre = (await dbTodos('conversaciones')).find(
    (c) => !c.hojaActivaId && c.titulo === TITULO_NUEVO && !c.borrador
  );
  if (libre) return activarChat(libre.id);
  await volcarBorrador();
  const anterior = estado.chatId;
  const conv = await crearChat();
  estado.chatId = anterior; // activarChat guarda lo pendiente del chat que se deja
  await activarChat(conv.id);
}

export async function renderChats() {
  const q = $('#buscar-chats').value.trim().toLowerCase();
  const todos = await dbTodos('conversaciones');
  const convs = todos
    .filter((c) => !q || c.titulo.toLowerCase().includes(q))
    .sort((a, b) => b.actualizada - a.actualizada);
  const cont = $('#lista-chats');
  if (!convs.length) {
    cont.innerHTML = todos.length
      ? '<div class="estado-vacio"><p>No hay chats con ese nombre</p></div>'
      : '<div class="estado-vacio"><p>Todavía no hay chats</p><button class="btn-secundario" data-empezar>Empezar uno</button></div>';
    return;
  }
  const grupos = new Map();
  for (const c of convs) {
    const g = c.fijada ? 'Fijados' : grupoFecha(c.actualizada);
    if (grupos.has(g)) grupos.get(g).push(c);
    else grupos.set(g, [c]);
  }
  const orden = ['Fijados', 'Hoy', 'Ayer', 'Últimos 7 días', 'Anteriores'].filter((g) => grupos.has(g));
  cont.innerHTML = orden.map((g) => `<h3 class="seccion-titulo">${g}</h3>` + grupos.get(g).map((c) => {
    const activa = c.id === estado.chatId;
    const detalle = [
      estado.streams.has(c.id) ? 'Respondiendo…' : '',
      c.demo && !esDemo() ? 'Demo' : '',
      nombreModelo(c.modeloId),
      plural(Math.max(1, c.ramas || 1), 'rama', 'ramas'),
      formatoFecha(c.actualizada)
    ].filter(Boolean).join(' · ');
    return `
      <div class="fila ${activa ? 'elegida' : ''}">
        <button class="fila-texto" data-abrir-chat="${esc(c.id)}" ${activa ? 'aria-current="true"' : ''}>
          <span class="fila-titulo">${esc(c.titulo)}</span><span class="fila-detalle">${esc(detalle)}</span>
        </button>
        <button class="btn-icono" data-menu-chat="${esc(c.id)}" aria-label="Acciones de ${esc(c.titulo)}">${ico(ICO_MAS_V)}</button>
      </div>`;
  }).join('')).join('');
}

// Elimina adjuntos que ya no usa ningún mensaje, después de que vence «Deshacer».
let limpieza = null;
export function limpiarAdjuntosLuego() {
  clearTimeout(limpieza);
  limpieza = setTimeout(limpiarAdjuntos, 8000);
}

export async function limpiarAdjuntos() {
  if (estado.enviando) return limpiarAdjuntosLuego();
  const ids = await dbClaves('adjuntos');
  if (!ids.length) return;
  const usados = new Set((await dbTodos('mensajes')).flatMap((m) => m.adjuntoIds || []));
  await dbLote(ids.filter((id) => !usados.has(id)).map((id) => ({ store: 'adjuntos', borrar: id })));
}

export async function renderRamas() {
  const cont = $('#lista-ramas');
  const conv = await dbGet('conversaciones', estado.chatId);
  const idx = indexar(conv ? await mensajesDe(conv.id) : []);
  const hojas = hojasDe(idx);
  if (!hojas.length) {
    cont.innerHTML = '<p class="ayuda">Todavía no hay mensajes en este chat.</p>';
    return;
  }
  cont.innerHTML = hojas.map(({ hoja, nivel }) => {
    const activa = hoja.id === conv.hojaActivaId;
    const nombre = nombreDeRama(idx, hoja.id);
    const camino = caminoHasta(idx, hoja.id);
    const modelo = [...camino].reverse().find((m) => m.modeloId)?.modeloId || conv.modeloId;
    return `
      <div class="rama-nodo ${activa ? 'activa' : ''}" style="padding-left:${Math.min(5, nivel) * 16 + 8}px">
        <div class="rama-linea-wrap">${ico(ICO_RAMA, 18)}</div>
        <button class="rama-btn-main" data-ir-rama="${esc(hoja.id)}" ${activa ? 'aria-current="true"' : ''}>
          <span class="fila-texto"><span class="fila-titulo dos-lineas">${esc(nombre)}</span>
          <span class="fila-detalle num">${plural(camino.length, 'mensaje', 'mensajes')} · ${esc(nombreModelo(modelo))}</span></span>
        </button>
        <button class="btn-icono" data-menu-rama="${esc(hoja.id)}" aria-label="Acciones de ${esc(nombre)}">${ico(ICO_MAS_V)}</button>
      </div>`;
  }).join('');
}

export async function abrirRamas(disparador) {
  await renderRamas();
  abrirCapa('capa-ramas', disparador);
}

export async function separarRama(hojaId, nombre) {
  const conv = await dbGet('conversaciones', estado.chatId);
  const camino = caminoHasta(indexar(await mensajesDe(conv.id)), hojaId);
  const nuevoId = uid();
  const ids = new Map(camino.map((m) => [m.id, uid()]));
  const ultima = ids.get(hojaId);
  await dbLote([
    ...camino.map((m) => ({
      store: 'mensajes',
      poner: {
        ...cerrarEscritura(m),
        id: ids.get(m.id),
        conversacionId: nuevoId,
        padreId: ids.get(m.padreId) ?? null,
        ultimaHojaId: ultima,
        nombreRama: ''
      }
    })),
    {
      store: 'conversaciones',
      poner: {
        ...conv,
        id: nuevoId,
        titulo: nombre === 'Rama principal' ? conv.titulo : nombre,
        creada: Date.now(),
        actualizada: Date.now(),
        fijada: false,
        hojaActivaId: ultima,
        borrador: '',
        posicion: null,
        ramas: 1
      }
    }
  ]);
  cerrarTodas();
  await activarChat(nuevoId);
  mostrarAviso('Rama separada en un chat nuevo');
}

export async function eliminarDesde(raizId) {
  const convId = estado.chatId;
  const conv = await dbGet('conversaciones', convId);
  const idx = indexar(await mensajesDe(convId));
  const raiz = idx.porId.get(raizId);
  if (!conv || !raiz) return;
  const ids = new Set(descendientesDe(idx, raizId));
  if (ids.has(estado.streams.get(convId)?.msgId)) detenerChat(convId);
  const borrados = [...ids].map((id) => idx.porId.get(id));
  const hermanos = hermanosDe(idx, raiz);
  const vecino = hermanos[hermanos.indexOf(raiz) - 1] || hermanos[hermanos.indexOf(raiz) + 1];
  const antes = conv.hojaActivaId;
  await dbLote(borrados.map((m) => ({ store: 'mensajes', borrar: m.id })));
  if (ids.has(estado.ramaDesde)) estado.ramaDesde = null;
  if (ids.has(estado.editando)) estado.editando = null;
  await activarHoja(
    convId,
    ids.has(antes) ? (vecino ? hojaDebajoDe(idx, vecino) : raiz.padreId ?? null) : antes
  );
  await renderChat();
  limpiarAdjuntosLuego();
  mostrarAviso(borrados.length === 1 ? 'Se eliminó 1 mensaje' : `Se eliminaron ${borrados.length} mensajes`, {
    accion: 'Deshacer',
    alTocar: async () => {
      await dbLote(borrados.map((m) => ({ store: 'mensajes', poner: cerrarEscritura(m) })));
      await activarHoja(convId, antes);
      if (estado.chatId === convId) await renderChat();
      if (estado.pila.at(-1)?.id === 'capa-ramas') await renderRamas();
    }
  });
}

export function iniciarChats(nuevasDeps) {
  deps = { ...deps, ...nuevasDeps };

  $('#buscar-chats').addEventListener('input', renderChats);

  $('#lista-chats').addEventListener('click', async (e) => {
    if (e.target.closest('[data-empezar]')) {
      cerrarCapa();
      return chatNuevo();
    }
    const abrir = e.target.closest('[data-abrir-chat]');
    if (abrir) {
      cerrarCapa();
      return activarChat(abrir.dataset.abrirChat);
    }
    const menu = e.target.closest('[data-menu-chat]');
    if (!menu) return;
    const conv = await dbGet('conversaciones', menu.dataset.menuChat);
    if (!conv) return;
    estado.chatMenuId = conv.id;
    $('#acciones-chat-titulo').textContent = conv.titulo;
    $('#acc-chat-fijar-txt').textContent = conv.fijada ? 'Desfijar' : 'Fijar';
    abrirCapa('capa-acciones-chat', menu);
  });

  $('#acc-chat-renombrar').addEventListener('click', async () => {
    const conv = await dbGet('conversaciones', estado.chatMenuId);
    cerrarCapa();
    if (!conv) return;
    const r = await abrirDialogo({ titulo: 'Renombrar chat', nombre: { etiqueta: 'Título', valor: conv.titulo } });
    if (!r) return;
    await dbActualizar('conversaciones', conv.id, (c) => { c.titulo = r.nombre.slice(0, 120); });
    await renderChats();
  });

  $('#acc-chat-fijar').addEventListener('click', async () => {
    cerrarCapa();
    await dbActualizar('conversaciones', estado.chatMenuId, (c) => { c.fijada = !c.fijada; });
    await renderChats();
  });

  $('#acc-chat-exportar').addEventListener('click', async () => {
    cerrarCapa();
    const conv = await dbGet('conversaciones', estado.chatMenuId);
    if (!conv) return;
    const mensajes = await mensajesDe(conv.id);
    const adjuntos = [];
    for (const id of new Set(mensajes.flatMap((m) => m.adjuntoIds || []))) {
      const a = await dbGet('adjuntos', id);
      if (a) adjuntos.push(a);
    }
    const inst = await dbGet('instrucciones', conv.instruccionId);
    const nombre =
      conv.titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').slice(0, 32) ||
      'chat';
    if (
      await deps.guardarArchivo(
        {
          version: 1,
          exportada: Date.now(),
          conversaciones: [conv],
          mensajes,
          adjuntos,
          instrucciones: inst ? [inst] : []
        },
        `rama-${nombre}.json`
      )
    ) {
      mostrarAviso('Chat exportado, sin la clave');
    }
  });

  $('#acc-chat-eliminar').addEventListener('click', async () => {
    cerrarCapa();
    const id = estado.chatMenuId;
    const conv = await dbGet('conversaciones', id);
    if (!conv) return;
    detenerChat(id);
    const mensajes = await mensajesDe(id);
    await dbLote([
      { store: 'conversaciones', borrar: id },
      ...mensajes.map((m) => ({ store: 'mensajes', borrar: m.id }))
    ]);
    const eraActivo = estado.chatId === id;
    if (eraActivo) {
      cancelarBorrador();
      estado.chatId = null;
      const otras = (await dbTodos('conversaciones')).sort((a, b) => b.actualizada - a.actualizada);
      await activarChat(otras[0]?.id || null);
    }
    await renderChats();
    limpiarAdjuntosLuego();
    mostrarAviso('Chat eliminado', {
      accion: 'Deshacer',
      alTocar: async () => {
        await dbLote([
          { store: 'conversaciones', poner: conv },
          ...mensajes.map((m) => ({ store: 'mensajes', poner: cerrarEscritura(m) }))
        ]);
        if (eraActivo) await activarChat(id);
        await renderChats();
      }
    });
  });

  $('#lista-ramas').addEventListener('click', async (e) => {
    const ir = e.target.closest('[data-ir-rama]');
    if (ir) {
      cerrarCapa();
      estado.ramaDesde = null;
      estado.editando = null;
      estado.seguirAlFinal = true;
      await activarHoja(estado.chatId, ir.dataset.irRama);
      return renderChat();
    }
    const menu = e.target.closest('[data-menu-rama]');
    if (!menu) return;
    const hojaId = menu.dataset.menuRama;
    const idx = indexar(await mensajesDe(estado.chatId));
    const propio = nodoPropio(idx, hojaId);
    if (!propio) return;
    const nombre = nombreDeRama(idx, hojaId);
    abrirMenu(
      nombre,
      [
        {
          texto: 'Renombrar',
          accion: async () => {
            const r = await abrirDialogo({ titulo: 'Renombrar rama', nombre: { etiqueta: 'Nombre', valor: nombre } });
            if (!r) return;
            await dbActualizar('mensajes', propio.id, (m) => { m.nombreRama = r.nombre.slice(0, 40); });
            await renderRamas();
          }
        },
        { texto: 'Separar en chat nuevo', accion: () => separarRama(hojaId, nombre) },
        {
          texto: 'Eliminar rama',
          peligro: true,
          accion: async () => {
            await eliminarDesde(propio.id);
            await renderRamas();
          }
        }
      ],
      menu
    );
  });
}
