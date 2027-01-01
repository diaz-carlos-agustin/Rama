import {
  BOTON_ERROR,
  ICO_MAS,
  ICO_RAMA,
  TITULO_NUEVO,
  $,
  copiar,
  esc,
  esDemo,
  estado,
  formatoCosto,
  ico,
  mensajeNuevo,
  mostrarAviso,
  textoSinRed,
  uid
} from './base.js';
import { caminoHasta, hermanosDe, hojaDebajoDe, hojasDe, indexar } from './arbol.js';
import { enlace, markdown } from './markdown.js';
import {
  dbActualizar,
  dbBorrar,
  dbGet,
  dbLote,
  dbPoner,
  dbTodos,
  mensajesDe,
  pedirPersistencia,
  setAjuste
} from './db.js';
import { abrirCapa, cerrarCapa } from './navegacion.js';
import {
  abrirModelos,
  aceptaImagenes,
  buscarModelo,
  esGratis,
  modeloPredeterminado,
  modeloUsable,
  nombreModelo
} from './modelos.js';
import { ErrorChat, pedirAOpenRouter } from './openrouter.js';
import { responderDemo } from './demo.js';
import {
  actualizarBotones,
  ajustarAltura,
  callar,
  campo,
  cancelarBorrador,
  leer,
  renderAdjuntos,
  volcarBorrador
} from './entrada.js';

export const zona = $('#zona-chat');

let deps = {
  abrirRamas: async () => {},
  eliminarDesde: async () => {},
  abrirClave: async () => {}
};

// Único lugar que cambia la rama activa: recuerda la hoja visitada en cada mensaje del camino.
export async function activarHoja(convId, hojaId, cambios = {}) {
  const idx = indexar(await mensajesDe(convId));
  for (const m of caminoHasta(idx, hojaId)) {
    if (m.ultimaHojaId !== hojaId) {
      await dbActualizar('mensajes', m.id, (x) => { x.ultimaHojaId = hojaId; });
    }
  }
  return dbActualizar('conversaciones', convId, (c) => {
    Object.assign(c, cambios, { hojaActivaId: hojaId ?? null, ramas: hojasDe(idx).length });
  });
}

export async function asegurarChat() {
  return (await dbGet('conversaciones', estado.chatId)) || crearChat();
}

export async function crearChat() {
  const inicial = (await dbTodos('instrucciones')).find((i) => i.inicial);
  const conv = {
    id: uid(),
    titulo: TITULO_NUEVO,
    creada: Date.now(),
    actualizada: Date.now(),
    fijada: false,
    hojaActivaId: null,
    modeloId: modeloPredeterminado(),
    instruccionId: inicial?.id || null,
    buscarWeb: false,
    borrador: '',
    posicion: null,
    ramas: 0,
    demo: esDemo()
  };
  await dbPoner('conversaciones', conv);
  estado.chatId = conv.id;
  await setAjuste('ultimoChatId', conv.id);
  return conv;
}

// Único lugar que cambia de chat: guarda lo pendiente del anterior y limpia su estado.
export async function activarChat(id) {
  await volcarBorrador();
  if (estado.chatId) {
    if (guardaPosicion) await guardarPosicion();
    estado.adjuntosPorChat.set(estado.chatId, estado.adjuntos);
  }
  estado.chatId = id;
  estado.ramaDesde = null;
  estado.editando = null;
  estado.adjuntos = estado.adjuntosPorChat.get(id) || [];
  callar();
  await setAjuste('ultimoChatId', id);
  const conv = await dbGet('conversaciones', id);
  campo.value = conv?.borrador || '';
  ajustarAltura();
  renderAdjuntos();
  estado.posicionInicial = conv?.posicion ?? null;
  estado.seguirAlFinal = estado.posicionInicial === null;
  await renderChat();
}

function textoCosto(msg) {
  const extra = msg.demo ? ' · simulado' : '';
  if (msg.estado === 'escribiendo') return 'respondiendo…';
  if (msg.costo > 0) return formatoCosto(msg.costo) + extra;
  return (
    (esGratis(buscarModelo(msg.modeloId)) || String(msg.modeloId).endsWith(':free')
      ? 'Gratis'
      : 'costo no informado') + extra
  );
}

function htmlRazonamiento(msg) {
  if (!msg.razonamiento) return '';
  const abierto = estado.razAbiertos.has(msg.id);
  const pensando = msg.estado === 'escribiendo' && !msg.contenido;
  return `<div class="razonamiento">
    <button class="razonamiento-btn" data-accion="ver-razonamiento" aria-expanded="${abierto}">${pensando ? 'Razonando…' : abierto ? 'Ocultar razonamiento' : 'Ver razonamiento'}</button>
    <div class="razonamiento-texto ${abierto ? '' : 'oculto'}">${esc(msg.razonamiento)}</div></div>`;
}

function htmlRespuesta(msg) {
  let h = htmlRazonamiento(msg);
  if (msg.contenido || msg.estado === 'escribiendo') {
    h += `<div class="cuerpo">${msg.contenido ? markdown(msg.contenido) : '<p class="ayuda">Esperando la respuesta…</p>'}</div>`;
  }
  if (msg.citas?.length) {
    h += `<div class="fuentes"><span class="ayuda">Fuentes</span><ol>${msg.citas.map((c) => `<li>${enlace(c.url, c.titulo || c.url)}</li>`).join('')}</ol></div>`;
  }
  if (msg.estado === 'error') {
    const e = msg.error || { texto: 'No se pudo completar la respuesta.' };
    h += `<div class="estado-error-msg" role="alert"><span>${esc(e.texto)}</span><div class="acciones-msg">
      ${BOTON_ERROR[e.accion] ? `<button class="btn-secundario" data-accion="resolver-${esc(e.accion)}">${BOTON_ERROR[e.accion]}</button>` : ''}
      <button class="${BOTON_ERROR[e.accion] ? 'btn-texto' : 'btn-secundario'}" data-accion="regenerar">Reintentar</button></div></div>`;
  } else if (msg.estado === 'cortado') {
    h += `<div class="acciones-msg">
      ${msg.contenido ? '<button class="btn-secundario" data-accion="continuar">Continuar</button>' : ''}
      <button class="${msg.contenido ? 'btn-texto' : 'btn-secundario'}" data-accion="regenerar">Regenerar</button></div>`;
  }
  return h;
}

function crearArticulo(msg, idx, adjuntos, esUltimo) {
  const art = document.createElement('article');
  art.className = 'msg ' + (msg.rol === 'user' ? 'propio' : 'respuesta');
  art.dataset.id = msg.id;
  art.setAttribute('aria-label', msg.rol === 'user' ? 'Mensaje tuyo' : 'Respuesta');

  let cuerpo;
  if (msg.rol !== 'user') {
    cuerpo = `<div class="contenido-respuesta">${htmlRespuesta(msg)}</div>`;
  } else if (estado.editando === msg.id) {
    cuerpo = `<div class="edicion-box"><textarea id="textarea-edicion" aria-label="Editar mensaje">${esc(msg.contenido)}</textarea>
      <div class="edicion-acciones"><button class="btn-texto" data-accion="cancelar-edicion">Cancelar</button>
      <button class="btn-primario btn-auto" data-accion="guardar-edicion">Enviar versión</button></div></div>`;
  } else {
    const chips = (msg.adjuntoIds || [])
      .map((id) => adjuntos.get(id))
      .filter(Boolean)
      .map((a) =>
        a.tipo.startsWith('image/') && a.dataUrl
          ? `<img class="adjunto-img" src="${esc(a.dataUrl)}" alt="${esc(a.nombre)}">`
          : `<span class="adjunto-chip">${esc(a.nombre)}</span>`
      )
      .join('');
    cuerpo =
      (chips ? `<div class="adjuntos-msg">${chips}</div>` : '') +
      (msg.contenido ? `<div class="burbuja">${esc(msg.contenido)}</div>` : '');
  }

  const hermanos = hermanosDe(idx, msg);
  const pos = hermanos.findIndex((h) => h.id === msg.id);
  const selector = hermanos.length < 2 ? '' : `
    <div class="selector-version" role="group" aria-label="Versiones">
      <button data-accion="version-anterior" ${pos === 0 ? 'disabled' : ''} aria-label="Versión anterior">${ico('<path d="M15 6l-6 6 6 6"/>', 16)}</button>
      <button class="ver-etiqueta num" data-accion="ver-ramas" aria-label="Versión ${pos + 1} de ${hermanos.length}. Ver ramas">${ico(ICO_RAMA, 14)}${pos + 1} de ${hermanos.length}</button>
      <button data-accion="version-siguiente" ${pos === hermanos.length - 1 ? 'disabled' : ''} aria-label="Versión siguiente">${ico('<path d="M9 6l6 6-6 6"/>', 16)}</button>
    </div>`;
  const meta =
    msg.rol === 'user'
      ? ''
      : `<span class="msg-meta num">${esc(nombreModelo(msg.modeloId))} · ${esc(textoCosto(msg))}${msg.estado === 'cortado' ? ` · ${esc(msg.nota || 'Cortado')}` : ''}</span>`;
  const sinRespuesta =
    esUltimo &&
    msg.rol === 'user' &&
    estado.editando !== msg.id &&
    !estado.streams.has(msg.conversacionId) &&
    !estado.enviando &&
    !estado.ramaDesde;

  art.innerHTML = `${cuerpo}
    <div class="msg-pie">${selector}${meta}
      <button class="btn-mini" data-accion="menu" aria-label="Acciones del mensaje">${ico(ICO_MAS, 18)}</button>
    </div>${sinRespuesta ? '<div class="acciones-msg"><button class="btn-secundario" data-accion="pedir-respuesta">Pedir respuesta</button></div>' : ''}`;
  return art;
}

function vacio(modeloId) {
  zona.innerHTML = `<div class="estado-vacio"><h2>¿Qué querés preguntar?</h2><p>${esc(nombreModelo(modeloId))}</p></div>`;
}

function irAlFinal() {
  zona.scrollTop = zona.scrollHeight;
}

// ancla: { id, y } mantiene ese mensaje a la misma altura de la pantalla.
export async function renderChat({ ancla = null } = {}) {
  const turno = ++estado.turnoRender;
  const conv = await dbGet('conversaciones', estado.chatId);
  const mensajes = conv ? await mensajesDe(conv.id) : [];
  const idx = indexar(mensajes);
  let camino = conv ? caminoHasta(idx, conv.hojaActivaId) : [];
  if (estado.ramaDesde) {
    const i = camino.findIndex((m) => m.id === estado.ramaDesde);
    if (i >= 0) camino = camino.slice(0, i + 1);
    else estado.ramaDesde = null;
  }
  const adjuntos = new Map();
  for (const id of new Set(camino.flatMap((m) => m.adjuntoIds || []))) {
    const a = await dbGet('adjuntos', id);
    if (a) adjuntos.set(id, a);
  }
  if (turno !== estado.turnoRender) return; // ya empezó otro render más nuevo

  const modelo = modeloUsable(conv?.modeloId);
  $('#top-modelo-nombre').textContent = nombreModelo(modelo);
  $('#chk-buscar-web').checked = Boolean(conv?.buscarWeb);
  $('#franja-rama-nueva').classList.toggle('oculto', !estado.ramaDesde);
  actualizarBotones();

  const previo = zona.scrollTop;
  if (!camino.length) {
    vacio(modelo);
  } else {
    const frag = document.createDocumentFragment();
    camino.forEach((m, i) => frag.append(crearArticulo(m, idx, adjuntos, i === camino.length - 1)));
    zona.replaceChildren(frag);
  }
  const marcado = ancla && zona.querySelector(`.msg[data-id="${CSS.escape(ancla.id)}"]`);
  if (estado.posicionInicial !== null) {
    zona.scrollTop = estado.posicionInicial;
    estado.posicionInicial = null;
  } else if (marcado) {
    zona.scrollTop += marcado.getBoundingClientRect().top - ancla.y;
  } else if (estado.seguirAlFinal) {
    irAlFinal();
  } else {
    zona.scrollTop = previo;
  }
  revisarFinal();
}

// Durante una respuesta solo se redibuja su texto, como mucho cada 80 ms.
let pintado = null;
function pintarEnVivo(msg) {
  if (pintado) return;
  pintado = setTimeout(() => {
    pintado = null;
    if (msg.conversacionId !== estado.chatId || msg.estado !== 'escribiendo') return;
    const el = zona.querySelector(`.msg[data-id="${CSS.escape(msg.id)}"] .contenido-respuesta`);
    if (!el) return;
    el.innerHTML = htmlRespuesta(msg);
    if (estado.seguirAlFinal) irAlFinal();
  }, 80);
}

let guardaPosicion = null;
function revisarFinal() {
  const alFinal = zona.scrollHeight - zona.scrollTop - zona.clientHeight < 60;
  estado.seguirAlFinal = alFinal;
  $('#btn-ir-final').classList.toggle('oculto', alFinal);
  return alFinal;
}

function guardarPosicion() {
  clearTimeout(guardaPosicion);
  guardaPosicion = null;
  const posicion = estado.seguirAlFinal ? null : Math.round(zona.scrollTop);
  return dbActualizar('conversaciones', estado.chatId, (c) => { c.posicion = posicion; });
}

export function volcarPosicion() {
  if (guardaPosicion) return guardarPosicion();
}

export async function cambiarVersion(msgId, delta, btn) {
  const conv = await dbGet('conversaciones', estado.chatId);
  const idx = indexar(await mensajesDe(conv.id));
  const actual = idx.porId.get(msgId);
  if (!actual) return;
  const hermanos = hermanosDe(idx, actual);
  const destino = hermanos[hermanos.findIndex((h) => h.id === msgId) + delta];
  if (!destino) return;
  const y = btn.closest('.msg').getBoundingClientRect().top;
  estado.ramaDesde = null;
  estado.editando = null;
  await activarHoja(conv.id, hojaDebajoDe(idx, destino));
  estado.seguirAlFinal = false;
  await renderChat({ ancla: { id: destino.id, y } });
}

function ocupado() {
  if (!estado.streams.has(estado.chatId)) return false;
  mostrarAviso('Esperá a que termine la respuesta o tocá Detener.');
  return true;
}

export async function enviar() {
  const texto = campo.value.trim();
  const adjuntos = [...estado.adjuntos];
  if (estado.enviando || (!texto && !adjuntos.length) || ocupado()) return;
  if (!esDemo() && !navigator.onLine) return mostrarAviso(textoSinRed(), { error: true });
  estado.enviando = true;
  let conv;
  let msg;
  let modelo;
  try {
    conv = await asegurarChat();
    modelo = modeloUsable(conv.modeloId);
    if (!modelo) {
      return mostrarAviso('Elegí un modelo antes de enviar.', {
        accion: 'Elegir',
        alTocar: () => abrirModelos('chat')
      });
    }
    if (adjuntos.some((a) => a.tipo.startsWith('image/')) && estado.modelosListos && !aceptaImagenes(modelo)) {
      return mostrarAviso(`${nombreModelo(modelo)} no acepta imágenes.`, {
        accion: 'Elegir otro',
        alTocar: () => abrirModelos('chat', { filtro: 'imagenes' })
      });
    }
    const idx = indexar(await mensajesDe(conv.id));
    const padre = [estado.ramaDesde, conv.hojaActivaId].find((id) => id && idx.porId.has(id)) ?? null;
    msg = mensajeNuevo(conv.id, padre, 'user', { contenido: texto, adjuntoIds: adjuntos.map((a) => a.id) });
    cancelarBorrador();
    await dbLote([...adjuntos.map((a) => ({ store: 'adjuntos', poner: a })), { store: 'mensajes', poner: msg }]);
    const cambios = { borrador: '', actualizada: Date.now(), modeloId: modelo };
    if (conv.titulo === TITULO_NUEVO) {
      cambios.titulo = (texto || adjuntos[0].nombre).replace(/\s+/g, ' ').slice(0, 48);
    }
    await activarHoja(conv.id, msg.id, cambios);
  } catch {
    return mostrarAviso('No se pudo guardar el mensaje. El texto sigue en el campo.', { error: true });
  } finally {
    estado.enviando = false;
  }
  campo.value = '';
  estado.adjuntos = [];
  estado.ramaDesde = null;
  estado.seguirAlFinal = true;
  ajustarAltura();
  renderAdjuntos();
  pedirPersistencia();
  await generar(conv.id, msg.id, modelo);
}

async function crearVersionEditada(msgId, texto) {
  if (ocupado()) return;
  const orig = await dbGet('mensajes', msgId);
  if (!orig) return;
  const conv = await dbGet('conversaciones', orig.conversacionId);
  const nuevo = mensajeNuevo(conv.id, orig.padreId, 'user', {
    contenido: texto,
    adjuntoIds: orig.adjuntoIds || []
  });
  await dbPoner('mensajes', nuevo);
  await activarHoja(conv.id, nuevo.id, { actualizada: Date.now() });
  estado.editando = null;
  estado.seguirAlFinal = true;
  await generar(conv.id, nuevo.id, modeloUsable(conv.modeloId));
}

export async function regenerar(msgId, modelo = null) {
  const orig = await dbGet('mensajes', msgId);
  if (!orig || ocupado()) return;
  const conv = await dbGet('conversaciones', orig.conversacionId);
  estado.seguirAlFinal = true;
  // Un intento fallido y vacío se reemplaza: no tiene sentido guardarlo como versión.
  if (orig.estado !== 'completo' && !orig.contenido.trim()) await dbBorrar('mensajes', orig.id);
  await generar(conv.id, orig.padreId, modelo || modeloUsable(conv.modeloId));
}

export async function continuar(msgId) {
  const msg = await dbGet('mensajes', msgId);
  if (!msg || ocupado()) return;
  await generar(msg.conversacionId, msg.padreId, modeloUsable(msg.modeloId), msg);
}

const registrarEnCurso = () =>
  setAjuste('enCurso', Array.from(estado.streams.values(), (f) => f.msgId).filter(Boolean));

// Guarda solo lo que cambia la respuesta. Si el mensaje fue eliminado, no lo recrea.
const guardarRespuesta = (r) =>
  dbActualizar('mensajes', r.id, (m) => {
    for (const k of ['contenido', 'razonamiento', 'estado', 'error', 'nota', 'citas', 'costo', 'tokensEntrada', 'tokensSalida']) {
      m[k] = r[k];
    }
  });

export async function generar(convId, padreId, modeloId, previo = null) {
  if (estado.streams.has(convId)) return;
  const flujo = { ctrl: new AbortController(), msgId: null, motivo: '' };
  estado.streams.set(convId, flujo); // reserva inmediata: evita respuestas dobles
  let resp = null;
  const pedido = { costo: 0 };
  try {
    const conv = await dbGet('conversaciones', convId);
    if (!conv) return;
    const camino = padreId ? caminoHasta(indexar(await mensajesDe(convId)), padreId) : [];
    if (previo) {
      // Se descarta la última palabra, que pudo quedar por la mitad.
      resp = {
        ...previo,
        estado: 'escribiendo',
        error: null,
        nota: '',
        contenido: previo.contenido.replace(/\S+$/, '')
      };
      await dbPoner('mensajes', resp);
    } else {
      resp = mensajeNuevo(convId, padreId, 'assistant', {
        modeloId,
        estado: 'escribiendo',
        demo: esDemo()
      });
      await dbPoner('mensajes', resp);
      await activarHoja(convId, resp.id, { actualizada: Date.now() });
    }
    flujo.msgId = resp.id;
    await registrarEnCurso();
    if (estado.chatId === convId) await renderChat();

    const base = {
      costo: resp.costo || 0,
      entrada: resp.tokensEntrada || 0,
      salida: resp.tokensSalida || 0
    };
    let guardado = Date.now();
    const avance = async () => {
      pintarEnVivo(resp);
      if (Date.now() - guardado >= 500) {
        guardado = Date.now();
        await guardarRespuesta(resp);
      }
    };
    const pedir = esDemo() ? responderDemo : pedirAOpenRouter;
    try {
      await pedir({ conv, camino, resp, seguir: Boolean(previo), flujo, pedido, avance });
      if (!resp.contenido.trim()) throw new ErrorChat('El modelo no devolvió texto.');
      resp.estado = resp.nota ? 'cortado' : 'completo';
    } catch (err) {
      if (err.name === 'AbortError' && !flujo.motivo) {
        resp.estado = 'cortado';
      } else {
        resp.estado = 'error';
        const e = flujo.motivo
          ? new ErrorChat(flujo.motivo)
          : err instanceof ErrorChat
            ? err
            : new ErrorChat(textoSinRed());
        resp.error = { texto: e.message, accion: e.accion || '' };
      }
    }
    resp.costo = base.costo + pedido.costo;
    resp.tokensEntrada = base.entrada + (pedido.entrada || 0);
    resp.tokensSalida = base.salida + (pedido.salida || 0);
    await guardarRespuesta(resp);
    if (pedido.costo > 0) {
      await dbPoner('gastos', {
        id: uid(),
        fecha: Date.now(),
        modeloId: resp.modeloId,
        conversacionId: convId,
        costo: pedido.costo,
        demo: Boolean(resp.demo)
      });
    }
  } catch {
    mostrarAviso('No se pudo guardar la respuesta en el teléfono.', { error: true });
  } finally {
    if (estado.streams.get(convId) === flujo) estado.streams.delete(convId);
    await registrarEnCurso().catch(() => {});
    if (estado.chatId === convId) {
      await renderChat();
      if (resp?.estado === 'completo') {
        $('#anuncio').textContent = 'Respuesta completa';
        if (estado.vozAuto) leer(resp.contenido);
      }
    }
  }
}

async function abrirMenuMensaje(msgId, disparador = null) {
  const msg = await dbGet('mensajes', msgId);
  if (!msg) return;
  estado.msgMenuId = msgId;
  const propio = msg.rol === 'user';
  const enCurso = msg.estado === 'escribiendo';
  $('#acc-msg-editar').classList.toggle('oculto', !propio);
  $('#acc-msg-regenerar').classList.toggle('oculto', propio);
  $('#acc-msg-regenerar-otro').classList.toggle('oculto', propio);
  $('#acc-msg-rama').disabled = enCurso;
  $('#acc-msg-copiar').disabled = !msg.contenido;
  $('#acc-msg-escuchar').disabled = !msg.contenido;
  $('#acc-msg-escuchar .fila-titulo').textContent = globalThis.speechSynthesis?.speaking
    ? 'Detener lectura'
    : 'Escuchar';
  abrirCapa('capa-acciones-msg', disparador);
}

export function iniciarConversacion(nuevasDeps) {
  deps = { ...deps, ...nuevasDeps };

  zona.addEventListener('scroll', () => {
    revisarFinal();
    clearTimeout(guardaPosicion);
    guardaPosicion = setTimeout(guardarPosicion, 400);
  }, { passive: true });
  zona.addEventListener('load', () => { if (estado.seguirAlFinal) irAlFinal(); }, true);
  $('#btn-ir-final').addEventListener('click', () => { irAlFinal(); revisarFinal(); });

  const ACCIONES = {
    menu: (id, btn) => abrirMenuMensaje(id, btn),
    'ver-razonamiento': (id, btn) => {
      const abierto = estado.razAbiertos.has(id);
      estado.razAbiertos[abierto ? 'delete' : 'add'](id);
      btn.nextElementSibling.classList.toggle('oculto', abierto);
      btn.setAttribute('aria-expanded', !abierto);
      if (btn.textContent !== 'Razonando…') {
        btn.textContent = abierto ? 'Ver razonamiento' : 'Ocultar razonamiento';
      }
    },
    'copiar-codigo': (id, btn) =>
      copiar(btn.closest('.codigo').querySelector('code').textContent, 'Código copiado'),
    'version-anterior': (id, btn) => cambiarVersion(id, -1, btn),
    'version-siguiente': (id, btn) => cambiarVersion(id, 1, btn),
    'ver-ramas': (id, btn) => deps.abrirRamas(btn),
    'cancelar-edicion': async () => {
      estado.editando = null;
      await renderChat();
    },
    'guardar-edicion': async (id) => {
      const texto = $('#textarea-edicion').value.trim();
      if (!texto) return mostrarAviso('Escribí el mensaje antes de enviarlo.');
      await crearVersionEditada(id, texto);
    },
    regenerar: (id) => regenerar(id),
    continuar: (id) => continuar(id),
    'pedir-respuesta': async (id) => {
      const conv = await dbGet('conversaciones', estado.chatId);
      await generar(conv.id, id, modeloUsable(conv.modeloId));
    },
    'resolver-clave': (id, btn) => deps.abrirClave(btn),
    'resolver-gratis': (id, btn) => abrirModelos('regenerar', { msgId: id, disparador: btn, filtro: 'gratis' }),
    'resolver-modelo': (id, btn) => abrirModelos('regenerar', { msgId: id, disparador: btn })
  };

  zona.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-accion]');
    const id = btn?.closest('.msg')?.dataset.id;
    if (id && Object.hasOwn(ACCIONES, btn.dataset.accion)) ACCIONES[btn.dataset.accion](id, btn);
  });

  // Mantener apretado (solo táctil). Se cancela al desplazar.
  const toque = { timer: null, x: 0, y: 0 };
  const soltar = () => { clearTimeout(toque.timer); toque.timer = null; };
  zona.addEventListener('pointerdown', (e) => {
    soltar();
    if (e.pointerType === 'mouse' || e.target.closest('button, textarea, a, pre, .tabla-wrap')) return;
    const id = e.target.closest('.msg')?.dataset.id;
    if (!id) return;
    toque.x = e.clientX;
    toque.y = e.clientY;
    toque.timer = setTimeout(() => {
      getSelection()?.removeAllRanges();
      abrirMenuMensaje(id);
    }, 500);
  });
  zona.addEventListener('pointermove', (e) => {
    if (toque.timer && Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 10) soltar();
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) zona.addEventListener(ev, soltar);

  const alElegir = (id, fn) => $(id).addEventListener('click', () => {
    cerrarCapa();
    fn(estado.msgMenuId);
  });
  alElegir('#acc-msg-copiar', async (id) => {
    const m = await dbGet('mensajes', id);
    if (m) await copiar(m.contenido, 'Mensaje copiado');
  });
  alElegir('#acc-msg-rama', async (id) => {
    if (ocupado()) return;
    estado.ramaDesde = id;
    estado.editando = null;
    estado.seguirAlFinal = true;
    await renderChat();
    campo.focus();
  });
  alElegir('#acc-msg-editar', async (id) => {
    if (ocupado()) return;
    estado.editando = id;
    await renderChat();
    const t = $('#textarea-edicion');
    if (t) {
      t.focus({ preventScroll: true });
      t.setSelectionRange(t.value.length, t.value.length);
      t.scrollIntoView({ block: 'nearest' });
    }
  });
  alElegir('#acc-msg-regenerar', (id) => regenerar(id));
  alElegir('#acc-msg-regenerar-otro', (id) => {
    if (!ocupado()) abrirModelos('regenerar', { msgId: id });
  });
  alElegir('#acc-msg-escuchar', async (id) => {
    if (globalThis.speechSynthesis?.speaking) return callar();
    const m = await dbGet('mensajes', id);
    if (m) leer(m.contenido);
  });
  alElegir('#acc-msg-eliminar', (id) => deps.eliminarDesde(id));
}
