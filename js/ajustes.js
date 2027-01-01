import {
  ICO_MAS_V,
  $,
  $$,
  decimal,
  detenerChat,
  esc,
  esDemo,
  estado,
  formatoCosto,
  ico,
  mostrarAviso,
  plural,
  uid
} from './base.js';
import {
  dbActualizar,
  dbBorrar,
  dbGet,
  dbLote,
  dbPoner,
  dbTodos,
  setAjuste
} from './db.js';
import { abrirCapa, abrirDialogo, abrirMenu } from './navegacion.js';
import { cargarModelos, modeloPredeterminado, nombreModelo } from './modelos.js';
import { RE_CLAVE, consultarClave } from './openrouter.js';
import { cancelarBorrador } from './entrada.js';
import { activarChat, asegurarChat, renderChat } from './conversacion.js';
import { limpiarAdjuntosLuego } from './chats.js';

// Solo se guarda después de que OpenRouter la acepta.
export async function probarClave(entrada, salida) {
  const nueva = entrada.value.trim();
  const clave = nueva || estado.clave;
  const decir = (t, error = false) => {
    salida.textContent = t;
    if (error) mostrarAviso(t, { error: true });
    return false;
  };
  if (!clave) return decir('Escribí una clave primero.');
  if (!RE_CLAVE.test(clave)) {
    return decir('Esa clave no parece de OpenRouter: empiezan con sk-or-. No se envió.', true);
  }
  decir('Probando clave…');
  let d;
  try {
    d = await consultarClave(clave);
  } catch (err) {
    return decir(err.message, true);
  }
  const veniaDeDemo = esDemo();
  estado.clave = clave;
  entrada.value = '';
  await setAjuste('clave', clave);
  await setAjuste('bienvenidaVista', true);
  $('#franja-demo').classList.add('oculto');
  salida.textContent = Number.isFinite(d.limit)
    ? `Límite: US$ ${decimal(d.limit, 2)}. Disponible: US$ ${decimal(d.limit_remaining ?? 0, 2)}.`
    : 'Esta clave no tiene límite de gasto. Te conviene ponerle uno en openrouter.ai/settings/keys.';
  mostrarAviso('Clave probada');
  await cargarModelos(veniaDeDemo);
  return veniaDeDemo ? 'nueva' : 'igual';
}

export async function ofrecerBorrarDemo() {
  const demos = (await dbTodos('conversaciones')).filter((c) => c.demo);
  if (!demos.length) return;
  const r = await abrirDialogo({
    titulo: '¿Eliminar los chats de la demo?',
    desc: `Hay ${plural(demos.length, 'chat', 'chats')} con respuestas simuladas.`,
    aceptar: 'Eliminar',
    cancelar: 'Conservar'
  });
  if (!r) return;
  const ids = new Set(demos.map((c) => c.id));
  const mensajes = (await dbTodos('mensajes')).filter((m) => ids.has(m.conversacionId));
  const gastos = (await dbTodos('gastos')).filter((g) => g.demo);
  ids.forEach(detenerChat);
  await dbLote([
    ...demos.map((c) => ({ store: 'conversaciones', borrar: c.id })),
    ...mensajes.map((m) => ({ store: 'mensajes', borrar: m.id })),
    ...gastos.map((g) => ({ store: 'gastos', borrar: g.id }))
  ]);
  limpiarAdjuntosLuego();
  if (ids.has(estado.chatId)) {
    cancelarBorrador();
    estado.chatId = null;
    await activarChat((await dbTodos('conversaciones'))[0]?.id || null);
  }
}

export async function renderClave() {
  const cargada = Boolean(estado.clave);
  $('#input-clave-ajustes').value = '';
  $('#input-clave-ajustes').placeholder = cargada
    ? `Cargada, termina en ${estado.clave.slice(-4)}`
    : 'sk-or-v1-...';
  $('#btn-borrar-clave').classList.toggle('oculto', !cargada);
  $('#clave-info-limite').textContent = '';
  $('#gasto-titulo').textContent = cargada ? 'Gasto del mes' : 'Gasto simulado del mes';
  const mes = new Date();
  mes.setDate(1);
  mes.setHours(0, 0, 0, 0);
  const gastos = (await dbTodos('gastos')).filter(
    (g) => g.fecha >= mes.getTime() && Boolean(g.demo) !== cargada
  );
  $('#gasto-mes-total').textContent = formatoCosto(gastos.reduce((s, g) => s + g.costo, 0));
  const titulos = new Map((await dbTodos('conversaciones')).map((c) => [c.id, c.titulo]));
  const tabla = (campoId, nombre) => {
    const suma = new Map();
    for (const g of gastos) suma.set(g[campoId], (suma.get(g[campoId]) || 0) + g.costo);
    return suma.size
      ? [...suma]
          .sort((a, b) => b[1] - a[1])
          .map(
            ([id, c]) =>
              `<div class="dato-par"><span>${esc(nombre(id))}</span><strong class="num">${esc(formatoCosto(c))}</strong></div>`
          )
          .join('')
      : '<p class="ayuda">Sin gastos este mes.</p>';
  };
  $('#gasto-por-modelo').innerHTML = tabla('modeloId', nombreModelo);
  $('#gasto-por-chat').innerHTML = tabla('conversacionId', (id) => titulos.get(id) || 'Chat eliminado');
}

export async function abrirClave(disparador) {
  await renderClave();
  abrirCapa('capa-clave', disparador);
}

export async function renderAjustes() {
  $('#aj-clave-resumen').textContent = estado.clave ? 'Clave cargada' : 'Modo demo';
  const conv = await dbGet('conversaciones', estado.chatId);
  const inst = await dbGet('instrucciones', conv?.instruccionId);
  $('#aj-inst-resumen').textContent = inst ? `En este chat: ${inst.nombre}` : 'Ninguna en este chat';
  $('#aj-modelo-resumen').textContent = nombreModelo(modeloPredeterminado());
  $('#chk-voz-auto').checked = estado.vozAuto;
  $$('#filtros-tema .filtro').forEach((f) => {
    f.classList.toggle('activo', f.dataset.tema === estado.tema);
    f.setAttribute('aria-pressed', f.dataset.tema === estado.tema);
  });
}

export function aplicarTema(tema) {
  estado.tema = ['claro', 'oscuro'].includes(tema) ? tema : 'sistema';
  const r = document.documentElement;
  if (estado.tema === 'sistema') r.removeAttribute('data-tema');
  else r.setAttribute('data-tema', estado.tema);
  $$('meta[name="theme-color"]').forEach((m) => {
    const oscuro = estado.tema === 'oscuro' || (estado.tema === 'sistema' && m.media.includes('dark'));
    m.content = oscuro ? '#0E1214' : '#FFFFFF';
  });
}

export async function renderInstrucciones() {
  const insts = await dbTodos('instrucciones');
  const conv = await dbGet('conversaciones', estado.chatId);
  $('#lista-instrucciones').innerHTML = insts.length
    ? insts
        .map((i) => {
          const activa = conv?.instruccionId === i.id;
          return `
            <div class="fila ${activa ? 'elegida' : ''}">
              <button class="fila-texto" data-usar-inst="${esc(i.id)}" aria-pressed="${activa}">
                <span class="fila-titulo">${esc(i.nombre)}${i.inicial ? ' · Inicial' : ''}</span><span class="fila-detalle">${esc(i.texto)}</span>
              </button>
              <button class="btn-icono" data-menu-inst="${esc(i.id)}" aria-label="Acciones de ${esc(i.nombre)}">${ico(ICO_MAS_V)}</button>
            </div>`;
        })
        .join('')
    : '<p class="ayuda">Todavía no creaste instrucciones.</p>';
}

async function editarInstruccion(i = null) {
  const r = await abrirDialogo({
    titulo: i ? 'Editar instrucción' : 'Nueva instrucción',
    nombre: { etiqueta: 'Nombre', valor: i?.nombre, ejemplo: 'Ej.: Conciso' },
    texto: { etiqueta: 'Texto', valor: i?.texto, ejemplo: 'Ej.: Respondé en pocas líneas y con ejemplos.' }
  });
  if (!r) return;
  await dbPoner('instrucciones', {
    inicial: false,
    ...i,
    id: i?.id || uid(),
    nombre: r.nombre.slice(0, 80),
    texto: r.texto
  });
  await renderInstrucciones();
}

export function iniciarAjustes() {
  $('#btn-probar-clave').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const r = await probarClave($('#input-clave-ajustes'), $('#clave-info-limite'));
    btn.disabled = false;
    if (!r) return;
    const info = $('#clave-info-limite').textContent;
    if (r === 'nueva') await ofrecerBorrarDemo();
    await renderClave();
    $('#clave-info-limite').textContent = info;
    await renderAjustes();
    await renderChat();
  });

  $('#btn-borrar-clave').addEventListener('click', async () => {
    for (const id of estado.streams.keys()) detenerChat(id);
    estado.clave = '';
    await dbLote(['clave', 'modelosCache', 'modelosCacheTs'].map((k) => ({ store: 'ajustes', borrar: k })));
    await cargarModelos();
    $('#franja-demo').classList.remove('oculto');
    await renderClave();
    $('#clave-info-limite').textContent =
      'Clave borrada de este teléfono. Para anularla, eliminala también en openrouter.ai/settings/keys.';
    await renderAjustes();
    await renderChat();
  });

  $('#filtros-tema').addEventListener('click', async (e) => {
    const f = e.target.closest('.filtro');
    if (!f) return;
    aplicarTema(f.dataset.tema);
    await setAjuste('tema', estado.tema);
    await renderAjustes();
  });

  $('#chk-voz-auto').addEventListener('change', async (e) => {
    estado.vozAuto = e.target.checked;
    await setAjuste('vozAuto', estado.vozAuto);
  });

  $('#btn-nueva-instruccion').addEventListener('click', () => editarInstruccion());

  $('#lista-instrucciones').addEventListener('click', async (e) => {
    const usar = e.target.closest('[data-usar-inst]');
    if (usar) {
      const conv = await asegurarChat();
      const id = conv.instruccionId === usar.dataset.usarInst ? null : usar.dataset.usarInst;
      await dbActualizar('conversaciones', conv.id, (c) => { c.instruccionId = id; });
      await renderInstrucciones();
      await renderAjustes();
      return mostrarAviso(id ? 'Instrucción aplicada a este chat' : 'Instrucción quitada de este chat');
    }
    const menu = e.target.closest('[data-menu-inst]');
    const inst = menu && (await dbGet('instrucciones', menu.dataset.menuInst));
    if (!inst) return;
    abrirMenu(
      inst.nombre,
      [
        {
          texto: inst.inicial ? 'Dejar de usar en chats nuevos' : 'Usar en chats nuevos',
          accion: async () => {
            const todas = await dbTodos('instrucciones');
            await dbLote(
              todas.map((i) => ({
                store: 'instrucciones',
                poner: { ...i, inicial: i.id === inst.id && !inst.inicial }
              }))
            );
            await renderInstrucciones();
          }
        },
        { texto: 'Editar', accion: () => editarInstruccion(inst) },
        {
          texto: 'Eliminar',
          peligro: true,
          accion: async () => {
            await dbBorrar('instrucciones', inst.id);
            await renderInstrucciones();
            mostrarAviso('Instrucción eliminada', {
              accion: 'Deshacer',
              alTocar: async () => {
                await dbPoner('instrucciones', inst);
                await renderInstrucciones();
              }
            });
          }
        }
      ],
      menu
    );
  });
}
