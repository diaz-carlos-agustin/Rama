import {
  MAX_PDF,
  MAX_TEXTO,
  VISTA_PREVIA,
  $,
  alTocar,
  detenerChat,
  esc,
  estado,
  ico,
  mostrarAviso,
  uid
} from './base.js';
import { textoParaVoz } from './markdown.js';
import { dbActualizar, setAjuste } from './db.js';
import { cerrarCapa } from './navegacion.js';

export const campo = $('#campo-texto');

let deps = {
  enviar: async () => {},
  asegurarChat: async () => null,
  renderChat: async () => {}
};

export function ajustarAltura() {
  campo.style.height = 'auto';
  campo.style.height = Math.min(166, campo.scrollHeight) + 'px';
}

export function actualizarBotones() {
  const respondiendo = estado.streams.has(estado.chatId);
  const hay = campo.value.trim() !== '' || estado.adjuntos.length > 0;
  $('#btn-detener').classList.toggle('oculto', !respondiendo);
  $('#btn-enviar').classList.toggle('oculto', respondiendo || !hay);
  $('#btn-dictar').classList.toggle('oculto', respondiendo || hay);
}

const borrador = { timer: null, chatId: null };

export function cancelarBorrador() {
  clearTimeout(borrador.timer);
  borrador.timer = null;
}

export async function volcarBorrador() {
  if (!borrador.timer) return;
  cancelarBorrador();
  const texto = campo.value;
  if (borrador.chatId) {
    await dbActualizar('conversaciones', borrador.chatId, (c) => { c.borrador = texto; });
  } else {
    await setAjuste('borradorSuelto', texto);
  }
}

function alEscribir() {
  ajustarAltura();
  actualizarBotones();
  cancelarBorrador();
  borrador.chatId = estado.chatId;
  borrador.timer = setTimeout(volcarBorrador, 300);
}

export function renderAdjuntos() {
  const cont = $('#adjuntos-pendientes');
  cont.classList.toggle('oculto', !estado.adjuntos.length);
  cont.innerHTML = estado.adjuntos.map((a) => `
    <span class="chip-pendiente"><span class="chip-nombre">${esc(a.nombre)}</span>
    <button data-quitar-adj="${esc(a.id)}" aria-label="Quitar ${esc(a.nombre)}">${ico('<path d="M7 7l10 10M17 7L7 17"/>', 16)}</button></span>`).join('');
  actualizarBotones();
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
    const img = new Image();
    const url = URL.createObjectURL(f);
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
    img.onerror = () => {
      URL.revokeObjectURL(url);
      mal(new Error('el formato de imagen no es compatible'));
    };
    img.src = url;
  });
}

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
        estado.adjuntos.push({
          ...comun,
          tipo: 'image/jpeg',
          tamano: Math.round(dataUrl.length * 0.75),
          dataUrl
        });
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

export function callar() {
  globalThis.speechSynthesis?.cancel();
}

export function leer(texto) {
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
  'not-allowed': 'Falta el permiso del micrófono. Activalo en los permisos del sitio.',
  'service-not-allowed': 'El dictado no está permitido en esta vista.',
  'no-speech': 'No se escuchó nada.',
  'audio-capture': 'No se encontró un micrófono.',
  network: 'El dictado necesita conexión.'
};

export function dictar() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || VISTA_PREVIA) {
    return mostrarAviso(
      VISTA_PREVIA ? 'El dictado no funciona en esta vista previa.' : 'Este navegador no admite dictado.'
    );
  }
  if (estado.dictando) return estado.reconocimiento?.stop();
  const rec = new SR();
  const marcar = (si) => {
    estado.dictando = si;
    $('#btn-dictar').classList.toggle('dictando', si);
    $('#btn-dictar').setAttribute('aria-label', si ? 'Terminar dictado' : 'Dictar');
  };
  rec.lang = 'es-AR';
  rec.onstart = () => {
    marcar(true);
    mostrarAviso('Escuchando…');
  };
  rec.onresult = (e) => {
    const t = Array.from(e.results, (r) => r[0].transcript).join(' ').trim();
    if (!t) return;
    campo.value = (campo.value ? campo.value.trimEnd() + ' ' : '') + t;
    alEscribir();
  };
  rec.onerror = (e) => {
    if (e.error !== 'aborted') {
      mostrarAviso(ERROR_DICTADO[e.error] || 'No se pudo dictar.', { error: true });
    }
  };
  rec.onend = () => marcar(false);
  estado.reconocimiento = rec;
  try {
    rec.start();
  } catch {
    mostrarAviso('No se pudo iniciar el dictado.', { error: true });
  }
}

export function iniciarEntrada(nuevasDeps) {
  deps = { ...deps, ...nuevasDeps };

  campo.addEventListener('input', alEscribir);
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) {
      e.preventDefault();
      deps.enviar();
    }
  });

  $('#btn-enviar').addEventListener('click', () => deps.enviar());
  $('#btn-dictar').addEventListener('click', dictar);
  $('#btn-detener').addEventListener('click', () => detenerChat(estado.chatId));
  $('#btn-cancelar-rama').addEventListener('click', async () => {
    estado.ramaDesde = null;
    await deps.renderChat();
  });

  $('#adjuntos-pendientes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-quitar-adj]');
    if (!b) return;
    estado.adjuntos = estado.adjuntos.filter((a) => a.id !== b.dataset.quitarAdj);
    renderAdjuntos();
  });

  for (const x of ['camara', 'fotos', 'archivo']) {
    alTocar('#adj-' + x, () => $('#input-' + x).click());
    $('#input-' + x).addEventListener('change', (e) => procesarArchivos(e.target));
  }

  $('#chk-buscar-web').addEventListener('change', async (e) => {
    const valor = e.target.checked;
    const conv = await deps.asegurarChat();
    await dbActualizar('conversaciones', conv.id, (c) => { c.buscarWeb = valor; });
  });
}
