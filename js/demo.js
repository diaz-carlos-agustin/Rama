import { $, esperar, mensajeNuevo, uid } from './base.js';
import { caminoHasta, hojasDe, indexar } from './arbol.js';
import { dbLote, getAjuste, setAjuste } from './db.js';
import { buscarModelo } from './modelos.js';

const modeloDemo = (id, name, ctx, prompt, completion, imagen) => ({
  id,
  name,
  context_length: ctx,
  pricing: { prompt, completion },
  architecture: { input_modalities: imagen ? ['text', 'image'] : ['text'] }
});

// Lista de muestra para la demo. Con una clave se usa la lista real de OpenRouter.
export const MODELOS_DEMO = [
  modeloDemo('nvidia/nemotron-3.5-super-vl:free', 'Nemotron 3.5 Super VL', 1000000, 0, 0, true),
  modeloDemo('nvidia/nemotron-3-ultra-550b-a55b:free', 'Nemotron 3 Ultra', 1000000, 0, 0, false),
  modeloDemo('nvidia/nemotron-3.5-lightning:free', 'Nemotron 3.5 Lightning', 1000000, 0, 0, false),
  modeloDemo('google/gemma-4-31b-it:free', 'Gemma 4 31B', 262144, 0, 0, true),
  modeloDemo('openrouter/free', 'Selector de modelos gratis', 200000, 0, 0, false),
  modeloDemo('minimax/minimax-m4', 'MiniMax M4', 1000000, 0.0000008, 0.0000031, true),
  modeloDemo('inclusionai/ling-3.2-flash', 'Ling 3.2 Flash', 262144, 0.0000003, 0.0000009, false),
  modeloDemo('nvidia/nemotron-3.5-super-vl', 'Nemotron 3.5 Super VL (pago)', 1050000, 0.00000006, 0.00000035, true)
];

export async function responderDemo({ camino, resp, seguir, flujo, pedido, avance }) {
  const pregunta = (camino.at(-1)?.contenido || 'tu consulta').replace(/\s+/g, ' ').slice(0, 60);
  const texto = `Respuesta en **modo demo** para «${pregunta}».\n\nPodés abrir una rama desde cualquier mensaje, editar tu pregunta o regenerar con otro modelo para comparar.`;
  const paso = async (ms) => {
    await avance();
    await esperar(ms);
    if (flujo.ctrl.signal.aborted) throw new DOMException('Detenido', 'AbortError');
  };
  if (!seguir) {
    for (const p of 'Analizando el contexto de la rama activa en modo demo.'.split(' ')) {
      resp.razonamiento += (resp.razonamiento ? ' ' : '') + p;
      await paso(35);
    }
  }
  const desde = seguir && texto.startsWith(resp.contenido) ? resp.contenido.length : 0;
  for (const p of texto.slice(desde).match(/\S+\s*/g) || []) {
    resp.contenido += p;
    await paso(45);
  }
  Object.assign(pedido, {
    entrada: 80,
    salida: 42,
    costo: Math.max(0, Number(buscarModelo(resp.modeloId)?.pricing.completion) || 0) * 42
  });
}

export async function sembrarDemo(activarChat) {
  if (await getAjuste('demoSembrada', false)) return null;
  const ahora = Date.now();
  const HORA = 3600000;
  const DIA = 24 * HORA;
  const [g, p] = ['nvidia/nemotron-3.5-super-vl:free', 'minimax/minimax-m4'];
  const inst = {
    id: uid(),
    nombre: 'Directo y claro',
    texto: 'Respondé en español rioplatense, de forma clara y concisa.',
    inicial: true
  };
  const ops = [{ store: 'instrucciones', poner: inst }];

  const chat = (titulo, hace, modeloId, extra, mensajes) => {
    const convId = uid();
    const ids = {};
    let hoja = null;
    const lista = mensajes.map(([clave, padre, rol, contenido, datos = {}], i) => {
      ids[clave] = uid();
      const m = mensajeNuevo(convId, ids[padre] ?? null, rol, {
        contenido,
        creado: ahora - hace + i * 60000,
        demo: rol === 'assistant',
        ...datos
      });
      m.id = ids[clave];
      hoja = m.id;
      return m;
    });
    const idx = indexar(lista);
    for (const m of caminoHasta(idx, hoja)) m.ultimaHojaId = hoja;
    ops.push(...lista.map((m) => ({ store: 'mensajes', poner: m })));
    ops.push({
      store: 'conversaciones',
      poner: {
        id: convId,
        titulo,
        creada: ahora - hace,
        actualizada: ahora - hace,
        fijada: false,
        hojaActivaId: hoja,
        modeloId,
        instruccionId: null,
        buscarWeb: false,
        borrador: '',
        posicion: null,
        ramas: hojasDe(idx).length,
        demo: true,
        ...extra
      }
    });
    return convId;
  };

  const c1 = chat('Escapada a Tandil en auto', HORA, g, { fijada: true, instruccionId: inst.id }, [
    ['a', null, 'user', 'Armame un plan de fin de semana en Tandil saliendo desde Buenos Aires.'],
    ['b', 'a', 'assistant', 'Salí el sábado temprano: son unas 4 horas de viaje.\n\n- **Sábado:** Parque Independencia, Lago del Fuerte y picada de salamines.\n- **Domingo:** Piedra Movediza, Monte Calvario y vuelta por la tarde.', { modeloId: g, razonamiento: 'Priorizo distancias cortas y los clásicos de Tandil para dos días.' }],
    ['c', 'b', 'user', '¿Conviene reservar para comer el sábado al mediodía?', { nombreRama: 'Comida del sábado' }],
    ['d', 'c', 'assistant', 'Sí, sobre todo en fines de semana largos. Reservá antes del viernes y dejá la picada para la tarde.', { modeloId: g }],
    ['e', 'b', 'user', 'Prefiero algo tranquilo, con caminata por las sierras y poco auto.', { nombreRama: 'Caminata por sierras' }],
    ['f', 'e', 'assistant', 'Subí a pie al **Cerro El Centinela** y después recorré la **Reserva Natural Sierra del Tigre**. Dejás el auto en la entrada y caminás sin apuro.', { modeloId: g }],
    ['h', 'e', 'assistant', 'Para no mover el auto, alojate cerca del **Lago del Fuerte**. Desde ahí llegás caminando a varios senderos.', { modeloId: p, razonamiento: 'Sugiero una base cerca del lago para evitar traslados.', costo: 0.00015 }]
  ]);

  chat('Receta rápida de fainá', DIA, g, {}, [
    ['a', null, 'user', 'Pasame las proporciones para una fainá crocante.'],
    ['b', 'a', 'assistant', '## Ingredientes\n\n- 250 g de harina de garbanzos\n- 750 ml de agua tibia\n- 4 cucharadas de aceite de oliva\n- Sal y pimienta a gusto\n\n## Pasos\n\n1. Mezclá todo y dejá reposar 1 hora.\n2. Calentá la pizzera con aceite.\n3. Horneá a 220 °C durante 25 minutos.', { modeloId: g }]
  ]);

  chat('Cancelar un pedido en JavaScript', 2 * DIA, p, {}, [
    ['a', null, 'user', 'Mostrame un ejemplo de fetch con AbortController.'],
    ['b', 'a', 'assistant', 'Acá tenés un ejemplo:\n\n```js\nconst ctrl = new AbortController();\nfetch("/api", { signal: ctrl.signal });\nctrl.abort();\n```\n\nEl HTML que venga en un mensaje, como `<img src=x onerror=alert(1)>`, se muestra como texto.', { modeloId: p, costo: 0.0002 }]
  ]);

  ops.push({
    store: 'gastos',
    poner: { id: uid(), fecha: ahora, modeloId: p, conversacionId: c1, costo: 0.00015, demo: true }
  });
  ops.push({ store: 'ajustes', poner: { clave: 'demoSembrada', valor: true } });
  await dbLote(ops);
  if (activarChat) await activarChat(c1);
  return c1;
}

export async function entrarEnDemo(activarChat) {
  await setAjuste('bienvenidaVista', true);
  $('#franja-demo').classList.remove('oculto');
  await sembrarDemo(activarChat);
}
