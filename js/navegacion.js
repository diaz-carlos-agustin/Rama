import { $, $$, estado } from './base.js';

/* Las capas se muestran al instante. Los cambios del historial van en una cola,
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

export function iniciarNavegacion() {
  for (const el of CAPAS) {
    el.tabIndex = -1;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
  }
  sincronizarCapas();

  window.addEventListener('popstate', () => {
    if (nav.espera) nav.espera(); // lo pidió la app
    else quitarCapa();            // lo pidió la persona con Atrás
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && estado.pila.length) {
      e.preventDefault();
      cerrarCapa();
    }
  });
  $('#capa-fondo').addEventListener('click', () => cerrarCapa());
  $$('.btn-cerrar-capa').forEach((b) => b.addEventListener('click', () => cerrarCapa()));

  // Una recarga con capas abiertas deja entradas de más en el historial.
  if (history.state?.n > 0) {
    const pasos = history.state.n;
    encolar(() => new Promise((resolve) => {
      const fin = () => {
        clearTimeout(t);
        nav.espera = null;
        resolve();
      };
      const t = setTimeout(fin, 500);
      nav.espera = fin;
      history.go(-pasos);
    }));
  }
}

export function abrirCapa(id, disparador = null, alCerrar = null) {
  if (estado.pila.some((c) => c.id === id)) return;
  const el = $('#' + id);
  estado.pila.push({ id, disparador: disparador || document.activeElement, alCerrar });
  el.classList.add('abierta');
  sincronizarCapas();
  el.focus({ preventScroll: true });
  encolar(() => {
    try {
      history.pushState({ capa: id, n: (history.state?.n || 0) + 1 }, '');
    } catch { /* vista sin historial */ }
  });
}

export function quitarCapa(resultado) {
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
    const fin = () => {
      clearTimeout(t);
      nav.espera = null;
      resolve();
    };
    const t = setTimeout(fin, 500);
    nav.espera = fin;
    history.back();
  });
}

export function cerrarCapa(resultado) {
  if (quitarCapa(resultado)) encolar(retroceder);
}

export function cerrarTodas() {
  while (estado.pila.length) cerrarCapa();
}

// Devuelve { nombre, texto } o null si se canceló, con cualquier forma de cerrar.
export function abrirDialogo({
  titulo,
  desc = '',
  nombre = null,
  texto = null,
  aceptar = 'Guardar',
  cancelar = 'Cancelar',
  peligro = false,
  exige = ''
}) {
  return new Promise((resolve) => {
    const inp = $('#dialogo-input');
    const txt = $('#dialogo-textarea');
    const ok = $('#dialogo-aceptar');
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
    const valido = () =>
      (!nombre || (exige ? inp.value.trim() === exige : inp.value.trim())) &&
      (!texto || txt.value.trim());
    const revisar = () => { ok.disabled = !valido(); };
    inp.oninput = revisar;
    txt.oninput = revisar;
    ok.onclick = () => {
      if (valido()) cerrarCapa({ nombre: inp.value.trim(), texto: txt.value.trim() });
    };
    inp.onkeydown = (e) => {
      if (e.key === 'Enter' && !texto) {
        e.preventDefault();
        ok.click();
      }
    };
    $('#dialogo-cancelar').onclick = () => cerrarCapa();
    revisar();
    abrirCapa('capa-dialogo', null, (r) => resolve(r ?? null));
    (nombre ? inp : texto ? txt : $('#dialogo-cancelar')).focus();
  });
}

export function abrirMenu(titulo, items, disparador) {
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
    b.addEventListener('click', () => {
      cerrarCapa();
      it.accion();
    });
    lista.append(b);
  }
  abrirCapa('capa-menu', disparador);
}
