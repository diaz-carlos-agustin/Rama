# Rama

Chat web instalable para OpenRouter, con ramas en cada mensaje.

Funciona en el navegador y guarda todo en el teléfono: no tiene servidor propio. Incluye un modo demo que no necesita clave.

## Instalar en Android

1. Abrí la dirección publicada en Chrome.
2. En el menú ⋮, tocá **Instalar app**.
3. Creá en openrouter.ai/settings/keys una clave exclusiva, con límite de gasto, y pegala en Rama.

## Archivos

| Archivo | Contenido |
| --- | --- |
| `index.html` | Estructura y política de seguridad |
| `estilos.css` | Estilos, claro y oscuro |
| `js/main.js` | Arranque y conexión entre módulos |
| `js/` (otros 13) | Un módulo por función: datos, árbol de ramas, conversación, modelos, OpenRouter, etc. |
| `sw.js` | Uso sin conexión; cambiar el nombre de `CACHE` en cada versión |
| `manifest.webmanifest`, `icono-*.png` | Instalación |
| `docs/auditoria.md` | Fallas corregidas, reglas del código y pruebas de aceptación |

## Seguridad

- La clave se guarda sin cifrar en el navegador y solo se envía a OpenRouter.
- Nunca subas a este repositorio una clave ni una copia exportada: es público.
