import { VISTA_PREVIA, $, alTocar, esDemo, estado, mostrarAviso } from './base.js';
import { dbActualizar, dbTodos, getAjuste, iniciarDB, migrar, setAjuste } from './db.js';
import { abrirCapa, cerrarCapa, iniciarNavegacion } from './navegacion.js';
import { abrirModelos, cargarModelos, iniciarModelos } from './modelos.js';
import { MODELOS_DEMO, entrarEnDemo } from './demo.js';
import {
  actualizarBotones,
  ajustarAltura,
  campo,
  iniciarEntrada,
  volcarBorrador
} from './entrada.js';
import {
  activarChat,
  asegurarChat,
  enviar,
  iniciarConversacion,
  regenerar,
  renderChat,
  volcarPosicion,
  zona
} from './conversacion.js';
import {
  abrirRamas,
  chatNuevo,
  eliminarDesde,
  iniciarChats,
  limpiarAdjuntos,
  renderChats
} from './chats.js';
import {
  abrirClave,
  aplicarTema,
  iniciarAjustes,
  ofrecerBorrarDemo,
  probarClave,
  renderAjustes,
  renderInstrucciones
} from './ajustes.js';
import { guardarArchivo, iniciarCopia, renderDatos } from './copia.js';

const estadoRed = () => $('#franja-offline').classList.toggle('oculto', navigator.onLine);

function conectarModulos() {
  iniciarNavegacion();
  iniciarModelos({
    modelosDemo: MODELOS_DEMO,
    asegurarChat,
    renderChat,
    regenerar,
    renderAjustes
  });
  iniciarEntrada({ enviar, asegurarChat, renderChat });
  iniciarConversacion({ abrirRamas, eliminarDesde, abrirClave });
  iniciarChats({ guardarArchivo });
  iniciarAjustes();
  iniciarCopia();

  alTocar('#btn-abrir-chats', async (b) => {
    $('#buscar-chats').value = '';
    await renderChats();
    abrirCapa('capa-chats', b);
  });
  alTocar('#btn-abrir-modelos', (b) => abrirModelos('chat', { disparador: b }));
  alTocar('#btn-abrir-ramas', (b) => abrirRamas(b));
  alTocar('#btn-abrir-adjuntar', (b) => abrirCapa('capa-adjuntar', b));
  alTocar('#btn-abrir-ajustes', async (b) => {
    await renderAjustes();
    abrirCapa('capa-ajustes', b);
  });
  alTocar('#btn-chat-nuevo', async () => {
    cerrarCapa();
    await chatNuevo();
  });
  alTocar('#btn-demo-clave', (b) => abrirClave(b));
  alTocar('#aj-clave-gasto', (b) => abrirClave(b));
  alTocar('#aj-instrucciones', async (b) => {
    await renderInstrucciones();
    abrirCapa('capa-instrucciones', b);
  });
  alTocar('#aj-modelo-inicial', (b) => abrirModelos('inicial', { disparador: b }));
  alTocar('#aj-datos', async (b) => {
    await renderDatos();
    abrirCapa('capa-datos', b);
  });

  alTocar('#btn-bienvenida-demo', () => cerrarCapa());
  alTocar('#btn-bienvenida-probar', async (b) => {
    b.disabled = true;
    const r = await probarClave($('#bienvenida-clave'), $('#bienvenida-estado'));
    b.disabled = false;
    if (!r) return;
    cerrarCapa('con-clave');
    await ofrecerBorrarDemo();
    await renderChat();
  });

  document.addEventListener('securitypolicyviolation', (e) => {
    if (
      String(e.effectiveDirective).startsWith('connect-src') &&
      String(e.blockedURI).startsWith('https://openrouter.ai')
    ) {
      estado.redBloqueada = true;
    }
  });
  window.addEventListener('online', estadoRed);
  window.addEventListener('offline', estadoRed);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    volcarBorrador();
    volcarPosicion();
  });
  window.addEventListener('pagehide', () => {
    volcarBorrador();
    volcarPosicion();
  });
  window.addEventListener('unhandledrejection', () =>
    mostrarAviso('Algo no salió bien. Si se repite, recargá la app.', { error: true })
  );
}

async function iniciar() {
  conectarModulos();

  if (VISTA_PREVIA) {
    $('#bienvenida-con-clave').classList.add('oculto');
    $('#bienvenida-sin-clave').classList.remove('oculto');
    $('#btn-bienvenida-demo').className = 'btn-primario';
    $('#btn-demo-clave').classList.add('oculto');
    $('#bloque-clave').classList.add('oculto');
  }

  await iniciarDB();
  await migrar();
  aplicarTema(await getAjuste('tema', 'sistema'));
  estado.clave = await getAjuste('clave', '');
  estado.favoritos = await getAjuste('favoritos', []);
  estado.modeloInicial = await getAjuste('modeloInicial', '');
  estado.vozAuto = await getAjuste('vozAuto', false);

  // Respuestas que quedaron a medias al cerrarse la app.
  for (const id of await getAjuste('enCurso', [])) {
    await dbActualizar('mensajes', id, (m) => {
      if (m.estado === 'escribiendo') m.estado = 'cortado';
    });
  }
  await setAjuste('enCurso', []);
  $('#franja-demo').classList.toggle('oculto', !esDemo());
  estadoRed();

  const convs = (await dbTodos('conversaciones')).sort((a, b) => b.actualizada - a.actualizada);
  const ultimo = await getAjuste('ultimoChatId', null);
  const id = convs.some((c) => c.id === ultimo) ? ultimo : convs[0]?.id || null;
  if (esDemo()) await cargarModelos();
  await activarChat(id);
  if (!id) {
    campo.value = await getAjuste('borradorSuelto', '');
    ajustarAltura();
    actualizarBotones();
  }

  if (esDemo() && !(await getAjuste('bienvenidaVista', false))) {
    abrirCapa('capa-bienvenida', null, (r) => {
      if (r !== 'con-clave') entrarEnDemo(activarChat);
    });
  }
  if (!esDemo()) {
    if (!(await cargarModelos())) {
      mostrarAviso('No se pudo cargar la lista de modelos.', {
        accion: 'Reintentar',
        alTocar: async () => {
          await cargarModelos(true);
          await renderChat();
        }
      });
    }
    await renderChat();
  }
  setTimeout(() => limpiarAdjuntos().catch(() => {}), 5000);
  if (!VISTA_PREVIA && 'serviceWorker' in navigator && isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

iniciar().catch(() => {
  zona.innerHTML = '<div class="estado-vacio"><h2>No se pudo abrir Rama</h2><p>Tus chats no se borraron. Cerrá la app y volvé a abrirla.</p></div>';
});
