import {
  API,
  PREFERIDOS,
  $,
  $$,
  esc,
  esDemo,
  estado,
  formatoContexto,
  formatoPrecio,
  ico,
  mostrarAviso,
  textoSinRed
} from './base.js';
import { dbActualizar, dbGet, getAjuste, setAjuste } from './db.js';
import { abrirCapa, cerrarCapa } from './navegacion.js';

// Nombres de la lista de muestra anterior, para los chats ya guardados.
const NOMBRES_PREVIOS = {
  'google/gemini-2.5-flash': 'Gemini 2.5 Flash',
  'anthropic/claude-sonnet-4': 'Claude Sonnet 4',
  'openai/gpt-4.1-mini': 'GPT-4.1 Mini',
  'deepseek/deepseek-r1:free': 'DeepSeek R1',
  'meta-llama/llama-4-maverick:free': 'Llama 4 Maverick',
  'qwen/qwen-2.5-72b-instruct:free': 'Qwen 2.5 72B',
  'mistralai/mistral-large': 'Mistral Large',
  'openai/o4-mini': 'o4-mini'
};

let deps = {
  modelosDemo: [],
  asegurarChat: async () => null,
  renderChat: async () => {},
  regenerar: async () => {},
  renderAjustes: async () => {}
};

export const buscarModelo = (id) => estado.modelos.find((m) => m.id === id);

// «NVIDIA: Nemotron 3 Ultra (free)» se muestra como «Nemotron 3 Ultra»; la lista usa el nombre completo.
const nombreCorto = (n) => n.replace(/^[^:]{1,30}:\s+/, '').replace(/\s*\(free\)$/i, '');

export const nombreModelo = (id) =>
  nombreCorto(buscarModelo(id)?.name || NOMBRES_PREVIOS[id] || id || 'Elegir modelo');

export const esGratis = (m) =>
  Number(m?.pricing?.prompt) === 0 && Number(m?.pricing?.completion) === 0;

export const aceptaImagenes = (id) =>
  Boolean(buscarModelo(id)?.architecture?.input_modalities?.includes('image'));

export function normalizarModelo(m) {
  if (!m || typeof m.id !== 'string' || !m.id) return null;
  const sale = m.architecture?.output_modalities;
  if (Array.isArray(sale) && !sale.includes('text')) return null; // imágenes, voz o embeddings
  return {
    id: m.id,
    name: typeof m.name === 'string' && m.name ? m.name : m.id,
    context_length: Number(m.context_length) || 0,
    pricing: {
      prompt: Number(m.pricing?.prompt ?? NaN),
      completion: Number(m.pricing?.completion ?? NaN)
    },
    architecture: {
      input_modalities: Array.isArray(m.architecture?.input_modalities)
        ? m.architecture.input_modalities.filter((x) => typeof x === 'string')
        : ['text']
    }
  };
}

export function modeloPredeterminado() {
  if (buscarModelo(estado.modeloInicial)) return estado.modeloInicial;
  const p = PREFERIDOS.find(buscarModelo);
  return p || estado.modelos.find(esGratis)?.id || estado.modelos[0]?.id || '';
}

// Si el modelo guardado ya no existe en OpenRouter, usa el inicial.
export const modeloUsable = (id) =>
  (!estado.modelosListos || buscarModelo(id) ? id : modeloPredeterminado()) || modeloPredeterminado();

export async function cargarModelos(forzar = false) {
  if (esDemo()) {
    estado.modelos = deps.modelosDemo;
    estado.modelosListos = true;
    return true;
  }
  const guardada = await getAjuste('modelosCache', null);
  const usar = (lista) => {
    const l = (Array.isArray(lista) ? lista : []).map(normalizarModelo).filter(Boolean);
    if (!l.length) return null;
    estado.modelos = l;
    estado.modelosListos = true;
    return l;
  };
  const fresca = Date.now() - (await getAjuste('modelosCacheTs', 0)) < 86400000;
  if (!forzar && fresca && usar(guardada)) return true;
  try {
    const res = await fetch(`${API}/models`, { signal: AbortSignal.timeout(20000) });
    if (res.ok) {
      const lista = usar((await res.json()).data);
      if (lista) {
        await setAjuste('modelosCache', lista);
        await setAjuste('modelosCacheTs', Date.now());
        return true;
      }
    }
  } catch { /* sigue con la última lista guardada */ }
  if (usar(guardada)) return true;
  estado.modelos = [];
  estado.modelosListos = false;
  return false;
}

function marcarFiltro() {
  $$('#filtros-modelos .filtro').forEach((b) => {
    const si = b.dataset.filtro === estado.modelosFiltro;
    b.classList.toggle('activo', si);
    b.setAttribute('aria-pressed', si);
  });
}

export async function renderModelos() {
  const q = $('#buscar-modelos').value.trim().toLowerCase();
  const cont = $('#lista-modelos');
  const { tipo, msgId } = estado.proposito;
  const actual = tipo === 'inicial'
    ? modeloPredeterminado()
    : tipo === 'regenerar'
      ? (await dbGet('mensajes', msgId))?.modeloId
      : modeloUsable((await dbGet('conversaciones', estado.chatId))?.modeloId);

  if (!estado.modelos.length) {
    cont.innerHTML = '<div class="estado-vacio"><p>No se pudo cargar la lista de modelos.</p><button class="btn-secundario" data-lista="reintentar">Reintentar</button></div>';
    return;
  }

  const f = estado.modelosFiltro;
  const lista = estado.modelos.filter((m) => {
    if (q && !m.name.toLowerCase().includes(q) && !m.id.toLowerCase().includes(q)) return false;
    if (f === 'gratis') return esGratis(m);
    if (f === 'favoritos') return estado.favoritos.includes(m.id);
    if (f === 'imagenes') return m.architecture.input_modalities.includes('image');
    return true;
  });

  if (!lista.length) {
    const texto = f === 'favoritos' && !q ? 'Todavía no marcaste favoritos' : 'No hay modelos con ese nombre';
    cont.innerHTML = `<div class="estado-vacio"><p>${texto}</p><button class="btn-secundario" data-lista="limpiar">Quitar filtros</button></div>`;
    return;
  }

  const TOPE = 120;
  cont.innerHTML = lista.slice(0, TOPE).map((m) => {
    const fav = estado.favoritos.includes(m.id);
    return `
      <div class="fila ${m.id === actual ? 'elegida' : ''}">
        <button class="fila-texto" data-elegir-modelo="${esc(m.id)}" ${m.id === actual ? 'aria-current="true"' : ''}>
          <span class="fila-titulo">${esc(m.name)}</span>
          <span class="fila-detalle num">${esc([formatoContexto(m.context_length), formatoPrecio(m)].filter(Boolean).join(' · '))}</span>
        </button>
        <button class="btn-icono ${fav ? 'favorito' : ''}" data-fav-modelo="${esc(m.id)}" aria-label="Favorito" aria-pressed="${fav}">
          ${ico('<path d="M12 3l2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.8 6.2 20.9l1.1-6.5L2.6 9.8l6.5-.9z"/>')}
        </button>
      </div>`;
  }).join('') + (lista.length > TOPE ? `<p class="ayuda">Se muestran ${TOPE} de ${lista.length}. Usá el buscador para encontrar otros.</p>` : '');
}

export async function abrirModelos(tipo, { disparador = null, msgId = null, filtro = 'todos' } = {}) {
  estado.proposito = { tipo, msgId };
  estado.modelosFiltro = filtro;
  $('#buscar-modelos').value = '';
  marcarFiltro();
  $('#modelos-titulo').textContent = {
    chat: 'Modelos',
    inicial: 'Modelo inicial',
    regenerar: 'Regenerar con otro modelo'
  }[tipo];
  await renderModelos();
  abrirCapa('capa-modelos', disparador);
}

export function iniciarModelos(nuevasDeps) {
  deps = { ...deps, ...nuevasDeps };

  $('#lista-modelos').addEventListener('click', async (e) => {
    const lista = e.target.closest('[data-lista]');
    if (lista?.dataset.lista === 'limpiar') {
      $('#buscar-modelos').value = '';
      estado.modelosFiltro = 'todos';
      marcarFiltro();
      return renderModelos();
    }
    if (lista) {
      if (!(await cargarModelos(true))) mostrarAviso(textoSinRed(), { error: true });
      return renderModelos();
    }

    const fav = e.target.closest('[data-fav-modelo]');
    if (fav) {
      const id = fav.dataset.favModelo;
      const estaba = estado.favoritos.includes(id);
      estado.favoritos = estaba ? estado.favoritos.filter((x) => x !== id) : [...estado.favoritos, id];
      await setAjuste('favoritos', estado.favoritos);
      if (estado.modelosFiltro === 'favoritos') return renderModelos();
      fav.classList.toggle('favorito', !estaba);
      fav.setAttribute('aria-pressed', !estaba);
      return;
    }

    const btn = e.target.closest('[data-elegir-modelo]');
    if (!btn) return;
    const id = btn.dataset.elegirModelo;
    const { tipo, msgId } = estado.proposito;
    cerrarCapa();
    if (tipo === 'inicial') {
      estado.modeloInicial = id;
      await setAjuste('modeloInicial', id);
      await deps.renderAjustes();
    } else if (tipo === 'regenerar') {
      await deps.regenerar(msgId, id);
    } else {
      const conv = await deps.asegurarChat();
      await dbActualizar('conversaciones', conv.id, (c) => { c.modeloId = id; });
      await deps.renderChat();
    }
  });

  $('#buscar-modelos').addEventListener('input', renderModelos);
  $('#filtros-modelos').addEventListener('click', (e) => {
    const f = e.target.closest('.filtro');
    if (!f) return;
    estado.modelosFiltro = f.dataset.filtro;
    marcarFiltro();
    renderModelos();
  });
}
