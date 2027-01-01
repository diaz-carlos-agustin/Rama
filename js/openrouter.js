import { API, SIN_DATOS_MS, estado, textoSinRed } from './base.js';
import { dbGet } from './db.js';
import { aceptaImagenes, buscarModelo } from './modelos.js';

export const RE_CLAVE = /^sk-or-[\w-]{10,300}$/;

export class ErrorChat extends Error {
  constructor(texto, accion = '') {
    super(texto);
    this.accion = accion;
  }
}

export function errorDeApi(codigo, detalle = '', espera = 0) {
  const d = String(detalle || '').replace(/\s+/g, ' ').slice(0, 200);
  const cola = d ? ` Detalle: ${d}` : '';
  switch (Number(codigo)) {
    case 401:
      return new ErrorChat('La clave no es válida o fue eliminada.', 'clave');
    case 402:
      return new ErrorChat('No alcanza el crédito de OpenRouter o el límite de la clave.', 'gratis');
    case 403:
      return new ErrorChat('OpenRouter rechazó el pedido.' + cola, 'modelo');
    case 404:
      return new ErrorChat('El modelo no está disponible para tu cuenta o tu configuración de privacidad.', 'modelo');
    case 413:
      return new ErrorChat('El mensaje o sus adjuntos son demasiado grandes.');
    case 429:
      return new ErrorChat(
        `Llegaste al límite de consultas.${espera > 0 ? ` Probá de nuevo en ${espera} segundos.` : ' Esperá un momento o elegí otro modelo.'}`,
        'modelo'
      );
    default:
      return new ErrorChat(
        (codigo >= 500 || !codigo ? 'El proveedor del modelo no respondió.' : 'OpenRouter no pudo procesar el pedido.') + cola
      );
  }
}

export async function consultarClave(clave) {
  if (!RE_CLAVE.test(clave)) {
    throw new ErrorChat('Esa clave no parece de OpenRouter: empiezan con sk-or-. No se envió.');
  }
  try {
    const res = await fetch(`${API}/key`, {
      headers: { Authorization: 'Bearer ' + clave },
      signal: AbortSignal.timeout(20000)
    });
    if (res.status === 401 || res.status === 403) {
      throw new ErrorChat('La clave no es válida o fue eliminada.', 'clave');
    }
    if (!res.ok) {
      throw new ErrorChat('OpenRouter no pudo comprobar la clave. Probá en unos minutos.');
    }
    return (await res.json()).data || {};
  } catch (err) {
    if (err instanceof ErrorChat) throw err;
    throw new ErrorChat(textoSinRed());
  }
}

export async function armarMensajes(conv, camino, modeloId) {
  const mensajes = [];
  const inst = await dbGet('instrucciones', conv.instruccionId);
  if (inst?.texto) mensajes.push({ role: 'system', content: inst.texto });
  const conImagenes = aceptaImagenes(modeloId) || !estado.modelosListos;
  let hayPdf = false;

  for (const m of camino) {
    if (m.rol !== 'user') {
      if (m.contenido.trim()) mensajes.push({ role: 'assistant', content: m.contenido });
      continue;
    }
    if (!m.adjuntoIds?.length) {
      mensajes.push({ role: 'user', content: m.contenido });
      continue;
    }
    const partes = m.contenido ? [{ type: 'text', text: m.contenido }] : [];
    for (const id of m.adjuntoIds) {
      const a = await dbGet('adjuntos', id);
      if (!a) continue;
      if (a.tipo.startsWith('image/')) {
        partes.push(
          conImagenes
            ? { type: 'image_url', image_url: { url: a.dataUrl } }
            : { type: 'text', text: `[Imagen omitida: ${a.nombre}]` }
        );
      } else if (a.tipo === 'application/pdf') {
        hayPdf = true;
        partes.push({ type: 'file', file: { filename: a.nombre, file_data: a.dataUrl } });
      } else {
        partes.push({ type: 'text', text: `Archivo ${a.nombre}:\n${a.textoPlano || ''}` });
      }
    }
    mensajes.push({ role: 'user', content: partes.length ? partes : '[Adjunto no disponible]' });
  }
  return { mensajes, hayPdf };
}

export function leerFragmento(json, resp, pedido) {
  if (json.usage) {
    const u = json.usage;
    const p = buscarModelo(resp.modeloId)?.pricing;
    pedido.entrada = Number(u.prompt_tokens) || 0;
    pedido.salida = Number(u.completion_tokens) || 0;
    const estimado = pedido.entrada * (p?.prompt || 0) + pedido.salida * (p?.completion || 0);
    pedido.costo = Math.max(0, Number.isFinite(u.cost) ? u.cost : estimado || 0);
  }
  if (json.error) throw errorDeApi(json.error.code, json.error.message);
  const op = json.choices?.[0];
  if (!op) return;
  const d = op.delta || op.message || {};
  if (typeof d.reasoning === 'string') resp.razonamiento += d.reasoning;
  if (typeof d.content === 'string') resp.contenido += d.content;
  for (const a of Array.isArray(d.annotations) ? d.annotations : []) {
    const c = a?.url_citation || a;
    if (typeof c?.url === 'string' && /^https?:\/\//.test(c.url) && !resp.citas.some((x) => x.url === c.url)) {
      resp.citas = [...resp.citas, { url: c.url, titulo: String(c.title || c.url).slice(0, 200) }];
    }
  }
  if (op.finish_reason === 'length') resp.nota = 'Llegó al límite de longitud';
  if (op.finish_reason === 'content_filter') resp.nota = 'Cortado por el filtro del proveedor';
}

export async function pedirAOpenRouter({ conv, camino, resp, seguir, flujo, pedido, avance }) {
  const { mensajes, hayPdf } = await armarMensajes(conv, camino, resp.modeloId);
  if (seguir && resp.contenido.trim()) {
    mensajes.push({ role: 'assistant', content: resp.contenido.trimEnd() });
    mensajes.push({
      role: 'user',
      content: 'Tu respuesta se cortó. Continuala exactamente desde donde quedó, sin repetir nada ni agregar introducción.'
    });
  }
  const cuerpo = { model: resp.modeloId, stream: true, messages: mensajes };
  if (conv.buscarWeb) {
    cuerpo.tools = [{ type: 'openrouter:web_search', parameters: { engine: 'exa', max_results: 5, max_total_results: 10 } }];
  }
  if (hayPdf) {
    cuerpo.plugins = [{ id: 'file-parser', pdf: { engine: 'cloudflare-ai' } }];
  }

  let vigia = null;
  const vigilar = () => {
    clearTimeout(vigia);
    vigia = setTimeout(() => {
      flujo.motivo = 'Dejaron de llegar datos del modelo.';
      flujo.ctrl.abort();
    }, SIN_DATOS_MS);
  };
  vigilar();
  try {
    const res = await fetch(`${API}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + estado.clave,
        'Content-Type': 'application/json',
        'X-Title': 'Rama'
      },
      body: JSON.stringify(cuerpo),
      signal: flujo.ctrl.signal
    });
    if (!res.ok) {
      let detalle = '';
      try {
        detalle = (await res.json()).error?.message;
      } catch { /* sin detalle */ }
      throw errorDeApi(res.status, detalle, Number(res.headers.get('Retry-After')) || 0);
    }
    const lector = res.body.getReader();
    const deco = new TextDecoder();
    let resto = '';
    for (;;) {
      const { value, done } = await lector.read();
      vigilar();
      resto += done ? deco.decode() + '\n' : deco.decode(value, { stream: true });
      const lineas = resto.split('\n');
      resto = lineas.pop();
      for (const linea of lineas) {
        const l = linea.trim();
        if (!l.startsWith('data:')) continue; // comentarios ": OPENROUTER PROCESSING" y vacías
        const dato = l.slice(5).trim();
        if (dato === '[DONE]') {
          lector.cancel().catch(() => {});
          return;
        }
        let json;
        try {
          json = JSON.parse(dato);
        } catch {
          continue;
        }
        leerFragmento(json, resp, pedido);
      }
      await avance();
      if (done) return;
    }
  } finally {
    clearTimeout(vigia);
  }
}
