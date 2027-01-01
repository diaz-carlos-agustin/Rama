# Rama: auditoría e instrucción de refactorización

31 dic 2026

La auditoría encontró 73 fallas en el prototipo de Rama y las 73 están corregidas en el código adjunto. Gemini tiene que partir de ese código y ordenarlo en módulos sin cambiar lo que hace.

## Instrucción para Gemini

Adjuntá este documento y el archivo `Rama-codigo-corregido.txt`, y pegá este texto:

```text
Sos un ingeniero frontend senior. Te doy dos archivos:
1. La auditoría de "Rama", una PWA de chat con OpenRouter: 73 fallas corregidas, reglas, arquitectura de destino y pruebas de aceptación.
2. Rama-codigo-corregido.txt: el código vigente, con cinco archivos separados por líneas "===== ARCHIVO".

Tu tarea es refactorizar ese código. Refactorizar significa ordenar sin cambiar el comportamiento, los textos ni el aspecto. No partas de tu versión anterior ni la uses como referencia: tiene las fallas que describe la auditoría.

FASE 1: ASIMILAR. Todavía no escribas código.
- Leé los dos archivos completos.
- Devolvé una tabla con las 12 reglas de la sección "Reglas que no se pueden romper": número, la regla con tus palabras y la función del código actual que la cumple.
- Si una regla te parece equivocada o no encontrás la función, decilo. No la cambies por tu cuenta.
- Terminá con "Fase 1 lista" y esperá mi confirmación.

FASE 2: REFACTORIZAR.
- Separá app.js en los módulos ES de la sección "Arquitectura de destino". Sin frameworks, sin dependencias, sin CDN y sin paso de compilación.
- Entregá un archivo por mensaje, completo y con su nombre. Nunca escribas "el resto queda igual" ni omitas partes. Si un archivo no entra en un mensaje, dividilo en dos módulos y avisá.
- Conservá los id del HTML, los nombres de la base rama_db, de sus almacenes y campos, y el formato de la copia de seguridad. Ya hay datos guardados con ellos.
- Eliminá código repetido y nombres confusos. No agregues funciones nuevas.
- Actualizá la lista de archivos de sw.js y cambiá el nombre de su caché.

FASE 3: VERIFICAR.
- Recorré las 73 correcciones por su código (S1, D1, N1...) e indicá en qué módulo y función quedó cada una.
- Recorré las pruebas de aceptación. Marcá solo "comprobado leyendo el código" o "hay que probarlo en el teléfono". No digas que ejecutaste algo si no lo ejecutaste.
- Listá todo cambio de comportamiento, aunque te parezca una mejora.

Los pendientes de la auditoría quedan fuera de esta tarea. Proponelos al final, sin programarlos.
```

## Resultado de la auditoría

De las 73 fallas, 2 son críticas, 15 altas, 35 medias y 21 bajas. Las dos críticas son la ejecución de código desde una copia manipulada (S1) y la mezcla de mensajes entre chats (D1).

El 31 de diciembre de 2026 se ejecutaron 43 comprobaciones en las dos versiones. El original falló en 42 y la versión corregida pasó las 43. La restante era una sospecha descartada: cambiar de modelo no movía la lectura en ninguna de las dos. Además, el código que recibe Gemini pasó las 80 pruebas generales.

| Evidencia | Significado | Fallas |
| --- | --- | --- |
| Comparada | La misma prueba falla en el original y pasa en la versión corregida | 41 |
| Probada | Una prueba confirma que la versión corregida funciona | 8 |
| Visual | Se comprobó en capturas de pantalla | 2 |
| Código | Se detectó y se corrigió leyendo el código, sin una prueba propia | 22 |

## Seguridad

| Código | Gravedad | Qué fallaba | Cómo quedó | Evidencia |
| --- | --- | --- | --- | --- |
| S1 | Crítica | Restaurar una copia manipulada ejecutaba código: los id y las url entraban al HTML sin escapar | `normalizarCopia` reconstruye cada campo y descarta lo inválido; todo dato insertado pasa por `esc` | Comparada |
| S2 | Alta | La política CSP permitía scripts en línea, `data:` y `blob:` | Parte de `default-src 'none'` y solo ejecuta el script propio | Comparada |
| S3 | Media | Una copia podía traer mensajes con rol `system`, padres de otro chat o ciclos | Acepta solo `user` y `assistant`, y corrige los parentescos | Comparada |
| S4 | Media | Cualquier texto se enviaba a OpenRouter como clave, incluso la de otro servicio | Exige el prefijo `sk-or-` antes de enviar | Comparada |
| S5 | Media | La clave seguía escrita en el campo de Bienvenida después de probarla | Se vacía el campo y se muestran solo los últimos 4 caracteres | Probada |
| S6 | Media | Los archivos no tenían límite de tamaño ni control de contenido | PDF hasta 15 MB, texto hasta 1 MB, copia hasta 200 MB; rechaza binarios | Código |
| S7 | Media | Los adjuntos de un chat eliminado quedaban en el teléfono | Se borran 8 segundos después, cuando ya venció «Deshacer» | Comparada |
| S8 | Baja | La página informaba su dominio a otros sitios y podía aparecer en buscadores | `referrer` en `no-referrer` y `robots` en `noindex` | Código |
| S9 | Baja | La vista previa invitaba a cargar la clave donde no podía funcionar | El campo se oculta y se explica el motivo | Probada |

## Datos y ramas

| Código | Gravedad | Qué fallaba | Cómo quedó | Evidencia |
| --- | --- | --- | --- | --- |
| D1 | Crítica | Una rama pendiente pasaba al chat siguiente: el mensaje quedaba colgado de otra conversación | `activarChat` limpia el estado y `enviar` comprueba que el padre sea del mismo chat | Comparada |
| D2 | Alta | «Eliminar rama» borraba solo el último mensaje | Elimina desde el punto donde la rama se separa (`nodoPropio`) | Comparada |
| D3 | Alta | Eliminar un chat mientras respondía dejaba mensajes sueltos | Detiene la respuesta; `guardarRespuesta` no recrea lo eliminado | Comparada |
| D4 | Alta | Restaurar una copia vieja pisaba mensajes más nuevos | Gana el chat con `actualizada` más reciente | Comparada |
| D5 | Alta | El gasto y los chats de la demo se mezclaban con los reales | Llevan la marca `demo`; al cargar la clave se ofrece eliminarlos | Comparada |
| D6 | Alta | Leer y guardar en pasos separados permitía que un cambio pisara a otro | `dbActualizar` usa una sola transacción y `dbLote` aplica todo o nada | Código |
| D7 | Media | Después de «Borrar todo» volvían los chats de ejemplo | `demoSembrada` impide repetirlos | Comparada |
| D8 | Media | Al reabrir, la lectura saltaba al final | Se guarda `posicion`, o `null` si estaba al final | Comparada |
| D9 | Media | Al eliminar la respuesta activa no se mostraba la otra versión | Pasa a la rama hermana más cercana | Comparada |
| D10 | Media | La última rama visitada se recordaba solo al generar una respuesta | `activarHoja` es el único lugar que cambia de rama y siempre la recuerda | Código |
| D11 | Media | Varias ramas aparecían con el mismo nombre | El nombre combina pregunta, modelo y número si hace falta | Comparada |
| D12 | Media | Una rama separada copiaba el borrador y referencias al chat original | Id nuevos en todo el camino y borrador vacío | Código |
| D13 | Media | Exportar un chat omitía sus adjuntos y su instrucción | Se incluyen ambos | Comparada |
| D14 | Media | Los adjuntos sin enviar pasaban a otro chat | Se guardan por chat hasta enviar o cerrar la app | Código |
| D15 | Media | Algunas fallas al guardar no se avisaban | Informa la falta de espacio y deja el texto en el campo | Código |
| D16 | Baja | Cada toque en «Chat nuevo» creaba otro chat vacío | Reutiliza el que ya está vacío | Comparada |
| D17 | Baja | Una pregunta sin respuesta no tenía salida | Muestra «Pedir respuesta» | Comparada |
| D18 | Baja | El borrador se escribía con cada tecla y se perdía si no había chat | Se agrupa cada 300 ms y se guarda al ocultar la app | Código |
| D19 | Baja | No había forma de adaptar datos de versiones anteriores | `migrar` y el número `esquema` | Probada |

## Navegación

| Código | Gravedad | Qué fallaba | Cómo quedó | Evidencia |
| --- | --- | --- | --- | --- |
| N1 | Alta | Volver de Ajustes también cerraba Chats | Los cambios del historial van en una cola (`nav.cola`); `popstate` distingue si volvió la app o la persona | Comparada |
| N2 | Alta | El diálogo de renombrar se cerraba apenas se abría | Lo resuelve la misma cola | Comparada |
| N3 | Media | Cerrar un diálogo con Atrás dejaba la operación esperando para siempre | Toda forma de cerrar responde `null` mediante `alCerrar` | Probada |
| N4 | Media | El fondo oscuro quedaba detrás de la pantalla y no se podía tocar para cerrar | El orden se calcula según la pila de capas | Comparada |
| N5 | Media | El teclado y los lectores de pantalla llegaban a controles de capas cerradas | `inert` en todo lo que no está arriba, con `role="dialog"` | Comparada |
| N6 | Baja | Recargar con capas abiertas dejaba pasos vacíos en Atrás | Al iniciar se descartan esas entradas | Código |

## Respuestas y OpenRouter

| Código | Gravedad | Qué fallaba | Cómo quedó | Evidencia |
| --- | --- | --- | --- | --- |
| R1 | Alta | «Continuar» repetía la respuesta desde el principio | Envía lo ya recibido, sin la última palabra, y pide seguir desde ahí | Comparada |
| R2 | Alta | Dos toques en Enviar mandaban el mensaje dos veces | `estado.enviando` bloquea el segundo | Comparada |
| R3 | Alta | Regenerar durante una respuesta lanzaba otra en paralelo | Un solo flujo por chat, reservado antes de la primera espera | Comparada |
| R4 | Alta | Un error a mitad reemplazaba el texto recibido | El error se guarda aparte, en `error` | Comparada |
| R5 | Alta | Con la clave real se pedía un modelo de muestra que podía no existir | `modeloUsable` lo reemplaza por uno de la lista vigente | Comparada |
| R6 | Media | Una respuesta vacía figuraba como completa | Avisa «El modelo no devolvió texto» | Comparada |
| R7 | Media | No se avisaba si la respuesta terminaba por límite de longitud | Queda como cortada, con el motivo y «Continuar» | Comparada |
| R8 | Media | Se perdía la última línea si llegaba sin salto final | Se procesa el resto del búfer al terminar | Comparada |
| R9 | Media | Si dejaban de llegar datos, la espera no terminaba | Corta a los 90 segundos y lo explica | Código |
| R10 | Media | Los errores de red salían en inglés y ninguno ofrecía una salida | Texto en español y un botón según el caso | Comparada |
| R11 | Media | Cada reintento fallido agregaba una versión vacía | El intento vacío se reemplaza | Comparada |
| R12 | Media | La búsqueda web no mostraba sus fuentes | Lista «Fuentes», sin repetir y solo con enlaces `http` o `https` | Comparada |
| R13 | Media | Títulos, listas numeradas y enlaces se veían sin formato | Formateador propio, que escapa todo y no carga imágenes remotas | Comparada |
| R14 | Media | La lista incluía modelos que no devuelven texto | Se filtran por `output_modalities` | Comparada |
| R15 | Media | Un precio variable figuraba como gratis | Muestra «precio variable» o «costo no informado» | Comparada |
| R16 | Media | Las imágenes se descartaban sin aviso si el modelo no las aceptaba | Avisa antes de enviar y ofrece elegir otro modelo | Comparada |
| R17 | Media | Si no cargaba la lista real, se ofrecían los modelos de muestra | Usa la última lista guardada o muestra «Reintentar» | Código |
| R18 | Baja | La lista se cortaba en 120 modelos sin decirlo | Informa cuántos se muestran y sugiere buscar | Probada |
| R19 | Baja | Continuar una respuesta reemplazaba el costo anterior | Suma el costo de cada pedido | Código |

## Adjuntos, voz, interfaz e instalación

| Código | Gravedad | Qué fallaba | Cómo quedó | Evidencia |
| --- | --- | --- | --- | --- |
| A1 | Media | Una imagen dañada trababa la hoja Adjuntar | Avisa cuál falló y sigue con las demás | Comparada |
| A2 | Baja | No se podía elegir dos veces seguidas el mismo archivo | El selector se vacía después de cada uso | Comparada |
| A3 | Baja | Los PNG transparentes quedaban con fondo negro y un PDF sin tipo se leía como texto | Fondo blanco; el PDF también se reconoce por su extensión | Código |
| A4 | Media | El dictado fallaba sin explicar por qué | Un mensaje para cada caso, incluido el permiso del micrófono | Comparada |
| A5 | Baja | La lectura en voz alta leía los símbolos de formato y no se podía detener | Limpia el texto, lo divide en partes y ofrece «Detener» | Código |
| U1 | Media | El lector de pantalla podía anunciar cada fragmento de la respuesta | Anuncia solo «Respuesta completa» | Código |
| U2 | Media | Varios controles medían menos de 48 px de alto | Se amplió el área que responde al toque sin cambiar el dibujo | Código |
| U3 | Media | La letra fija de 16 px ignoraba el tamaño elegido en el navegador | Base de 100% y medidas en `rem` | Código |
| U4 | Media | Cada fragmento redibujaba el texto entero y cada vista leía todos los mensajes y adjuntos | Redibuja cada 80 ms como mucho y lee solo el chat abierto | Probada |
| U5 | Baja | Decía «Mensaje copiado» aunque la copia fallara | Informa el resultado real | Comparada |
| U6 | Baja | Tres íconos por rama tapaban los nombres | Un solo menú y nombres de hasta dos líneas | Visual |
| U7 | Baja | «Ir al final» se superponía al campo de texto y el costo se partía en dos renglones | Botón dentro del área de mensajes y costo indivisible | Visual |
| U8 | Baja | Al fijar el tema, la barra del navegador no cambiaba | Se actualizan `theme-color` y `color-scheme` | Código |
| U9 | Baja | Mantener apretado se activaba con el mouse y se cancelaba con un temblor mínimo | Solo táctil, con 10 px de tolerancia | Código |
| U10 | Baja | Las instrucciones no se podían editar ni recuperar | Menú con Editar y Eliminar, con «Deshacer» | Código |
| U11 | Baja | Buscar sin resultados decía que no había chats, y la lista no separaba fechas | Texto propio y grupos por fecha | Código |
| U12 | Baja | Exportar informaba éxito aunque el archivo no se guardara | Avisa y anota la fecha solo si se entregó | Probada |
| I1 | Alta | Faltaban el manifiesto, el service worker y los íconos: no se podía instalar | Se crearon los cinco archivos | Comparada |
| I2 | Alta | Sin conexión, la app no abría | Primero busca en la red y, si falla, usa la copia guardada. Nunca guarda llamadas a OpenRouter | Probada |
| I3 | Baja | La protección contra el borrado automático se pedía en cada mensaje y su resultado no se mostraba | Se pide una vez por sesión y el estado figura en Datos | Código |

## Reglas que no se pueden romper

Cada regla evita que vuelvan una o más fallas de las tablas.

1. **Nada externo entra al HTML sin `esc`.** Externo es todo lo que escribe una persona, un modelo, OpenRouter o una copia, incluidos los id.
2. **La política CSP no se afloja.** Sin scripts en línea, `eval` ni otros dominios. El service worker nunca intercepta llamadas a OpenRouter.
3. **La clave viaja solo a `https://openrouter.ai`, en el encabezado `Authorization`.** Se guarda después de que OpenRouter la acepta. No aparece en el código, la dirección, la consola ni las copias.
4. **Toda copia entra por `normalizarCopia`.** Un campo nuevo se agrega ahí de forma explícita o se pierde.
5. **Pasar de un chat a otro se hace siempre con `activarChat`, y cambiar de rama en un chat existente, con `activarHoja`.** Solo `crearChat` y las funciones que eliminan chats asignan `estado.chatId` en forma directa.
6. **Editar y regenerar nunca borran una versión.** La única excepción es un intento fallido o cortado que no llegó a tener texto.
7. **Al modelo se le envía solo el camino de la rama activa.**
8. **Un chat tiene una sola respuesta en curso.** El lugar se reserva antes de la primera espera (`await`).
9. **Lo existente se modifica con `dbActualizar` y los grupos se guardan con `dbLote`.** Una respuesta en curso no recrea un mensaje eliminado. Hay dos excepciones correctas que usan `dbPoner`: el comienzo de «Continuar» y la edición de una instrucción.
10. **`history` se toca solo dentro de la cola de navegación.** Incluye la limpieza que hace `iniciar` después de una recarga, que pasa a `navegacion.js`.
11. **`renderChat` descarta los dibujos viejos con `turnoRender`.** Durante una respuesta se redibuja solo ese mensaje, cada 80 ms como mucho.
12. **La demo y lo real no se mezclan.** Chats, respuestas y gastos simulados llevan `demo: true`.

## Arquitectura de destino

Los archivos van en `js/` y `index.html` carga solo `js/main.js` con `type="module"`. Un módulo importa únicamente los que están antes que él en la tabla. Si necesita llamar a uno posterior, `main.js` le pasa la función al iniciar.

| Módulo | Contenido principal |
| --- | --- |
| `base.js` | Constantes, `estado`, `esc`, `ico`, formatos, `mostrarAviso`, `copiar` |
| `arbol.js` | `indexar`, `caminoHasta`, `hermanosDe`, `hojasDe`, `descendientesDe`, `nodoPropio`, `hojaDebajoDe`; sin acceso a la página ni a la base |
| `markdown.js` | `enLinea`, `bloques`, `markdown`, `textoParaVoz` |
| `db.js` | `iniciarDB`, `transaccion`, `dbGet`, `dbLote`, `dbActualizar`, `mensajesDe`, `getAjuste`, `migrar` y la memoria de respaldo |
| `navegacion.js` | `abrirCapa`, `quitarCapa`, `cerrarCapa`, `abrirDialogo`, `abrirMenu` |
| `modelos.js` | `normalizarModelo`, `cargarModelos`, `modeloUsable`, `nombreModelo`, `renderModelos` |
| `openrouter.js` | `errorDeApi`, `armarMensajes`, `pedirAOpenRouter`, `leerFragmento` y la consulta de la clave |
| `demo.js` | Modelos de muestra, `sembrarDemo`, `responderDemo` |
| `entrada.js` | Campo de escritura, borrador, adjuntos, dictado y lectura |
| `conversacion.js` | `activarChat`, `activarHoja`, `renderChat`, `enviar`, `generar`, `regenerar`, `continuar`, `cambiarVersion` |
| `chats.js` | Lista de chats, mapa de ramas, `nombreDeRama`, `separarRama`, `eliminarDesde`, `limpiarAdjuntos` |
| `ajustes.js` | Tema, voz, instrucciones, clave y gasto |
| `copia.js` | `normalizarCopia`, `restaurar`, `guardarArchivo`, `renderDatos` |
| `main.js` | `iniciar`, conexión entre módulos y registro del service worker |

## Pendientes

La app todavía no se probó con una clave real ni en el Xiaomi 14. OpenRouter fue simulado y el teléfono, imitado con Chrome.

- **Sin probar en el teléfono:** instalación, dictado, lectura en voz alta, cámara y cierre de la app por falta de memoria.
- **La clave se guarda sin cifrar en el navegador.** Lo reducen un límite de gasto y el bloqueo del teléfono, pero no lo eliminan.
- **El gasto puede quedar incompleto** cuando una respuesta se corta antes de informar su costo.
- **Una respuesta que falla a la mitad conserva el texto, pero ofrece «Reintentar» y no «Continuar».**
- **Dos pestañas abiertas a la vez no se coordinan:** una puede marcar como cortada la respuesta que escribe la otra.
- **Los adjuntos se guardan como texto base64,** que ocupa un tercio más que el archivo original.
- **Las correcciones y esta auditoría las hizo Claude.** Antes de usarla con datos importantes conviene una revisión independiente.

## Pruebas de aceptación

La refactorización se acepta cuando la versión publicada pasa todas estas pruebas en el teléfono.

**Navegación y ramas**

- [ ] Chats, Ajustes y Datos se cierran de a uno, con la flecha y con Atrás.
- [ ] Renombrar un chat abre el diálogo, y Atrás lo cancela.
- [ ] «Abrir rama desde acá» seguido de «Chat nuevo» deja el chat nuevo sin mensajes ajenos.
- [ ] Editar y regenerar suman versiones, y las flechas las recorren.
- [ ] «Eliminar rama» quita la rama completa y «Deshacer» la recupera.

**Respuestas**

- [ ] Dos toques rápidos en Enviar mandan un solo mensaje.
- [ ] Detener y Continuar completan el texto sin repetirlo.
- [ ] Cortar la red a mitad de una respuesta conserva lo recibido y explica la falla en español.
- [ ] Una respuesta con títulos, listas, código y enlaces se ve con formato.
- [ ] Un mensaje con `<img src=x onerror=alert(1)>` se ve como texto.

**Datos y clave**

- [ ] Cerrar y abrir recupera chat, rama, posición y borrador.
- [ ] Los chats guardados con la versión anterior siguen ahí.
- [ ] Exportar, borrar todo y restaurar devuelve chats, ramas y adjuntos.
- [ ] El archivo exportado no contiene `sk-or`.
- [ ] Una clave que no empieza con `sk-or-` se rechaza sin enviarse.
- [ ] El gasto real empieza en cero después de usar la demo.

**Instalación**

- [ ] Chrome la instala y se abre con su ícono, a pantalla completa.
- [ ] En modo avión abre y permite leer los chats.
- [ ] La consola no muestra errores ni bloqueos de la política CSP.
