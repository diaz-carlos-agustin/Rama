(() => {
  'use strict';

  /* ==================== CONSTANTES ==================== */
  const API = 'https://openrouter.ai/api/v1';
  const DB_NOMBRE = 'rama_db';
  const DB_VERSION = 1;
  const ESQUEMA = 2; // versión del contenido guardado; ver migrar()
  const VISTA_PREVIA = document.documentElement.hasAttribute('data-vista-previa');
  const ALMACENES = ['conversaciones', 'mensajes', 'adjuntos', 'instrucciones', 'gastos'];
  const TITULO_NUEVO = 'Chat nuevo';
  const MAX_PDF = 15 * 1024 * 1024;
  const MAX_TEXTO = 1024 * 1024;
  const MAX_COPIA = 200 * 1024 * 1024;
  const SIN_DATOS_MS = 90000;
  const PREFERIDOS = ['nvidia/nemotron-3.5-super-vl:free', 'openrouter/free'];

  const modeloDemo = (id, name, ctx, prompt, completion, imagen) => ({
    id, name, context_length: ctx, pricing: { prompt, completion },
    architecture: { input_modalities: imagen ? ['text', 'image'] : ['text'] }
  });
  // Lista de muestra para la demo. Con una clave se usa la lista real de OpenRouter.
  const MODELOS_DEMO = [
    modeloDemo('nvidia/nemotron-3.5-super-vl:free', 'Nemotron 3.5 Super VL', 1000000, 0, 0, true),
    modeloDemo('nvidia/nemotron-3-ultra-550b-a55b:free', 'Nemotron 3 Ultra', 1000000, 0, 0, false),
    modeloDemo('nvidia/nemotron-3.5-lightning:free', 'Nemotron 3.5 Lightning', 1000000, 0, 0, false),
    modeloDemo('google/gemma-4-31b-it:free', 'Gemma 4 31B', 262144, 0, 0, true),
    modeloDemo('openrouter/free', 'Selector de modelos gratis', 200000, 0, 0, false),
    modeloDemo('minimax/minimax-m4', 'MiniMax M4', 1000000, 0.0000008, 0.0000031, true),
    modeloDemo('inclusionai/ling-3.2-flash', 'Ling 3.2 Flash', 262144, 0.0000003, 0.0000009, false),
    modeloDemo('nvidia/nemotron-3.5-super-vl', 'Nemotron 3.5 Super VL (pago)', 1050000, 0.00000006, 0.00000035, true)
  ];
  // Nombres de la lista de muestra anterior, para los chats ya guardados.
  const NOMBRES_PREVIOS = {
    'google/gemini-2.5-flash': 'Gemini 2.5 Flash', 'anthropic/claude-sonnet-4': 'Claude Sonnet 4',
    'openai/gpt-4.1-mini': 'GPT-4.1 Mini', 'deepseek/deepseek-r1:free': 'DeepSeek R1',
    'meta-llama/llama-4-maverick:free': 'Llama 4 Maverick', 'qwen/qwen-2.5-72b-instruct:free': 'Qwen 2.5 72B',
    'mistralai/mistral-large': 'Mistral Large', 'openai/o4-mini': 'o4-mini'
  };

  /* ==================== ESTADO ==================== */
  const estado = {
    db: null, usandoMemoria: false, mem: {},
    clave: '', tema: 'sistema', vozAuto: false, favoritos: [],
    modeloInicial: '', modelos: [], modelosListos: false, modelosFiltro: 'todos',
    proposito: { tipo: 'chat', msgId: null }, // 'chat' | 'inicial' | 'regenerar'
    chatId: null, ramaDesde: null, editando: null, enviando: false,
    adjuntos: [], adjuntosPorChat: new Map(),
    streams: new Map(), // convId -> { ctrl, msgId, motivo }
    pila: [], // capas abiertas: { id, disparador, alCerrar }
    chatMenuId: null, msgMenuId: null,
    seguirAlFinal: true, posicionInicial: null, turnoRender: 0,
    razAbiertos: new Set(), avisoTimer: null, redBloqueada: false,
    dictando: false, reconocimiento: null
  };
  const esDemo = () => !estado.clave;

  /* ==================== UTILIDADES ==================== */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'id-' + Date.now() + '-' + Math.random().toString(36).slice(2, 11));
  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const MAPA_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => MAPA_ESC[c]);
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
  const ico = (d, px = 24) => `<svg class="ico" width="${px}" height="${px}" style="width:${px}px;height:${px}px" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICO_RAMA = '<path d="M7 20V4M7 13c0-4 9-2 9-9"/>';
  const ICO_MAS = '<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>';
  const ICO_MAS_V = '<circle cx="12" cy="5" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="19" r="1.5"/>';

  const decimal = (n, d) => Number(n).toFixed(d).replace('.', ',');
  function formatoCosto(n) {
    if (!(n > 0)) return 'US$\u00a00';
    return n < 0.0001 ? 'menos de US$\u00a00,0001' : 'US$\u00a0' + decimal(n, n >= 1 ? 2 : 4);
  }
  function formatoPrecio(m) {
    const p = Number(m.pricing?.prompt), c = Number(m.pricing?.completion);
    if (!Number.isFinite(p) || !Number.isFinite(c) || p < 0 || c < 0) return 'precio variable';
    if (p === 0 && c === 0) return 'Gratis';
    const f = (v) => { const x = v * 1e6; return decimal(x, x > 0 && x < 0.1 ? 3 : 2); };
    return `US$ ${f(p)} / ${f(c)}`;
  }
  function formatoContexto(ctx) {
    const n = Number(ctx);
    if (!(n > 0)) return '';
    return n >= 1e6 ? decimal(n / 1e6, 1).replace(',0', '') + 'M ctx' : Math.round(n / 1000) + 'k ctx';
  }
  function formatoFecha(ts) {
    const f = new Date(Number(ts));
    if (!ts || Number.isNaN(f.getTime())) return '';
    const op = { day: 'numeric', month: 'short' };
    if (f.getFullYear() !== new Date().getFullYear()) op.year = 'numeric';
    return f.toLocaleDateString('es-AR', op);
  }
  function grupoFecha(ts) {
    const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    const dias = Math.ceil((hoy.getTime() - ts) / 86400000);
    if (dias <= 0) return 'Hoy';
    if (dias === 1) return 'Ayer';
    return dias <= 7 ? 'Últimos 7 días' : 'Anteriores';
  }

  function mostrarAviso(texto, { error = false, accion = '', alTocar = null } = {}) {
    const el = $('#aviso-breve'), btn = $('#aviso-accion');
    clearTimeout(estado.avisoTimer);
    $('#aviso-texto').textContent = texto;
    el.classList.toggle('error', error);
    btn.classList.toggle('oculto', !accion);
    btn.textContent = accion;
    btn.onclick = accion ? () => { el.classList.remove('visible'); el.inert = true; alTocar(); } : null;
    el.inert = false;
    el.classList.add('visible');
    estado.avisoTimer = setTimeout(() => { el.classList.remove('visible'); el.inert = true; }, 6000);
  }

  async function copiar(texto, listo) {
    try {
      await navigator.clipboard.writeText(texto);
      mostrarAviso(listo);
    } catch {
      mostrarAviso('El navegador no permitió copiar.', { error: true });
    }
  }

  /* ==================== MARKDOWN SEGURO ====================
     Todo el texto se escapa. Solo se generan las etiquetas de esta función
     y los enlaces aceptan únicamente http y https. Las imágenes remotas no se cargan. */
  const enlace = (url, texto) => `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(texto)}</a>`;

  function enLinea(crudo) {
    const guardado = [];
    const poner = (h) => `\uE000${guardado.push(h) - 1}\uE001`;
    let t = crudo.replace(/[\uE000\uE001]/g, '');
    t = t.replace(/`([^`\n]+)`/g, (_, c) => poner(`<code>${esc(c)}</code>`));
    t = t.replace(/!?\[([^\]\n]{1,300})\]\((https?:\/\/[^\s)]{1,2000})\)/g, (_, x, u) => poner(enlace(u, x)));
    t = t.replace(/https?:\/\/[^\s<>"'`\uE000\uE001]{1,2000}/g, (u) => {
      let fin = u.length;
      while (fin > 0 && '.,;:!?)]*_'.includes(u[fin - 1])) fin--;
      return poner(enlace(u.slice(0, fin), u.slice(0, fin))) + u.slice(fin);
    });
    t = esc(t)
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w*])\*([^*\s][^*\n]*)\*(?!\w)/g, '$1<em>$2</em>')
      .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
    for (let i = 0; i < 3 && t.includes('\uE000'); i++) t = t.replace(/\uE000(\d+)\uE001/g, (_, n) => guardado[Number(n)] ?? '');
    return t;
  }

  const RE_CERCA = /^\s*(```+|~~~+)\s*([\w+#.-]*)/;
  const RE_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
  const RE_LINEA = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
  const esSeparadorTabla = (l) => l !== undefined && l.length < 2000 && l.includes('-') && l.includes('|') && /^[\s|:-]+$/.test(l);
  const celdas = (l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  const sangria = (l) => l.length - l.trimStart().length;

  function bloques(lineas, nivel = 0) {
    let out = '', i = 0;
    const iniciaBloque = (l, sig) => RE_CERCA.test(l) || RE_ITEM.test(l) || RE_LINEA.test(l) || /^#{1,6}\s/.test(l) || /^\s*>/.test(l) || (l.includes('|') && esSeparadorTabla(sig));
    while (i < lineas.length) {
      const l = lineas[i];
      if (!l.trim()) { i++; continue; }

      const cerca = l.match(RE_CERCA);
      if (cerca) {
        const cuerpo = [];
        i++;
        while (i < lineas.length && !lineas[i].trim().startsWith(cerca[1])) cuerpo.push(lineas[i++]);
        i++;
        out += `<div class="codigo"><div class="codigo-barra"><span>${esc(cerca[2] || 'texto')}</span><button data-accion="copiar-codigo">Copiar</button></div><pre tabindex="0"><code>${esc(cuerpo.join('\n'))}</code></pre></div>`;
        continue;
      }
      const titulo = l.match(/^(#{1,6})\s+(.*)$/);
      if (titulo) {
        const h = Math.min(5, titulo[1].length + 2);
        out += `<h${h}>${enLinea(titulo[2])}</h${h}>`;
        i++; continue;
      }
      if (RE_LINEA.test(l)) { out += '<hr>'; i++; continue; }
      if (l.includes('|') && esSeparadorTabla(lineas[i + 1])) {
        const cab = celdas(l);
        i += 2;
        let filas = '';
        while (i < lineas.length && lineas[i].includes('|') && lineas[i].trim()) {
          const f = celdas(lineas[i++]);
          filas += `<tr>${cab.map((_, k) => `<td>${enLinea(f[k] ?? '')}</td>`).join('')}</tr>`;
        }
        out += `<div class="tabla-wrap" tabindex="0"><table><thead><tr>${cab.map((c) => `<th>${enLinea(c)}</th>`).join('')}</tr></thead><tbody>${filas}</tbody></table></div>`;
        continue;
      }
      if (/^\s*>/.test(l)) {
        const cita = [];
        while (i < lineas.length && /^\s*>/.test(lineas[i])) cita.push(lineas[i++].replace(/^\s*>\s?/, ''));
        out += `<blockquote>${nivel < 6 ? bloques(cita, nivel + 1) : enLinea(cita.join(' '))}</blockquote>`;
        continue;
      }
      const item = l.match(RE_ITEM);
      if (item && nivel < 8) {
        const base = item[1].length, ordenada = /\d/.test(item[2]);
        out += ordenada ? `<ol start="${parseInt(item[2], 10)}">` : '<ul>';
        while (i < lineas.length) {
          const m = lineas[i].match(RE_ITEM);
          if (!m || m[1].length > base + 1 || m[1].length < base || /\d/.test(m[2]) !== ordenada) break;
          const dentro = [];
          i++;
          while (i < lineas.length) {
            const s = lineas[i];
            if (!s.trim()) {
              const prox = lineas.slice(i + 1).find((x) => x.trim());
              if (prox === undefined || sangria(prox) <= base) {
                const otro = prox?.match(RE_ITEM);
                if (otro && otro[1].length >= base) { i++; continue; }
                break;
              }
              dentro.push(''); i++; continue;
            }
            if (sangria(s) <= base) break;
            dentro.push(s); i++;
          }
          const llenas = dentro.filter((x) => x.trim());
          const min = llenas.length ? Math.min(...llenas.map(sangria)) : 0;
          const html = bloques([m[3], ...dentro.map((x) => x.slice(min))], nivel + 1);
          out += `<li>${html.replace(/^<p>([\s\S]*?)<\/p>/, '$1')}</li>`;
        }
        out += ordenada ? '</ol>' : '</ul>';
        continue;
      }
      const parrafo = [l];
      i++;
      while (i < lineas.length && lineas[i].trim() && !iniciaBloque(lineas[i], lineas[i + 1])) parrafo.push(lineas[i++]);
      out += `<p>${parrafo.map((x) => enLinea(x.trim())).join('<br>')}</p>`;
    }
    return out;
  }
  const markdown = (texto) => bloques(String(texto ?? '').replace(/\r\n?/g, '\n').split('\n'));
  const textoParaVoz = (t) => String(t ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' Bloque de código. ')
    .replace(/!?\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'enlace').replace(/[*_`#>|~]/g, ' ').replace(/[ \t]+/g, ' ').trim();

  /* ==================== PERSISTENCIA ==================== */
  function activarMemoria() {
    estado.usandoMemoria = true;
    estado.db = null;
    for (const s of [...ALMACENES, 'ajustes']) estado.mem[s] = estado.mem[s] || new Map();
    $('#franja-memoria').classList.remove('oculto');
  }

  async function iniciarDB() {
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
          if (!db.objectStoreNames.contains('ajustes')) db.createObjectStore('ajustes', { keyPath: 'clave' });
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
  function transaccion(stores, modo, fn) {
    return new Promise((resolve, reject) => {
      let resultado;
      const t = estado.db.transaction(stores, modo);
      const fallar = () => {
        const e = t.error || new Error('No se pudo guardar');
        if (e.name === 'QuotaExceededError') mostrarAviso('No queda espacio. Eliminá chats con adjuntos o exportá una copia.', { error: true });
        reject(e);
      };
      t.oncomplete = () => resolve(resultado);
      t.onerror = fallar;
      t.onabort = fallar;
      fn((s) => t.objectStore(s), (v) => { resultado = v; });
    });
  }

  async function dbGet(store, id) {
    if (id === null || id === undefined) return undefined;
    if (estado.usandoMemoria) return clonar(estado.mem[store].get(id));
    return transaccion([store], 'readonly', (s, dar) => { const r = s(store).get(id); r.onsuccess = () => dar(r.result); });
  }
  async function dbTodos(store) {
    if (estado.usandoMemoria) return Array.from(estado.mem[store].values(), clonar);
    return transaccion([store], 'readonly', (s, dar) => { const r = s(store).getAll(); r.onsuccess = () => dar(r.result); });
  }
  async function dbClaves(store) {
    if (estado.usandoMemoria) return Array.from(estado.mem[store].keys());
    return transaccion([store], 'readonly', (s, dar) => { const r = s(store).getAllKeys(); r.onsuccess = () => dar(r.result); });
  }
  // ops: [{ store, poner }] o [{ store, borrar }]. Se aplica todo o nada.
  async function dbLote(ops) {
    if (!ops.length) return;
    if (estado.usandoMemoria) {
      for (const o of ops) o.poner ? estado.mem[o.store].set(claveDe(o.store, o.poner), clonar(o.poner)) : estado.mem[o.store].delete(o.borrar);
      return;
    }
    await transaccion([...new Set(ops.map((o) => o.store))], 'readwrite', (s) => {
      for (const o of ops) o.poner ? s(o.store).put(o.poner) : s(o.store).delete(o.borrar);
    });
  }
  const dbPoner = (store, item) => dbLote([{ store, poner: item }]);
  const dbBorrar = (store, id) => dbLote([{ store, borrar: id }]);
  // Lee, modifica y guarda en una sola transacción. No recrea lo que ya se eliminó.
  async function dbActualizar(store, id, fn) {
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
  async function dbVaciar(stores) {
    if (estado.usandoMemoria) { stores.forEach((s) => estado.mem[s].clear()); return; }
    await transaccion(stores, 'readwrite', (s) => stores.forEach((x) => s(x).clear()));
  }
  async function mensajesDe(convId) {
    if (estado.usandoMemoria) return Array.from(estado.mem.mensajes.values()).filter((m) => m.conversacionId === convId).map(clonar);
    return transaccion(['mensajes'], 'readonly', (s, dar) => {
      const r = s('mensajes').index('conversacionId').getAll(convId);
      r.onsuccess = () => dar(r.result);
    });
  }
  const getAjuste = async (clave, defecto = null) => (await dbGet('ajustes', clave))?.valor ?? defecto;
  const setAjuste = (clave, valor) => dbPoner('ajustes', { clave, valor });

  async function migrar() {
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
      if (sinClave) for (const g of await dbTodos('gastos')) ops.push({ store: 'gastos', poner: { ...g, demo: true } });
      ops.push({ store: 'ajustes', poner: { clave: 'demoSembrada', valor: true } });
      await dbLote(ops);
    }
    await setAjuste('esquema', ESQUEMA);
  }

  let persistenciaPedida = false;
  function pedirPersistencia() {
    if (persistenciaPedida || !navigator.storage?.persist) return;
    persistenciaPedida = true;
    navigator.storage.persist().catch(() => {});
  }

  /* ==================== ÁRBOL DE MENSAJES ==================== */
  function indexar(mensajes) {
    const porId = new Map(mensajes.map((m) => [m.id, m]));
    const hijos = new Map();
    for (const m of [...mensajes].sort((a, b) => a.creado - b.creado)) {
      const p = m.padreId ?? null;
      if (!hijos.has(p)) hijos.set(p, []);
      hijos.get(p).push(m);
    }
    return { porId, hijos };
  }
  function caminoHasta(idx, hojaId) {
    const camino = [], vistos = new Set();
    let m = idx.porId.get(hojaId);
    while (m && !vistos.has(m.id)) { vistos.add(m.id); camino.push(m); m = m.padreId ? idx.porId.get(m.padreId) : null; }
    return camino.reverse();
  }
  const hermanosDe = (idx, m) => idx.hijos.get(m.padreId ?? null) || [m];
  // Hojas en el orden del árbol, con la cantidad de bifurcaciones que las separan de la raíz.
  function hojasDe(idx) {
    const res = [], vistos = new Set();
    const pendientes = (idx.hijos.get(null) || []).map((m) => ({ m, nivel: 0 })).reverse();
    if (pendientes.length > 1) pendientes.forEach((p) => { p.nivel = 1; });
    while (pendientes.length) {
      const { m, nivel } = pendientes.pop();
      if (vistos.has(m.id)) continue;
      vistos.add(m.id);
      const hijos = idx.hijos.get(m.id) || [];
      if (!hijos.length) res.push({ hoja: m, nivel });
      for (const h of [...hijos].reverse()) pendientes.push({ m: h, nivel: nivel + (hijos.length > 1 ? 1 : 0) });
    }
    return res;
  }
  function descendientesDe(idx, raizId) {
    const res = [], vistos = new Set(), cola = [raizId];
    while (cola.length) {
      const id = cola.shift();
      if (vistos.has(id)) continue;
      vistos.add(id); res.push(id);
      for (const h of idx.hijos.get(id) || []) cola.push(h.id);
    }
    return res;
  }
  // El mensaje más profundo donde la rama se separa de las demás; sin bifurcaciones, el primero.
  function nodoPropio(idx, hojaId) {
    const camino = caminoHasta(idx, hojaId);
    return [...camino].reverse().find((m) => hermanosDe(idx, m).length > 1) || camino[0];
  }
  function nombreDeRama(idx, hojaId) {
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
  function hojaDebajoDe(idx, m) {
    const dentro = new Set(descendientesDe(idx, m.id));
    if (m.ultimaHojaId && dentro.has(m.ultimaHojaId) && !(idx.hijos.get(m.ultimaHojaId) || []).length) return m.ultimaHojaId;
    let h = m;
    const vistos = new Set();
    while ((idx.hijos.get(h.id) || []).length && !vistos.has(h.id)) { vistos.add(h.id); h = idx.hijos.get(h.id).at(-1); }
    return h.id;
  }
  // Único lugar que cambia la rama activa: recuerda la hoja visitada en cada mensaje del camino.
  async function activarHoja(convId, hojaId, cambios = {}) {
    const idx = indexar(await mensajesDe(convId));
    for (const m of caminoHasta(idx, hojaId)) {
      if (m.ultimaHojaId !== hojaId) await dbActualizar('mensajes', m.id, (x) => { x.ultimaHojaId = hojaId; });
    }
    return dbActualizar('conversaciones', convId, (c) => {
      Object.assign(c, cambios, { hojaActivaId: hojaId ?? null, ramas: hojasDe(idx).length });
    });
  }

  /* ==================== NAVEGACIÓN ====================
     Las capas se muestran al instante. Los cambios del historial van en una cola,
     porque history.back() es asíncrono y se cruzaba con la capa siguiente. */
  const nav = { cola: Promise.resolve(), espera: null };
  const encolar = (fn) => { nav.cola = nav.cola.then(fn, fn); };
  const CAPAS = $$('.pantalla, .hoja, .dialogo');
  const flota = (el) => el.classList.contains('hoja') || el.classList.contains('dialogo');

  function sincronizarCapas() {
    const cima = estado.pila.at(-1);
    $('#app').inert = estado.pila.length > 0;
    for (const el of CAPAS) el.inert = el.id !== cima?.id;
    estado.pila.forEach((c, i) => { $('#' + c.id).style.zIndex = 50 + i * 10; });
    const fondo = $('#capa-fondo');
    const conFondo = Boolean(cima) && flota($('#' + cima.id));
    if (conFondo) fondo.style.zIndex = 49 + (estado.pila.length - 1) * 10;
    fondo.classList.toggle('abierta', conFondo);
  }
  function abrirCapa(id, disparador = null, alCerrar = null) {
    if (estado.pila.some((c) => c.id === id)) return;
    const el = $('#' + id);
    estado.pila.push({ id, disparador: disparador || document.activeElement, alCerrar });
    el.classList.add('abierta');
    sincronizarCapas();
    el.focus({ preventScroll: true });
    encolar(() => { try { history.pushState({ capa: id, n: (history.state?.n || 0) + 1 }, ''); } catch { /* vista sin historial */ } });
  }
  function quitarCapa(resultado) {
    const c = estado.pila.pop();
    if (!c) return false;
    $('#' + c.id).classList.remove('abierta');
    sincronizarCapas();
    const d = c.disparador;
    if (d?.isConnected && d.tagName === 'BUTTON') d.focus({ preventScroll: true });
    c.alCerrar?.(resultado);
    return true;
  }
  function retroceder() {
    return new Promise((resolve) => {
      if (!(history.state?.n > 0)) return resolve();
      const fin = () => { clearTimeout(t); nav.espera = null; resolve(); };
      const t = setTimeout(fin, 500);
      nav.espera = fin;
      history.back();
    });
  }
  function cerrarCapa(resultado) {
    if (quitarCapa(resultado)) encolar(retroceder);
  }
  function cerrarTodas() { while (estado.pila.length) cerrarCapa(); }

  window.addEventListener('popstate', () => {
    if (nav.espera) nav.espera(); // lo pidió la app
    else quitarCapa();            // lo pidió la persona con Atrás
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && estado.pila.length) { e.preventDefault(); cerrarCapa(); }
  });
  $('#capa-fondo').addEventListener('click', () => cerrarCapa());
  $$('.btn-cerrar-capa').forEach((b) => b.addEventListener('click', () => cerrarCapa()));

  // Devuelve { nombre, texto } o null si se canceló, con cualquier forma de cerrar.
  function abrirDialogo({ titulo, desc = '', nombre = null, texto = null, aceptar = 'Guardar', cancelar = 'Cancelar', peligro = false, exige = '' }) {
    return new Promise((resolve) => {
      const inp = $('#dialogo-input'), txt = $('#dialogo-textarea'), ok = $('#dialogo-aceptar');
      $('#dialogo-titulo').textContent = titulo;
      $('#dialogo-desc').textContent = desc;
      $('#dialogo-desc').classList.toggle('oculto', !desc);
      $('#dialogo-campo-nombre').classList.toggle('oculto', !nombre);
      $('#dialogo-campo-texto').classList.toggle('oculto', !texto);
      $('#dialogo-etiqueta-nombre').textContent = nombre?.etiqueta || '';
      $('#dialogo-etiqueta-texto').textContent = texto?.etiqueta || '';
      inp.value = nombre?.valor || '';
      inp.placeholder = nombre?.ejemplo || '';
      txt.value = texto?.valor || '';
      txt.placeholder = texto?.ejemplo || '';
      ok.textContent = aceptar;
      ok.className = peligro ? 'btn-peligro' : 'btn-primario btn-auto';
      $('#dialogo-cancelar').textContent = cancelar;
      const valido = () => (!nombre || (exige ? inp.value.trim() === exige : inp.value.trim())) && (!texto || txt.value.trim());
      const revisar = () => { ok.disabled = !valido(); };
      inp.oninput = revisar;
      txt.oninput = revisar;
      ok.onclick = () => { if (valido()) cerrarCapa({ nombre: inp.value.trim(), texto: txt.value.trim() }); };
      inp.onkeydown = (e) => { if (e.key === 'Enter' && !texto) { e.preventDefault(); ok.click(); } };
      $('#dialogo-cancelar').onclick = () => cerrarCapa();
      revisar();
      abrirCapa('capa-dialogo', null, (r) => resolve(r ?? null));
      (nombre ? inp : texto ? txt : $('#dialogo-cancelar')).focus();
    });
  }

  function abrirMenu(titulo, items, disparador) {
    $('#menu-titulo').textContent = titulo;
    const lista = $('#menu-lista');
    lista.textContent = '';
    for (const it of items) {
      const b = document.createElement('button');
      b.className = 'fila' + (it.peligro ? ' peligro' : '');
      const s = document.createElement('span');
      s.className = 'fila-titulo';
      s.textContent = it.texto;
      b.append(s);
      b.addEventListener('click', () => { cerrarCapa(); it.accion(); });
      lista.append(b);
    }
    abrirCapa('capa-menu', disparador);
  }

  /* ==================== MODELOS ==================== */
  const buscarModelo = (id) => estado.modelos.find((m) => m.id === id);
  // «NVIDIA: Nemotron 3 Ultra (free)» se muestra como «Nemotron 3 Ultra»; la lista usa el nombre completo.
  const nombreCorto = (n) => n.replace(/^[^:]{1,30}:\s+/, '').replace(/\s*\(free\)$/i, '');
  const nombreModelo = (id) => nombreCorto(buscarModelo(id)?.name || NOMBRES_PREVIOS[id] || id || 'Elegir modelo');
  const esGratis = (m) => Number(m?.pricing?.prompt) === 0 && Number(m?.pricing?.completion) === 0;
  const aceptaImagenes = (id) => Boolean(buscarModelo(id)?.architecture?.input_modalities?.includes('image'));

  function normalizarModelo(m) {
    if (!m || typeof m.id !== 'string' || !m.id) return null;
    const sale = m.architecture?.output_modalities;
    if (Array.isArray(sale) && !sale.includes('text')) return null; // imágenes, voz o embeddings
    return {
      id: m.id, name: typeof m.name === 'string' && m.name ? m.name : m.id, context_length: Number(m.context_length) || 0,
      pricing: { prompt: Number(m.pricing?.prompt ?? NaN), completion: Number(m.pricing?.completion ?? NaN) },
      architecture: { input_modalities: Array.isArray(m.architecture?.input_modalities) ? m.architecture.input_modalities.filter((x) => typeof x === 'string') : ['text'] }
    };
  }
  function modeloPredeterminado() {
    if (buscarModelo(estado.modeloInicial)) return estado.modeloInicial;
    const p = PREFERIDOS.find(buscarModelo);
    return p || estado.modelos.find(esGratis)?.id || estado.modelos[0]?.id || '';
  }
  // Si el modelo guardado ya no existe en OpenRouter, usa el inicial.
  const modeloUsable = (id) => (!estado.modelosListos || buscarModelo(id) ? id : modeloPredeterminado()) || modeloPredeterminado();

  async function cargarModelos(forzar = false) {
    if (esDemo()) { estado.modelos = MODELOS_DEMO; estado.modelosListos = true; return true; }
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

  async function renderModelos() {
    const q = $('#buscar-modelos').value.trim().toLowerCase();
    const cont = $('#lista-modelos');
    const { tipo, msgId } = estado.proposito;
    const actual = tipo === 'inicial' ? modeloPredeterminado()
      : tipo === 'regenerar' ? (await dbGet('mensajes', msgId))?.modeloId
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

  async function abrirModelos(tipo, { disparador = null, msgId = null, filtro = 'todos' } = {}) {
    estado.proposito = { tipo, msgId };
    estado.modelosFiltro = filtro;
    $('#buscar-modelos').value = '';
    marcarFiltro();
    $('#modelos-titulo').textContent = { chat: 'Modelos', inicial: 'Modelo inicial', regenerar: 'Regenerar con otro modelo' }[tipo];
    await renderModelos();
    abrirCapa('capa-modelos', disparador);
  }
  function marcarFiltro() {
    $$('#filtros-modelos .filtro').forEach((b) => {
      const si = b.dataset.filtro === estado.modelosFiltro;
      b.classList.toggle('activo', si);
      b.setAttribute('aria-pressed', si);
    });
  }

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
      await renderAjustes();
    } else if (tipo === 'regenerar') {
      await regenerar(msgId, id);
    } else {
      const conv = await asegurarChat();
      await dbActualizar('conversaciones', conv.id, (c) => { c.modeloId = id; });
      await renderChat();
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

  /* ==================== RENDER DEL CHAT ==================== */
  const zona = $('#zona-chat');
  const campo = $('#campo-texto');

  function textoCosto(msg) {
    const extra = msg.demo ? ' · simulado' : '';
    if (msg.estado === 'escribiendo') return 'respondiendo…';
    if (msg.costo > 0) return formatoCosto(msg.costo) + extra;
    return (esGratis(buscarModelo(msg.modeloId)) || String(msg.modeloId).endsWith(':free') ? 'Gratis' : 'costo no informado') + extra;
  }
  const BOTON_ERROR = { clave: 'Cambiar clave', gratis: 'Elegir un modelo gratis', modelo: 'Elegir otro modelo' };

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
    if (msg.contenido || msg.estado === 'escribiendo') h += `<div class="cuerpo">${msg.contenido ? markdown(msg.contenido) : '<p class="ayuda">Esperando la respuesta…</p>'}</div>`;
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
      const chips = (msg.adjuntoIds || []).map((id) => adjuntos.get(id)).filter(Boolean).map((a) => (
        a.tipo.startsWith('image/') && a.dataUrl
          ? `<img class="adjunto-img" src="${esc(a.dataUrl)}" alt="${esc(a.nombre)}">`
          : `<span class="adjunto-chip">${esc(a.nombre)}</span>`)).join('');
      cuerpo = (chips ? `<div class="adjuntos-msg">${chips}</div>` : '')
        + (msg.contenido ? `<div class="burbuja">${esc(msg.contenido)}</div>` : '');
    }

    const hermanos = hermanosDe(idx, msg);
    const pos = hermanos.findIndex((h) => h.id === msg.id);
    const selector = hermanos.length < 2 ? '' : `
      <div class="selector-version" role="group" aria-label="Versiones">
        <button data-accion="version-anterior" ${pos === 0 ? 'disabled' : ''} aria-label="Versión anterior">${ico('<path d="M15 6l-6 6 6 6"/>', 16)}</button>
        <button class="ver-etiqueta num" data-accion="ver-ramas" aria-label="Versión ${pos + 1} de ${hermanos.length}. Ver ramas">${ico(ICO_RAMA, 14)}${pos + 1} de ${hermanos.length}</button>
        <button data-accion="version-siguiente" ${pos === hermanos.length - 1 ? 'disabled' : ''} aria-label="Versión siguiente">${ico('<path d="M9 6l6 6-6 6"/>', 16)}</button>
      </div>`;
    const meta = msg.rol === 'user' ? '' : `<span class="msg-meta num">${esc(nombreModelo(msg.modeloId))} · ${esc(textoCosto(msg))}${msg.estado === 'cortado' ? ` · ${esc(msg.nota || 'Cortado')}` : ''}</span>`;
    const sinRespuesta = esUltimo && msg.rol === 'user' && estado.editando !== msg.id && !estado.streams.has(msg.conversacionId) && !estado.enviando && !estado.ramaDesde;
    art.innerHTML = `${cuerpo}
      <div class="msg-pie">${selector}${meta}
        <button class="btn-mini" data-accion="menu" aria-label="Acciones del mensaje">${ico(ICO_MAS, 18)}</button>
      </div>${sinRespuesta ? '<div class="acciones-msg"><button class="btn-secundario" data-accion="pedir-respuesta">Pedir respuesta</button></div>' : ''}`;
    return art;
  }

  function vacio(modeloId) {
    zona.innerHTML = `<div class="estado-vacio"><h2>¿Qué querés preguntar?</h2><p>${esc(nombreModelo(modeloId))}</p></div>`;
  }
  function irAlFinal() { zona.scrollTop = zona.scrollHeight; }

  // ancla: { id, y } mantiene ese mensaje a la misma altura de la pantalla.
  async function renderChat({ ancla = null } = {}) {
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
      if (btn.textContent !== 'Razonando…') btn.textContent = abierto ? 'Ver razonamiento' : 'Ocultar razonamiento';
    },
    'copiar-codigo': (id, btn) => copiar(btn.closest('.codigo').querySelector('code').textContent, 'Código copiado'),
    'version-anterior': (id, btn) => cambiarVersion(id, -1, btn),
    'version-siguiente': (id, btn) => cambiarVersion(id, 1, btn),
    'ver-ramas': (id, btn) => abrirRamas(btn),
    'cancelar-edicion': async () => { estado.editando = null; await renderChat(); },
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
    'resolver-clave': (id, btn) => abrirClave(btn),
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
    toque.x = e.clientX; toque.y = e.clientY;
    toque.timer = setTimeout(() => { getSelection()?.removeAllRanges(); abrirMenuMensaje(id); }, 500);
  });
  zona.addEventListener('pointermove', (e) => { if (toque.timer && Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 10) soltar(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) zona.addEventListener(ev, soltar);

  async function cambiarVersion(msgId, delta, btn) {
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

  /* ==================== ENVIAR Y GENERAR ==================== */
  function ocupado() {
    if (!estado.streams.has(estado.chatId)) return false;
    mostrarAviso('Esperá a que termine la respuesta o tocá Detener.');
    return true;
  }
  const textoSinRed = () => {
    if (VISTA_PREVIA || estado.redBloqueada) return 'Esta vista previa bloquea la conexión con OpenRouter. Publicá la app para usar tu clave.';
    return navigator.onLine ? 'No se pudo conectar con OpenRouter. Reintentá en un momento.' : 'Estás sin conexión. Tus chats siguen acá.';
  };
  document.addEventListener('securitypolicyviolation', (e) => {
    if (String(e.effectiveDirective).startsWith('connect-src') && String(e.blockedURI).startsWith('https://openrouter.ai')) estado.redBloqueada = true;
  });

  function mensajeNuevo(convId, padreId, rol, datos = {}) {
    return {
      id: uid(), conversacionId: convId, padreId: padreId ?? null, rol, contenido: '', razonamiento: '', modeloId: '',
      estado: 'completo', error: null, nota: '', adjuntoIds: [], citas: [], tokensEntrada: 0, tokensSalida: 0, costo: 0,
      creado: Date.now(), ultimaHojaId: null, nombreRama: '', ...datos
    };
  }

  async function enviar() {
    const texto = campo.value.trim();
    const adjuntos = [...estado.adjuntos];
    if (estado.enviando || (!texto && !adjuntos.length) || ocupado()) return;
    if (!esDemo() && !navigator.onLine) return mostrarAviso(textoSinRed(), { error: true });
    estado.enviando = true;
    let conv, msg, modelo;
    try {
      conv = await asegurarChat();
      modelo = modeloUsable(conv.modeloId);
      if (!modelo) return mostrarAviso('Elegí un modelo antes de enviar.', { accion: 'Elegir', alTocar: () => abrirModelos('chat') });
      if (adjuntos.some((a) => a.tipo.startsWith('image/')) && estado.modelosListos && !aceptaImagenes(modelo)) {
        return mostrarAviso(`${nombreModelo(modelo)} no acepta imágenes.`, { accion: 'Elegir otro', alTocar: () => abrirModelos('chat', { filtro: 'imagenes' }) });
      }
      const idx = indexar(await mensajesDe(conv.id));
      const padre = [estado.ramaDesde, conv.hojaActivaId].find((id) => id && idx.porId.has(id)) ?? null;
      msg = mensajeNuevo(conv.id, padre, 'user', { contenido: texto, adjuntoIds: adjuntos.map((a) => a.id) });
      cancelarBorrador();
      await dbLote([...adjuntos.map((a) => ({ store: 'adjuntos', poner: a })), { store: 'mensajes', poner: msg }]);
      const cambios = { borrador: '', actualizada: Date.now(), modeloId: modelo };
      if (conv.titulo === TITULO_NUEVO) cambios.titulo = (texto || adjuntos[0].nombre).replace(/\s+/g, ' ').slice(0, 48);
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
    const nuevo = mensajeNuevo(conv.id, orig.padreId, 'user', { contenido: texto, adjuntoIds: orig.adjuntoIds || [] });
    await dbPoner('mensajes', nuevo);
    await activarHoja(conv.id, nuevo.id, { actualizada: Date.now() });
    estado.editando = null;
    estado.seguirAlFinal = true;
    await generar(conv.id, nuevo.id, modeloUsable(conv.modeloId));
  }
  async function regenerar(msgId, modelo = null) {
    const orig = await dbGet('mensajes', msgId);
    if (!orig || ocupado()) return;
    const conv = await dbGet('conversaciones', orig.conversacionId);
    estado.seguirAlFinal = true;
    // Un intento fallido y vacío se reemplaza: no tiene sentido guardarlo como versión.
    if (orig.estado !== 'completo' && !orig.contenido.trim()) await dbBorrar('mensajes', orig.id);
    await generar(conv.id, orig.padreId, modelo || modeloUsable(conv.modeloId));
  }
  async function continuar(msgId) {
    const msg = await dbGet('mensajes', msgId);
    if (!msg || ocupado()) return;
    await generar(msg.conversacionId, msg.padreId, modeloUsable(msg.modeloId), msg);
  }

  class ErrorChat extends Error {
    constructor(texto, accion = '') { super(texto); this.accion = accion; }
  }
  function errorDeApi(codigo, detalle = '', espera = 0) {
    const d = String(detalle || '').replace(/\s+/g, ' ').slice(0, 200);
    const cola = d ? ` Detalle: ${d}` : '';
    switch (Number(codigo)) {
      case 401: return new ErrorChat('La clave no es válida o fue eliminada.', 'clave');
      case 402: return new ErrorChat('No alcanza el crédito de OpenRouter o el límite de la clave.', 'gratis');
      case 403: return new ErrorChat('OpenRouter rechazó el pedido.' + cola, 'modelo');
      case 404: return new ErrorChat('El modelo no está disponible para tu cuenta o tu configuración de privacidad.', 'modelo');
      case 413: return new ErrorChat('El mensaje o sus adjuntos son demasiado grandes.');
      case 429: return new ErrorChat(`Llegaste al límite de consultas.${espera > 0 ? ` Probá de nuevo en ${espera} segundos.` : ' Esperá un momento o elegí otro modelo.'}`, 'modelo');
      default: return new ErrorChat((codigo >= 500 || !codigo ? 'El proveedor del modelo no respondió.' : 'OpenRouter no pudo procesar el pedido.') + cola);
    }
  }

  const registrarEnCurso = () => setAjuste('enCurso', Array.from(estado.streams.values(), (f) => f.msgId).filter(Boolean));

  async function generar(convId, padreId, modeloId, previo = null) {
    if (estado.streams.has(convId)) return;
    const flujo = { ctrl: new AbortController(), msgId: null, motivo: '' };
    estado.streams.set(convId, flujo); // reserva inmediata: evita respuestas dobles
    let resp = null;
    let pedido = { costo: 0 };
    try {
      const conv = await dbGet('conversaciones', convId);
      if (!conv) return;
      const camino = padreId ? caminoHasta(indexar(await mensajesDe(convId)), padreId) : [];
      if (previo) {
        // Se descarta la última palabra, que pudo quedar por la mitad.
        resp = { ...previo, estado: 'escribiendo', error: null, nota: '', contenido: previo.contenido.replace(/\S+$/, '') };
        await dbPoner('mensajes', resp);
      } else {
        resp = mensajeNuevo(convId, padreId, 'assistant', { modeloId, estado: 'escribiendo', demo: esDemo() });
        await dbPoner('mensajes', resp);
        await activarHoja(convId, resp.id, { actualizada: Date.now() });
      }
      flujo.msgId = resp.id;
      await registrarEnCurso();
      if (estado.chatId === convId) await renderChat();

      const base = { costo: resp.costo || 0, entrada: resp.tokensEntrada || 0, salida: resp.tokensSalida || 0 };
      let guardado = Date.now();
      const avance = async () => {
        pintarEnVivo(resp);
        if (Date.now() - guardado >= 500) { guardado = Date.now(); await guardarRespuesta(resp); }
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
          const e = flujo.motivo ? new ErrorChat(flujo.motivo) : err instanceof ErrorChat ? err : new ErrorChat(textoSinRed());
          resp.error = { texto: e.message, accion: e.accion || '' };
        }
      }
      resp.costo = base.costo + pedido.costo;
      resp.tokensEntrada = base.entrada + (pedido.entrada || 0);
      resp.tokensSalida = base.salida + (pedido.salida || 0);
      await guardarRespuesta(resp);
      if (pedido.costo > 0) await dbPoner('gastos', { id: uid(), fecha: Date.now(), modeloId: resp.modeloId, conversacionId: convId, costo: pedido.costo, demo: Boolean(resp.demo) });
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
  // Guarda solo lo que cambia la respuesta. Si el mensaje fue eliminado, no lo recrea.
  const guardarRespuesta = (r) => dbActualizar('mensajes', r.id, (m) => {
    for (const k of ['contenido', 'razonamiento', 'estado', 'error', 'nota', 'citas', 'costo', 'tokensEntrada', 'tokensSalida']) m[k] = r[k];
  });

  async function responderDemo({ camino, resp, seguir, flujo, pedido, avance }) {
    const pregunta = (camino.at(-1)?.contenido || 'tu consulta').replace(/\s+/g, ' ').slice(0, 60);
    const texto = `Respuesta en **modo demo** para «${pregunta}».\n\nPodés abrir una rama desde cualquier mensaje, editar tu pregunta o regenerar con otro modelo para comparar.`;
    const paso = async (ms) => {
      await avance();
      await esperar(ms);
      if (flujo.ctrl.signal.aborted) throw new DOMException('Detenido', 'AbortError');
    };
    if (!seguir) {
      for (const p of 'Analizando el contexto de la rama activa en modo demo.'.split(' ')) { resp.razonamiento += (resp.razonamiento ? ' ' : '') + p; await paso(35); }
    }
    const desde = seguir && texto.startsWith(resp.contenido) ? resp.contenido.length : 0;
    for (const p of texto.slice(desde).match(/\S+\s*/g) || []) { resp.contenido += p; await paso(45); }
    Object.assign(pedido, { entrada: 80, salida: 42, costo: Math.max(0, Number(buscarModelo(resp.modeloId)?.pricing.completion) || 0) * 42 });
  }

  async function armarMensajes(conv, camino, modeloId) {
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
      if (!m.adjuntoIds?.length) { mensajes.push({ role: 'user', content: m.contenido }); continue; }
      const partes = m.contenido ? [{ type: 'text', text: m.contenido }] : [];
      for (const id of m.adjuntoIds) {
        const a = await dbGet('adjuntos', id);
        if (!a) continue;
        if (a.tipo.startsWith('image/')) {
          partes.push(conImagenes ? { type: 'image_url', image_url: { url: a.dataUrl } } : { type: 'text', text: `[Imagen omitida: ${a.nombre}]` });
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

  async function pedirAOpenRouter({ conv, camino, resp, seguir, flujo, pedido, avance }) {
    const { mensajes, hayPdf } = await armarMensajes(conv, camino, resp.modeloId);
    if (seguir && resp.contenido.trim()) {
      mensajes.push({ role: 'assistant', content: resp.contenido.trimEnd() });
      mensajes.push({ role: 'user', content: 'Tu respuesta se cortó. Continuala exactamente desde donde quedó, sin repetir nada ni agregar introducción.' });
    }
    const cuerpo = { model: resp.modeloId, stream: true, messages: mensajes };
    if (conv.buscarWeb) cuerpo.tools = [{ type: 'openrouter:web_search', parameters: { engine: 'exa', max_results: 5, max_total_results: 10 } }];
    if (hayPdf) cuerpo.plugins = [{ id: 'file-parser', pdf: { engine: 'cloudflare-ai' } }];

    let vigia = null;
    const vigilar = () => {
      clearTimeout(vigia);
      vigia = setTimeout(() => { flujo.motivo = 'Dejaron de llegar datos del modelo.'; flujo.ctrl.abort(); }, SIN_DATOS_MS);
    };
    vigilar();
    try {
      const res = await fetch(`${API}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + estado.clave, 'Content-Type': 'application/json', 'X-Title': 'Rama' },
        body: JSON.stringify(cuerpo),
        signal: flujo.ctrl.signal
      });
      if (!res.ok) {
        let detalle = '';
        try { detalle = (await res.json()).error?.message; } catch { /* sin detalle */ }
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
          if (dato === '[DONE]') { lector.cancel().catch(() => {}); return; }
          let json;
          try { json = JSON.parse(dato); } catch { continue; }
          leerFragmento(json, resp, pedido);
        }
        await avance();
        if (done) return;
      }
    } finally {
      clearTimeout(vigia);
    }
  }

  function leerFragmento(json, resp, pedido) {
    if (json.usage) {
      const u = json.usage, p = buscarModelo(resp.modeloId)?.pricing;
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

  /* ==================== CHATS ==================== */
  async function asegurarChat() {
    return (await dbGet('conversaciones', estado.chatId)) || crearChat();
  }
  async function crearChat() {
    const inicial = (await dbTodos('instrucciones')).find((i) => i.inicial);
    const conv = {
      id: uid(), titulo: TITULO_NUEVO, creada: Date.now(), actualizada: Date.now(), fijada: false, hojaActivaId: null,
      modeloId: modeloPredeterminado(), instruccionId: inicial?.id || null, buscarWeb: false, borrador: '', posicion: null, ramas: 0, demo: esDemo()
    };
    await dbPoner('conversaciones', conv);
    estado.chatId = conv.id;
    await setAjuste('ultimoChatId', conv.id);
    return conv;
  }
  // Único lugar que cambia de chat: guarda lo pendiente del anterior y limpia su estado.
  async function activarChat(id) {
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
  async function chatNuevo() {
    const libre = (await dbTodos('conversaciones')).find((c) => !c.hojaActivaId && c.titulo === TITULO_NUEVO && !c.borrador);
    if (libre) return activarChat(libre.id);
    await volcarBorrador();
    const anterior = estado.chatId;
    const conv = await crearChat();
    estado.chatId = anterior; // activarChat guarda lo pendiente del chat que se deja
    await activarChat(conv.id);
  }

  async function renderChats() {
    const q = $('#buscar-chats').value.trim().toLowerCase();
    const todos = await dbTodos('conversaciones');
    const convs = todos.filter((c) => !q || c.titulo.toLowerCase().includes(q)).sort((a, b) => b.actualizada - a.actualizada);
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
      grupos.has(g) ? grupos.get(g).push(c) : grupos.set(g, [c]);
    }
    const orden = ['Fijados', 'Hoy', 'Ayer', 'Últimos 7 días', 'Anteriores'].filter((g) => grupos.has(g));
    cont.innerHTML = orden.map((g) => `<h3 class="seccion-titulo">${g}</h3>` + grupos.get(g).map((c) => {
      const activa = c.id === estado.chatId;
      const detalle = [estado.streams.has(c.id) ? 'Respondiendo…' : '', c.demo && !esDemo() ? 'Demo' : '', nombreModelo(c.modeloId), plural(Math.max(1, c.ramas || 1), 'rama', 'ramas'), formatoFecha(c.actualizada)].filter(Boolean).join(' · ');
      return `
        <div class="fila ${activa ? 'elegida' : ''}">
          <button class="fila-texto" data-abrir-chat="${esc(c.id)}" ${activa ? 'aria-current="true"' : ''}>
            <span class="fila-titulo">${esc(c.titulo)}</span><span class="fila-detalle">${esc(detalle)}</span>
          </button>
          <button class="btn-icono" data-menu-chat="${esc(c.id)}" aria-label="Acciones de ${esc(c.titulo)}">${ico(ICO_MAS_V)}</button>
        </div>`;
    }).join('')).join('');
  }

  $('#lista-chats').addEventListener('click', async (e) => {
    if (e.target.closest('[data-empezar]')) { cerrarCapa(); return chatNuevo(); }
    const abrir = e.target.closest('[data-abrir-chat]');
    if (abrir) { cerrarCapa(); return activarChat(abrir.dataset.abrirChat); }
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
    for (const id of new Set(mensajes.flatMap((m) => m.adjuntoIds || []))) { const a = await dbGet('adjuntos', id); if (a) adjuntos.push(a); }
    const inst = await dbGet('instrucciones', conv.instruccionId);
    const nombre = conv.titulo.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').slice(0, 32) || 'chat';
    if (await guardarArchivo({ version: 1, exportada: Date.now(), conversaciones: [conv], mensajes, adjuntos, instrucciones: inst ? [inst] : [] }, `rama-${nombre}.json`)) mostrarAviso('Chat exportado, sin la clave');
  });

  function detenerChat(convId) { estado.streams.get(convId)?.ctrl.abort(); }
  const cerrarEscritura = (m) => (m.estado === 'escribiendo' ? { ...m, estado: 'cortado' } : m);

  $('#acc-chat-eliminar').addEventListener('click', async () => {
    cerrarCapa();
    const id = estado.chatMenuId;
    const conv = await dbGet('conversaciones', id);
    if (!conv) return;
    detenerChat(id);
    const mensajes = await mensajesDe(id);
    await dbLote([{ store: 'conversaciones', borrar: id }, ...mensajes.map((m) => ({ store: 'mensajes', borrar: m.id }))]);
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
        await dbLote([{ store: 'conversaciones', poner: conv }, ...mensajes.map((m) => ({ store: 'mensajes', poner: cerrarEscritura(m) }))]);
        if (eraActivo) await activarChat(id);
        await renderChats();
      }
    });
  });

  // Elimina adjuntos que ya no usa ningún mensaje, después de que vence «Deshacer».
  let limpieza = null;
  function limpiarAdjuntosLuego() { clearTimeout(limpieza); limpieza = setTimeout(limpiarAdjuntos, 8000); }
  async function limpiarAdjuntos() {
    if (estado.enviando) return limpiarAdjuntosLuego();
    const ids = await dbClaves('adjuntos');
    if (!ids.length) return;
    const usados = new Set((await dbTodos('mensajes')).flatMap((m) => m.adjuntoIds || []));
    await dbLote(ids.filter((id) => !usados.has(id)).map((id) => ({ store: 'adjuntos', borrar: id })));
  }

  /* ==================== RAMAS ==================== */
  async function renderRamas() {
    const cont = $('#lista-ramas');
    const conv = await dbGet('conversaciones', estado.chatId);
    const idx = indexar(conv ? await mensajesDe(conv.id) : []);
    const hojas = hojasDe(idx);
    if (!hojas.length) { cont.innerHTML = '<p class="ayuda">Todavía no hay mensajes en este chat.</p>'; return; }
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
  async function abrirRamas(disparador) { await renderRamas(); abrirCapa('capa-ramas', disparador); }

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
    abrirMenu(nombre, [
      { texto: 'Renombrar', accion: async () => {
        const r = await abrirDialogo({ titulo: 'Renombrar rama', nombre: { etiqueta: 'Nombre', valor: nombre } });
        if (!r) return;
        await dbActualizar('mensajes', propio.id, (m) => { m.nombreRama = r.nombre.slice(0, 40); });
        await renderRamas();
      } },
      { texto: 'Separar en chat nuevo', accion: () => separarRama(hojaId, nombre) },
      { texto: 'Eliminar rama', peligro: true, accion: async () => { await eliminarDesde(propio.id); await renderRamas(); } }
    ], menu);
  });

  async function separarRama(hojaId, nombre) {
    const conv = await dbGet('conversaciones', estado.chatId);
    const camino = caminoHasta(indexar(await mensajesDe(conv.id)), hojaId);
    const nuevoId = uid();
    const ids = new Map(camino.map((m) => [m.id, uid()]));
    const ultima = ids.get(hojaId);
    await dbLote([
      ...camino.map((m) => ({ store: 'mensajes', poner: { ...cerrarEscritura(m), id: ids.get(m.id), conversacionId: nuevoId, padreId: ids.get(m.padreId) ?? null, ultimaHojaId: ultima, nombreRama: '' } })),
      { store: 'conversaciones', poner: { ...conv, id: nuevoId, titulo: nombre === 'Rama principal' ? conv.titulo : nombre, creada: Date.now(), actualizada: Date.now(), fijada: false, hojaActivaId: ultima, borrador: '', posicion: null, ramas: 1 } }
    ]);
    cerrarTodas();
    await activarChat(nuevoId);
    mostrarAviso('Rama separada en un chat nuevo');
  }

  async function eliminarDesde(raizId) {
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
    await activarHoja(convId, ids.has(antes) ? (vecino ? hojaDebajoDe(idx, vecino) : raiz.padreId ?? null) : antes);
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

  /* ==================== ACCIONES DEL MENSAJE ==================== */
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
    $('#acc-msg-escuchar .fila-titulo').textContent = globalThis.speechSynthesis?.speaking ? 'Detener lectura' : 'Escuchar';
    abrirCapa('capa-acciones-msg', disparador);
  }
  const alElegir = (id, fn) => $(id).addEventListener('click', () => { cerrarCapa(); fn(estado.msgMenuId); });
  alElegir('#acc-msg-copiar', async (id) => { const m = await dbGet('mensajes', id); if (m) await copiar(m.contenido, 'Mensaje copiado'); });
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
    if (t) { t.focus({ preventScroll: true }); t.setSelectionRange(t.value.length, t.value.length); t.scrollIntoView({ block: 'nearest' }); }
  });
  alElegir('#acc-msg-regenerar', (id) => regenerar(id));
  alElegir('#acc-msg-regenerar-otro', (id) => { if (!ocupado()) abrirModelos('regenerar', { msgId: id }); });
  alElegir('#acc-msg-escuchar', async (id) => {
    if (globalThis.speechSynthesis?.speaking) return callar();
    const m = await dbGet('mensajes', id);
    if (m) leer(m.contenido);
  });
  alElegir('#acc-msg-eliminar', (id) => eliminarDesde(id));

  /* ==================== ADJUNTOS Y VOZ ==================== */
  function renderAdjuntos() {
    const cont = $('#adjuntos-pendientes');
    cont.classList.toggle('oculto', !estado.adjuntos.length);
    cont.innerHTML = estado.adjuntos.map((a) => `
      <span class="chip-pendiente"><span class="chip-nombre">${esc(a.nombre)}</span>
      <button data-quitar-adj="${esc(a.id)}" aria-label="Quitar ${esc(a.nombre)}">${ico('<path d="M7 7l10 10M17 7L7 17"/>', 16)}</button></span>`).join('');
    actualizarBotones();
  }
  $('#adjuntos-pendientes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-quitar-adj]');
    if (!b) return;
    estado.adjuntos = estado.adjuntos.filter((a) => a.id !== b.dataset.quitarAdj);
    renderAdjuntos();
  });

  async function procesarArchivos(entrada) {
    const archivos = Array.from(entrada.files);
    entrada.value = ''; // permite volver a elegir el mismo archivo
    if (!archivos.length) return;
    cerrarCapa();
    for (const f of archivos) {
      const ext = f.name.split('.').pop().toLowerCase();
      try {
        const comun = { id: uid(), nombre: f.name.slice(0, 120) };
        if (f.type.startsWith('image/')) {
          const dataUrl = await reducirImagen(f, 1600);
          estado.adjuntos.push({ ...comun, tipo: 'image/jpeg', tamano: Math.round(dataUrl.length * 0.75), dataUrl });
        } else if (f.type === 'application/pdf' || ext === 'pdf') {
          if (f.size > MAX_PDF) throw new Error('supera los 15 MB');
          const dataUrl = (await leerDataUrl(f)).replace(/^data:[^;,]*/, 'data:application/pdf');
          estado.adjuntos.push({ ...comun, tipo: 'application/pdf', tamano: f.size, dataUrl });
        } else {
          if (f.size > MAX_TEXTO) throw new Error('supera 1 MB de texto');
          const textoPlano = await f.text();
          if (textoPlano.includes('\u0000')) throw new Error('no es un archivo de texto');
          estado.adjuntos.push({ ...comun, tipo: 'text/plain', tamano: f.size, textoPlano });
        }
      } catch (err) {
        mostrarAviso(`No se adjuntó ${f.name}: ${err.message}.`, { error: true });
      }
    }
    renderAdjuntos();
  }
  const leerDataUrl = (f) => new Promise((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => mal(new Error('no se pudo leer'));
    r.readAsDataURL(f);
  });
  // Volver a dibujar la imagen también le quita los metadatos, como la ubicación.
  function reducirImagen(f, lado) {
    return new Promise((ok, mal) => {
      const img = new Image(), url = URL.createObjectURL(f);
      img.onload = () => {
        const k = Math.min(1, lado / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * k));
        c.height = Math.max(1, Math.round(img.height * k));
        const x = c.getContext('2d');
        x.fillStyle = '#fff';
        x.fillRect(0, 0, c.width, c.height);
        x.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        ok(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => { URL.revokeObjectURL(url); mal(new Error('el formato de imagen no es compatible')); };
      img.src = url;
    });
  }

  function callar() { globalThis.speechSynthesis?.cancel(); }
  function leer(texto) {
    if (!globalThis.speechSynthesis) return mostrarAviso('Este navegador no puede leer en voz alta.');
    callar();
    // En partes cortas: algunos motores cortan los textos largos.
    for (const parte of textoParaVoz(texto).match(/[^.!?\n]{1,220}(?:[.!?\n]+|\s|$)|\S{1,220}/g) || []) {
      const u = new SpeechSynthesisUtterance(parte);
      u.lang = 'es-AR';
      speechSynthesis.speak(u);
    }
    mostrarAviso('Leyendo en voz alta', { accion: 'Detener', alTocar: callar });
  }
  const ERROR_DICTADO = {
    'not-allowed': 'Falta el permiso del micrófono. Activalo en los permisos del sitio.', 'service-not-allowed': 'El dictado no está permitido en esta vista.',
    'no-speech': 'No se escuchó nada.', 'audio-capture': 'No se encontró un micrófono.', network: 'El dictado necesita conexión.'
  };
  function dictar() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR || VISTA_PREVIA) return mostrarAviso(VISTA_PREVIA ? 'El dictado no funciona en esta vista previa.' : 'Este navegador no admite dictado.');
    if (estado.dictando) return estado.reconocimiento?.stop();
    const rec = new SR();
    const marcar = (si) => {
      estado.dictando = si;
      $('#btn-dictar').classList.toggle('dictando', si);
      $('#btn-dictar').setAttribute('aria-label', si ? 'Terminar dictado' : 'Dictar');
    };
    rec.lang = 'es-AR';
    rec.onstart = () => { marcar(true); mostrarAviso('Escuchando…'); };
    rec.onresult = (e) => {
      const t = Array.from(e.results, (r) => r[0].transcript).join(' ').trim();
      if (!t) return;
      campo.value = (campo.value ? campo.value.trimEnd() + ' ' : '') + t;
      alEscribir();
    };
    rec.onerror = (e) => { if (e.error !== 'aborted') mostrarAviso(ERROR_DICTADO[e.error] || 'No se pudo dictar.', { error: true }); };
    rec.onend = () => marcar(false);
    estado.reconocimiento = rec;
    try { rec.start(); } catch { mostrarAviso('No se pudo iniciar el dictado.', { error: true }); }
  }

  /* ==================== CLAVE ==================== */
  // Solo se guarda después de que OpenRouter la acepta.
  async function probarClave(entrada, salida) {
    const nueva = entrada.value.trim();
    const clave = nueva || estado.clave;
    const decir = (t, error = false) => { salida.textContent = t; if (error) mostrarAviso(t, { error: true }); return false; };
    if (!clave) return decir('Escribí una clave primero.');
    if (!/^sk-or-[\w-]{10,300}$/.test(clave)) return decir('Esa clave no parece de OpenRouter: empiezan con sk-or-. No se envió.', true);
    decir('Probando clave…');
    let d;
    try {
      const res = await fetch(`${API}/key`, { headers: { Authorization: 'Bearer ' + clave }, signal: AbortSignal.timeout(20000) });
      if (res.status === 401 || res.status === 403) return decir('La clave no es válida o fue eliminada.', true);
      if (!res.ok) return decir('OpenRouter no pudo comprobar la clave. Probá en unos minutos.', true);
      d = (await res.json()).data || {};
    } catch {
      return decir(textoSinRed(), true);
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
  async function ofrecerBorrarDemo() {
    const demos = (await dbTodos('conversaciones')).filter((c) => c.demo);
    if (!demos.length) return;
    const r = await abrirDialogo({
      titulo: '¿Eliminar los chats de la demo?', desc: `Hay ${plural(demos.length, 'chat', 'chats')} con respuestas simuladas.`, aceptar: 'Eliminar', cancelar: 'Conservar'
    });
    if (!r) return;
    const ids = new Set(demos.map((c) => c.id));
    const mensajes = (await dbTodos('mensajes')).filter((m) => ids.has(m.conversacionId));
    const gastos = (await dbTodos('gastos')).filter((g) => g.demo);
    ids.forEach(detenerChat);
    await dbLote([
      ...demos.map((c) => ({ store: 'conversaciones', borrar: c.id })), ...mensajes.map((m) => ({ store: 'mensajes', borrar: m.id })),
      ...gastos.map((g) => ({ store: 'gastos', borrar: g.id }))
    ]);
    limpiarAdjuntosLuego();
    if (ids.has(estado.chatId)) { cancelarBorrador(); estado.chatId = null; await activarChat((await dbTodos('conversaciones'))[0]?.id || null); }
  }
  async function renderClave() {
    const cargada = Boolean(estado.clave);
    $('#input-clave-ajustes').value = '';
    $('#input-clave-ajustes').placeholder = cargada ? `Cargada, termina en ${estado.clave.slice(-4)}` : 'sk-or-v1-...';
    $('#btn-borrar-clave').classList.toggle('oculto', !cargada);
    $('#clave-info-limite').textContent = '';
    $('#gasto-titulo').textContent = cargada ? 'Gasto del mes' : 'Gasto simulado del mes';
    const mes = new Date(); mes.setDate(1); mes.setHours(0, 0, 0, 0);
    const gastos = (await dbTodos('gastos')).filter((g) => g.fecha >= mes.getTime() && Boolean(g.demo) !== cargada);
    $('#gasto-mes-total').textContent = formatoCosto(gastos.reduce((s, g) => s + g.costo, 0));
    const titulos = new Map((await dbTodos('conversaciones')).map((c) => [c.id, c.titulo]));
    const tabla = (campoId, nombre) => {
      const suma = new Map();
      for (const g of gastos) suma.set(g[campoId], (suma.get(g[campoId]) || 0) + g.costo);
      return suma.size
        ? [...suma].sort((a, b) => b[1] - a[1]).map(([id, c]) => `<div class="dato-par"><span>${esc(nombre(id))}</span><strong class="num">${esc(formatoCosto(c))}</strong></div>`).join('')
        : '<p class="ayuda">Sin gastos este mes.</p>';
    };
    $('#gasto-por-modelo').innerHTML = tabla('modeloId', nombreModelo);
    $('#gasto-por-chat').innerHTML = tabla('conversacionId', (id) => titulos.get(id) || 'Chat eliminado');
  }
  async function abrirClave(disparador) { await renderClave(); abrirCapa('capa-clave', disparador); }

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
    $('#clave-info-limite').textContent = 'Clave borrada de este teléfono. Para anularla, eliminala también en openrouter.ai/settings/keys.';
    await renderAjustes();
    await renderChat();
  });

  /* ==================== AJUSTES E INSTRUCCIONES ==================== */
  async function renderAjustes() {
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
  function aplicarTema(tema) {
    estado.tema = ['claro', 'oscuro'].includes(tema) ? tema : 'sistema';
    const r = document.documentElement;
    estado.tema === 'sistema' ? r.removeAttribute('data-tema') : r.setAttribute('data-tema', estado.tema);
    $$('meta[name="theme-color"]').forEach((m) => {
      const oscuro = estado.tema === 'oscuro' || (estado.tema === 'sistema' && m.media.includes('dark'));
      m.content = oscuro ? '#0E1214' : '#FFFFFF';
    });
  }
  async function renderInstrucciones() {
    const insts = await dbTodos('instrucciones');
    const conv = await dbGet('conversaciones', estado.chatId);
    $('#lista-instrucciones').innerHTML = insts.length ? insts.map((i) => {
      const activa = conv?.instruccionId === i.id;
      return `
        <div class="fila ${activa ? 'elegida' : ''}">
          <button class="fila-texto" data-usar-inst="${esc(i.id)}" aria-pressed="${activa}">
            <span class="fila-titulo">${esc(i.nombre)}${i.inicial ? ' · Inicial' : ''}</span><span class="fila-detalle">${esc(i.texto)}</span>
          </button>
          <button class="btn-icono" data-menu-inst="${esc(i.id)}" aria-label="Acciones de ${esc(i.nombre)}">${ico(ICO_MAS_V)}</button>
        </div>`;
    }).join('') : '<p class="ayuda">Todavía no creaste instrucciones.</p>';
  }
  async function editarInstruccion(i = null) {
    const r = await abrirDialogo({
      titulo: i ? 'Editar instrucción' : 'Nueva instrucción',
      nombre: { etiqueta: 'Nombre', valor: i?.nombre, ejemplo: 'Ej.: Conciso' },
      texto: { etiqueta: 'Texto', valor: i?.texto, ejemplo: 'Ej.: Respondé en pocas líneas y con ejemplos.' }
    });
    if (!r) return;
    await dbPoner('instrucciones', { inicial: false, ...i, id: i?.id || uid(), nombre: r.nombre.slice(0, 80), texto: r.texto });
    await renderInstrucciones();
  }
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
    const inst = menu && await dbGet('instrucciones', menu.dataset.menuInst);
    if (!inst) return;
    abrirMenu(inst.nombre, [
      { texto: inst.inicial ? 'Dejar de usar en chats nuevos' : 'Usar en chats nuevos', accion: async () => {
        const todas = await dbTodos('instrucciones');
        await dbLote(todas.map((i) => ({ store: 'instrucciones', poner: { ...i, inicial: i.id === inst.id && !inst.inicial } })));
        await renderInstrucciones();
      } },
      { texto: 'Editar', accion: () => editarInstruccion(inst) },
      { texto: 'Eliminar', peligro: true, accion: async () => {
        await dbBorrar('instrucciones', inst.id);
        await renderInstrucciones();
        mostrarAviso('Instrucción eliminada', { accion: 'Deshacer', alTocar: async () => { await dbPoner('instrucciones', inst); await renderInstrucciones(); } });
      } }
    ], menu);
  });

  /* ==================== COPIA DE SEGURIDAD ==================== */
  async function renderDatos() {
    let espacio = estado.usandoMemoria ? 'Solo memoria' : 'No disponible', protegido = 'No disponible';
    try {
      if (!estado.usandoMemoria && navigator.storage?.estimate) espacio = decimal(((await navigator.storage.estimate()).usage || 0) / 1048576, 1) + ' MB';
      if (navigator.storage?.persisted) protegido = (await navigator.storage.persisted()) ? 'Sí' : 'No';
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
  async function guardarArchivo(obj, nombre) {
    const datos = JSON.stringify(obj);
    if (VISTA_PREVIA) {
      try {
        const descargas = await Promise.race([globalThis.claude?.use?.('downloads'), esperar(8000)]);
        if (descargas) { await descargas.save({ filename: nombre, data: datos }); return true; }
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
  function normalizarCopia(data) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.conversaciones) || !Array.isArray(data.mensajes)) throw new Error('forma');
    const okId = (v) => typeof v === 'string' && /^[\w-]{1,64}$/.test(v);
    const id = (v) => (okId(v) ? v : null);
    const txt = (v, max = 2e6) => (typeof v === 'string' ? v.slice(0, max) : '');
    const num = (v, def = 0) => (Number.isFinite(v) && v >= 0 ? v : def);
    const lista = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
    const fecha = (v) => Math.min(num(v, Date.now()), Date.now());

    const adjuntos = lista(data.adjuntos).filter((a) => okId(a.id)).map((a) => {
      const comun = { id: a.id, nombre: txt(a.nombre, 120) || 'Adjunto', tamano: num(a.tamano) };
      const m = /^data:(image\/(?:jpeg|png|webp|gif)|application\/pdf);base64,/.exec(txt(a.dataUrl, 60));
      if (m && /^[A-Za-z0-9+/=]*$/.test(a.dataUrl.slice(m[0].length))) return { ...comun, tipo: m[1], dataUrl: a.dataUrl };
      return typeof a.textoPlano === 'string' ? { ...comun, tipo: 'text/plain', textoPlano: txt(a.textoPlano) } : null;
    }).filter(Boolean);

    const convIds = new Set(data.conversaciones.map((c) => id(c?.id)).filter(Boolean));
    let mensajes = lista(data.mensajes).filter((m) => okId(m.id) && convIds.has(m.conversacionId) && ['user', 'assistant'].includes(m.rol)).map((m) => ({
      id: m.id, conversacionId: m.conversacionId, padreId: id(m.padreId), rol: m.rol, contenido: txt(m.contenido), razonamiento: txt(m.razonamiento),
      modeloId: txt(m.modeloId, 200), estado: ['completo', 'cortado', 'error'].includes(m.estado) ? m.estado : 'cortado',
      error: m.error && typeof m.error === 'object' ? { texto: txt(m.error.texto, 400), accion: Object.hasOwn(BOTON_ERROR, m.error.accion) ? m.error.accion : '' } : null,
      nota: txt(m.nota, 80), adjuntoIds: Array.isArray(m.adjuntoIds) ? m.adjuntoIds.filter(okId) : [],
      citas: lista(m.citas).filter((c) => typeof c.url === 'string' && /^https?:\/\//.test(c.url)).map((c) => ({ url: c.url.slice(0, 2000), titulo: txt(c.titulo, 200) })),
      tokensEntrada: num(m.tokensEntrada), tokensSalida: num(m.tokensSalida), costo: num(m.costo), creado: num(m.creado, Date.now()),
      ultimaHojaId: id(m.ultimaHojaId), nombreRama: txt(m.nombreRama, 40), demo: m.demo === true
    }));
    // Un padre inexistente, de otro chat o en círculo dejaría mensajes inalcanzables.
    const porId = new Map(mensajes.map((m) => [m.id, m]));
    for (const m of mensajes) if (m.padreId && porId.get(m.padreId)?.conversacionId !== m.conversacionId) m.padreId = null;
    for (const m of mensajes) {
      const vistos = new Set([m.id]);
      for (let p = porId.get(m.padreId); p; p = porId.get(p.padreId)) { if (vistos.has(p.id)) { m.padreId = null; break; } vistos.add(p.id); }
    }
    mensajes = [...porId.values()];

    const porChat = new Map();
    for (const m of mensajes) porChat.has(m.conversacionId) ? porChat.get(m.conversacionId).push(m) : porChat.set(m.conversacionId, [m]);
    const conversaciones = lista(data.conversaciones).filter((c) => okId(c.id)).map((c) => {
      const propios = porChat.get(c.id) || [];
      const hojas = hojasDe(indexar(propios));
      const activa = propios.some((m) => m.id === c.hojaActivaId) ? c.hojaActivaId : hojas.at(-1)?.hoja.id || null;
      return {
        id: c.id, titulo: txt(c.titulo, 120) || 'Chat importado', creada: fecha(c.creada), actualizada: fecha(c.actualizada), fijada: c.fijada === true, hojaActivaId: activa,
        modeloId: txt(c.modeloId, 200), instruccionId: id(c.instruccionId), buscarWeb: false, borrador: txt(c.borrador, 1e5), posicion: null, ramas: hojas.length, demo: c.demo === true
      };
    });
    const instrucciones = lista(data.instrucciones).filter((i) => okId(i.id) && txt(i.texto)).map((i) => ({ id: i.id, nombre: txt(i.nombre, 80) || 'Instrucción', texto: txt(i.texto, 1e5), inicial: false }));
    const gastos = lista(data.gastos).filter((g) => okId(g.id) && num(g.costo) > 0).map((g) => ({ id: g.id, fecha: fecha(g.fecha), modeloId: txt(g.modeloId, 200), conversacionId: id(g.conversacionId), costo: g.costo, demo: g.demo === true }));
    return { conversaciones, mensajes, adjuntos, instrucciones, gastos };
  }

  async function restaurar(archivo) {
    if (archivo.size > MAX_COPIA) return mostrarAviso('La copia supera los 200 MB.', { error: true });
    let copia;
    try { copia = normalizarCopia(JSON.parse(await archivo.text())); } catch { return mostrarAviso('El archivo no es una copia válida de Rama.', { error: true }); }
    const ops = [], gana = new Set();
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
      if (previo ? gana.has(m.conversacionId) && previo.conversacionId === m.conversacionId : true) ops.push({ store: 'mensajes', poner: m });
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

  $('#btn-exportar-todo').addEventListener('click', async () => {
    const copia = { version: 1, exportada: Date.now() };
    for (const s of ALMACENES) copia[s] = await dbTodos(s);
    const hoy = new Date();
    const dia = [hoy.getFullYear(), hoy.getMonth() + 1, hoy.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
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
      titulo: 'Borrar todo', desc: 'Se eliminan los chats, ramas, adjuntos, instrucciones y gastos de este teléfono. No se puede deshacer. La clave se borra aparte, en Clave y gasto.',
      nombre: { etiqueta: 'Escribí BORRAR para confirmar' }, exige: 'BORRAR', aceptar: 'Borrar todo', peligro: true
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

  /* ==================== CAMPO DE ESCRITURA ==================== */
  function ajustarAltura() {
    campo.style.height = 'auto';
    campo.style.height = Math.min(166, campo.scrollHeight) + 'px';
  }
  function actualizarBotones() {
    const respondiendo = estado.streams.has(estado.chatId);
    const hay = campo.value.trim() !== '' || estado.adjuntos.length > 0;
    $('#btn-detener').classList.toggle('oculto', !respondiendo);
    $('#btn-enviar').classList.toggle('oculto', respondiendo || !hay);
    $('#btn-dictar').classList.toggle('oculto', respondiendo || hay);
  }
  const borrador = { timer: null, chatId: null };
  function cancelarBorrador() { clearTimeout(borrador.timer); borrador.timer = null; }
  async function volcarBorrador() {
    if (!borrador.timer) return;
    cancelarBorrador();
    const texto = campo.value;
    if (borrador.chatId) await dbActualizar('conversaciones', borrador.chatId, (c) => { c.borrador = texto; });
    else await setAjuste('borradorSuelto', texto);
  }
  function alEscribir() {
    ajustarAltura();
    actualizarBotones();
    cancelarBorrador();
    borrador.chatId = estado.chatId;
    borrador.timer = setTimeout(volcarBorrador, 300);
  }
  campo.addEventListener('input', alEscribir);
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); enviar(); }
  });
  $('#btn-enviar').addEventListener('click', enviar);
  $('#btn-dictar').addEventListener('click', dictar);
  $('#btn-detener').addEventListener('click', () => detenerChat(estado.chatId));
  $('#btn-cancelar-rama').addEventListener('click', async () => { estado.ramaDesde = null; await renderChat(); });

  /* ==================== BOTONES DE NAVEGACIÓN ==================== */
  const alTocar = (id, fn) => $(id).addEventListener('click', (e) => fn(e.currentTarget));
  alTocar('#btn-abrir-chats', async (b) => { $('#buscar-chats').value = ''; await renderChats(); abrirCapa('capa-chats', b); });
  alTocar('#btn-abrir-modelos', (b) => abrirModelos('chat', { disparador: b }));
  alTocar('#btn-abrir-ramas', (b) => abrirRamas(b));
  alTocar('#btn-abrir-adjuntar', (b) => abrirCapa('capa-adjuntar', b));
  alTocar('#btn-abrir-ajustes', async (b) => { await renderAjustes(); abrirCapa('capa-ajustes', b); });
  alTocar('#btn-chat-nuevo', async () => { cerrarCapa(); await chatNuevo(); });
  alTocar('#btn-demo-clave', (b) => abrirClave(b));
  alTocar('#aj-clave-gasto', (b) => abrirClave(b));
  alTocar('#aj-instrucciones', async (b) => { await renderInstrucciones(); abrirCapa('capa-instrucciones', b); });
  alTocar('#aj-modelo-inicial', (b) => abrirModelos('inicial', { disparador: b }));
  alTocar('#aj-datos', async (b) => { await renderDatos(); abrirCapa('capa-datos', b); });
  $('#buscar-chats').addEventListener('input', renderChats);
  for (const x of ['camara', 'fotos', 'archivo']) {
    alTocar('#adj-' + x, () => $('#input-' + x).click());
    $('#input-' + x).addEventListener('change', (e) => procesarArchivos(e.target));
  }
  $('#chk-buscar-web').addEventListener('change', async (e) => {
    const valor = e.target.checked;
    const conv = await asegurarChat();
    await dbActualizar('conversaciones', conv.id, (c) => { c.buscarWeb = valor; });
  });
  $('#filtros-tema').addEventListener('click', async (e) => {
    const f = e.target.closest('.filtro');
    if (!f) return;
    aplicarTema(f.dataset.tema);
    await setAjuste('tema', estado.tema);
    await renderAjustes();
  });
  $('#chk-voz-auto').addEventListener('change', async (e) => { estado.vozAuto = e.target.checked; await setAjuste('vozAuto', estado.vozAuto); });

  /* ==================== BIENVENIDA Y DEMO ==================== */
  async function sembrarDemo() {
    if (await getAjuste('demoSembrada', false)) return;
    const ahora = Date.now(), HORA = 3600000, DIA = 24 * HORA;
    const [g, p] = ['nvidia/nemotron-3.5-super-vl:free', 'minimax/minimax-m4'];
    const inst = { id: uid(), nombre: 'Directo y claro', texto: 'Respondé en español rioplatense, de forma clara y concisa.', inicial: true };
    const ops = [{ store: 'instrucciones', poner: inst }];
    const chat = (titulo, hace, modeloId, extra, mensajes) => {
      const convId = uid(), ids = {};
      let hoja = null;
      const lista = mensajes.map(([clave, padre, rol, contenido, datos = {}], i) => {
        ids[clave] = uid();
        const m = mensajeNuevo(convId, ids[padre] ?? null, rol, { contenido, creado: ahora - hace + i * 60000, demo: rol === 'assistant', ...datos });
        m.id = ids[clave];
        hoja = m.id;
        return m;
      });
      const idx = indexar(lista);
      for (const m of caminoHasta(idx, hoja)) m.ultimaHojaId = hoja;
      ops.push(...lista.map((m) => ({ store: 'mensajes', poner: m })));
      ops.push({ store: 'conversaciones', poner: { id: convId, titulo, creada: ahora - hace, actualizada: ahora - hace, fijada: false, hojaActivaId: hoja, modeloId, instruccionId: null, buscarWeb: false, borrador: '', posicion: null, ramas: hojasDe(idx).length, demo: true, ...extra } });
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
    ops.push({ store: 'gastos', poner: { id: uid(), fecha: ahora, modeloId: p, conversacionId: c1, costo: 0.00015, demo: true } });
    ops.push({ store: 'ajustes', poner: { clave: 'demoSembrada', valor: true } });
    await dbLote(ops);
    await activarChat(c1);
  }
  async function entrarEnDemo() {
    await setAjuste('bienvenidaVista', true);
    $('#franja-demo').classList.remove('oculto');
    await sembrarDemo();
  }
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

  /* ==================== RED Y SEGUNDO PLANO ==================== */
  const estadoRed = () => $('#franja-offline').classList.toggle('oculto', navigator.onLine);
  window.addEventListener('online', estadoRed);
  window.addEventListener('offline', estadoRed);
  const alOcultar = () => {
    if (document.visibilityState !== 'hidden') return;
    volcarBorrador();
    if (guardaPosicion) guardarPosicion();
  };
  document.addEventListener('visibilitychange', alOcultar);
  window.addEventListener('pagehide', () => { volcarBorrador(); if (guardaPosicion) guardarPosicion(); });
  window.addEventListener('unhandledrejection', () => mostrarAviso('Algo no salió bien. Si se repite, recargá la app.', { error: true }));

  /* ==================== INICIO ==================== */
  async function iniciar() {
    for (const el of CAPAS) { el.tabIndex = -1; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); }
    sincronizarCapas();
    if (VISTA_PREVIA) {
      $('#bienvenida-con-clave').classList.add('oculto');
      $('#bienvenida-sin-clave').classList.remove('oculto');
      $('#btn-bienvenida-demo').className = 'btn-primario';
      $('#btn-demo-clave').classList.add('oculto');
      $('#bloque-clave').classList.add('oculto');
    }
    // Una recarga con capas abiertas deja entradas de más en el historial.
    if (history.state?.n > 0) encolar(() => new Promise((ok) => { nav.espera = () => { nav.espera = null; ok(); }; setTimeout(() => nav.espera?.(), 500); history.go(-history.state.n); }));

    await iniciarDB();
    await migrar();
    aplicarTema(await getAjuste('tema', 'sistema'));
    estado.clave = await getAjuste('clave', '');
    estado.favoritos = await getAjuste('favoritos', []);
    estado.modeloInicial = await getAjuste('modeloInicial', '');
    estado.vozAuto = await getAjuste('vozAuto', false);
    // Respuestas que quedaron a medias al cerrarse la app.
    for (const id of await getAjuste('enCurso', [])) await dbActualizar('mensajes', id, (m) => { if (m.estado === 'escribiendo') m.estado = 'cortado'; });
    await setAjuste('enCurso', []);
    $('#franja-demo').classList.toggle('oculto', !esDemo());
    estadoRed();

    const convs = (await dbTodos('conversaciones')).sort((a, b) => b.actualizada - a.actualizada);
    const ultimo = await getAjuste('ultimoChatId', null);
    const id = convs.some((c) => c.id === ultimo) ? ultimo : convs[0]?.id || null;
    if (esDemo()) await cargarModelos();
    await activarChat(id);
    if (!id) { campo.value = await getAjuste('borradorSuelto', ''); ajustarAltura(); actualizarBotones(); }

    if (esDemo() && !(await getAjuste('bienvenidaVista', false))) {
      abrirCapa('capa-bienvenida', null, (r) => { if (r !== 'con-clave') entrarEnDemo(); });
    }
    if (!esDemo()) {
      if (!(await cargarModelos())) mostrarAviso('No se pudo cargar la lista de modelos.', { accion: 'Reintentar', alTocar: async () => { await cargarModelos(true); await renderChat(); } });
      await renderChat();
    }
    setTimeout(() => limpiarAdjuntos().catch(() => {}), 5000);
    if (!VISTA_PREVIA && 'serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  iniciar().catch(() => {
    zona.innerHTML = '<div class="estado-vacio"><h2>No se pudo abrir Rama</h2><p>Tus chats no se borraron. Cerrá la app y volvé a abrirla.</p></div>';
  });
})();
