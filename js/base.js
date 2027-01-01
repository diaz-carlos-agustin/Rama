export const API = 'https://openrouter.ai/api/v1';
export const DB_NOMBRE = 'rama_db';
export const DB_VERSION = 1;
export const ESQUEMA = 2; // versión del contenido guardado; ver migrar()
export const VISTA_PREVIA = document.documentElement.hasAttribute('data-vista-previa');
export const ALMACENES = ['conversaciones', 'mensajes', 'adjuntos', 'instrucciones', 'gastos'];
export const TITULO_NUEVO = 'Chat nuevo';
export const MAX_PDF = 15 * 1024 * 1024;
export const MAX_TEXTO = 1024 * 1024;
export const MAX_COPIA = 200 * 1024 * 1024;
export const SIN_DATOS_MS = 90000;
export const PREFERIDOS = ['nvidia/nemotron-3.5-super-vl:free', 'openrouter/free'];
export const BOTON_ERROR = {
  clave: 'Cambiar clave',
  gratis: 'Elegir un modelo gratis',
  modelo: 'Elegir otro modelo'
};

export const estado = {
  db: null,
  usandoMemoria: false,
  mem: {},
  clave: '',
  tema: 'sistema',
  vozAuto: false,
  favoritos: [],
  modeloInicial: '',
  modelos: [],
  modelosListos: false,
  modelosFiltro: 'todos',
  proposito: { tipo: 'chat', msgId: null }, // 'chat' | 'inicial' | 'regenerar'
  chatId: null,
  ramaDesde: null,
  editando: null,
  enviando: false,
  adjuntos: [],
  adjuntosPorChat: new Map(),
  streams: new Map(), // convId -> { ctrl, msgId, motivo }
  pila: [], // capas abiertas: { id, disparador, alCerrar }
  chatMenuId: null,
  msgMenuId: null,
  seguirAlFinal: true,
  posicionInicial: null,
  turnoRender: 0,
  razAbiertos: new Set(),
  avisoTimer: null,
  redBloqueada: false,
  dictando: false,
  reconocimiento: null
};

export const esDemo = () => !estado.clave;

export const $ = (sel) => document.querySelector(sel);
export const $$ = (sel) => Array.from(document.querySelectorAll(sel));
export const alTocar = (id, fn) => $(id).addEventListener('click', (e) => fn(e.currentTarget));
export const uid = () => (
  crypto.randomUUID
    ? crypto.randomUUID()
    : 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2, 11)
);
export const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

const MAPA_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => MAPA_ESC[c]);
export const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

export const ico = (d, px = 24) => `<svg class="ico" width="${px}" height="${px}" style="width:${px}px;height:${px}px" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICO_RAMA = '<path d="M7 20V4M7 13c0-4 9-2 9-9"/>';
export const ICO_MAS = '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>';
export const ICO_MAS_V = '<circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/>';

export const decimal = (n, d) => Number(n).toFixed(d).replace('.', ',');

export function formatoCosto(n) {
  if (!(n > 0)) return 'US$\u00a00';
  return n < 0.0001 ? 'menos de US$\u00a00,0001' : 'US$\u00a0' + decimal(n, n >= 1 ? 2 : 4);
}

export function formatoPrecio(m) {
  const p = Number(m.pricing?.prompt);
  const c = Number(m.pricing?.completion);
  if (!Number.isFinite(p) || !Number.isFinite(c) || p < 0 || c < 0) return 'precio variable';
  if (p === 0 && c === 0) return 'Gratis';
  const f = (v) => {
    const x = v * 1e6;
    return decimal(x, x > 0 && x < 0.1 ? 3 : 2);
  };
  return `US$ ${f(p)} / ${f(c)}`;
}

export function formatoContexto(ctx) {
  const n = Number(ctx);
  if (!(n > 0)) return '';
  return n >= 1e6 ? decimal(n / 1e6, 1).replace(',0', '') + 'M ctx' : Math.round(n / 1000) + 'k ctx';
}

export function formatoFecha(ts) {
  const f = new Date(Number(ts));
  if (!ts || Number.isNaN(f.getTime())) return '';
  const op = { day: 'numeric', month: 'short' };
  if (f.getFullYear() !== new Date().getFullYear()) op.year = 'numeric';
  return f.toLocaleDateString('es-AR', op);
}

export function grupoFecha(ts) {
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  const dias = Math.ceil((hoy.getTime() - ts) / 86400000);
  if (dias <= 0) return 'Hoy';
  if (dias === 1) return 'Ayer';
  return dias <= 7 ? 'Últimos 7 días' : 'Anteriores';
}

export function mostrarAviso(texto, { error = false, accion = '', alTocar: onAccion = null } = {}) {
  const el = $('#aviso-breve');
  const btn = $('#aviso-accion');
  clearTimeout(estado.avisoTimer);
  $('#aviso-texto').textContent = texto;
  el.classList.toggle('error', error);
  btn.classList.toggle('oculto', !accion);
  btn.textContent = accion;
  btn.onclick = accion
    ? () => {
        el.classList.remove('visible');
        el.inert = true;
        onAccion();
      }
    : null;
  el.inert = false;
  el.classList.add('visible');
  estado.avisoTimer = setTimeout(() => {
    el.classList.remove('visible');
    el.inert = true;
  }, 6000);
}

export async function copiar(texto, listo) {
  try {
    await navigator.clipboard.writeText(texto);
    mostrarAviso(listo);
  } catch {
    mostrarAviso('El navegador no permitió copiar.', { error: true });
  }
}

export const textoSinRed = () => {
  if (VISTA_PREVIA || estado.redBloqueada) {
    return 'Esta vista previa bloquea la conexión con OpenRouter. Publicá la app para usar tu clave.';
  }
  return navigator.onLine
    ? 'No se pudo conectar con OpenRouter. Reintentá en un momento.'
    : 'Estás sin conexión. Tus chats siguen acá.';
};

export function detenerChat(convId) {
  estado.streams.get(convId)?.ctrl.abort();
}

export function mensajeNuevo(convId, padreId, rol, datos = {}) {
  return {
    id: uid(),
    conversacionId: convId,
    padreId: padreId ?? null,
    rol,
    contenido: '',
    razonamiento: '',
    modeloId: '',
    estado: 'completo',
    error: null,
    nota: '',
    adjuntoIds: [],
    citas: [],
    tokensEntrada: 0,
    tokensSalida: 0,
    costo: 0,
    creado: Date.now(),
    ultimaHojaId: null,
    nombreRama: '',
    ...datos
  };
}
