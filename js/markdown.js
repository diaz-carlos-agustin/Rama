import { esc } from './base.js';

/* Todo el texto se escapa. Solo se generan las etiquetas de este módulo
   y los enlaces aceptan únicamente http y https. Las imágenes remotas no se cargan. */
export const enlace = (url, texto) =>
  `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(texto)}</a>`;

export function enLinea(crudo) {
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
  for (let i = 0; i < 3 && t.includes('\uE000'); i++) {
    t = t.replace(/\uE000(\d+)\uE001/g, (_, n) => guardado[Number(n)] ?? '');
  }
  return t;
}

const RE_CERCA = /^\s*(```+|~~~+)\s*([\w+#.-]*)/;
const RE_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const RE_LINEA = /^\s*([-*_])(?:\s*\1){2,}\s*$/;
const esSeparadorTabla = (l) =>
  l !== undefined && l.length < 2000 && l.includes('-') && l.includes('|') && /^[\s|:-]+$/.test(l);
const celdas = (l) =>
  l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
const sangria = (l) => l.length - l.trimStart().length;

export function bloques(lineas, nivel = 0) {
  let out = '';
  let i = 0;
  const iniciaBloque = (l, sig) =>
    RE_CERCA.test(l) ||
    RE_ITEM.test(l) ||
    RE_LINEA.test(l) ||
    /^#{1,6}\s/.test(l) ||
    /^\s*>/.test(l) ||
    (l.includes('|') && esSeparadorTabla(sig));

  while (i < lineas.length) {
    const l = lineas[i];
    if (!l.trim()) {
      i++;
      continue;
    }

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
      i++;
      continue;
    }

    if (RE_LINEA.test(l)) {
      out += '<hr>';
      i++;
      continue;
    }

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
      const base = item[1].length;
      const ordenada = /\d/.test(item[2]);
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
              if (otro && otro[1].length >= base) {
                i++;
                continue;
              }
              break;
            }
            dentro.push('');
            i++;
            continue;
          }
          if (sangria(s) <= base) break;
          dentro.push(s);
          i++;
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
    while (i < lineas.length && lineas[i].trim() && !iniciaBloque(lineas[i], lineas[i + 1])) {
      parrafo.push(lineas[i++]);
    }
    out += `<p>${parrafo.map((x) => enLinea(x.trim())).join('<br>')}</p>`;
  }
  return out;
}

export const markdown = (texto) => bloques(String(texto ?? '').replace(/\r\n?/g, '\n').split('\n'));

export const textoParaVoz = (t) =>
  String(t ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' Bloque de código. ')
    .replace(/!?\[([^\]\n]+)\]\([^)\s]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'enlace')
    .replace(/[*_`#>|~]/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
