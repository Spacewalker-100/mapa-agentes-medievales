# mapa-agentes

> Dark fantasy pixel-art agent map for Claude Code. Isolde Duskhold, the Ash-Sworn, leads her order of squires through animated terminal scenes. Read-only mod: no network, no file writes. Original art.
>
> Mapa de agentes de fantasía oscura en pixel art para Claude Code. Isolde Duskhold, la Juramentada de Ceniza, guía a su orden de escuderos por escenas animadas en la terminal. Mod de solo lectura: sin red y sin escribir archivos. Arte original.

Un mod de [Claude Code](https://code.claude.com) que abre un panel junto al chat con el mapa de agentes de tu sesión, en clave de fantasía oscura medieval. El agente principal es **Isolde Duskhold, la Juramentada de Ceniza**, una caballera de armadura ennegrecida, y cada subagente que lanzas aparece como un escudero de la Orden, con su propia silueta y animación.

<p>
  <img src="arte/escenas-finales/trabajando.png" alt="Isolde en combate" width="190">
  <img src="arte/escenas-finales/leyendo.png" alt="Isolde lee junto a la vela" width="190">
  <img src="arte/escenas-finales/delegando.png" alt="Isolde al mando de sus escuderos" width="190">
  <img src="arte/escenas-finales/descansando.png" alt="Isolde descansa junto al fuego" width="190">
</p>

## Requisitos

- **Claude Code v2.1.287 o superior** en la terminal (v2.1.286 en la app de escritorio), que es la versión desde la que la documentación oficial de [mods](https://code.claude.com/docs/en/plugins/mods/overview) los da por disponibles. Este mod se probó con la v2.1.352.
- Una terminal con colores (Windows Terminal, iTerm2, etc.). En terminales angostas el panel puede no abrirse solo al iniciar; escribe `/mapa` para abrirlo.
- **Opcional:** Node.js 22.18 o superior, solo para la vista previa del arte (`arte/preview.mjs`). El mod no lo necesita.

## Instalación

### Opción A: desde GitHub, como marketplace

Este repositorio es a la vez un marketplace de Claude Code y el plugin que contiene (`.claude-plugin/marketplace.json` apunta al propio repositorio con `"source": "./"`). Dentro de una sesión de Claude Code:

```
/plugin marketplace add spacewalker-100/mapa-agentes-medievales
/plugin install mapa-agentes@spacewalker-mods
```

O desde la shell:

```
claude plugin marketplace add spacewalker-100/mapa-agentes-medievales
claude plugin install mapa-agentes@spacewalker-mods
```

Si ya tienes una sesión abierta, ejecuta `/reload-plugins` para cargarlo. Para actualizar más adelante: `claude plugin update mapa-agentes` y reinicia Claude Code.

> `spacewalker-mods` es el nombre del marketplace que declara `marketplace.json`, no el del repositorio. Según la documentación oficial, la instalación en un solo paso (`claude plugin install mapa-agentes --marketplace spacewalker-100/mapa-agentes-medievales`) requiere Claude Code v2.1.292 o superior en la shell.

### Opción B: desde una copia local, para probarlo o modificarlo

```
git clone https://github.com/spacewalker-100/mapa-agentes-medievales.git
claude --plugin-dir "<ruta-al-mod>"
```

`<ruta-al-mod>` es la carpeta donde quedó el repositorio (la que contiene `.claude-plugin`). El mod se carga solo durante esa sesión. El panel se abre solo al iniciar.

## Comandos

- `/mapa`: muestra u oculta el panel.
- `/mapa grande`: el tamaño de siempre, con la escena de 16 filas. Es el modo por defecto.
- `/mapa compacto`: una franja de 8 filas recortada de la misma escena (no se redibuja el arte), centrada en Isolde y en el elemento principal de cada escena (el fuego, la sombra, el atril, las runas).
- `/mapa mini`: sin escena. Solo una línea con el estado de Isolde (`Isolde · invoca las runas`) y el ARSENAL a todo el ancho.
- `/mapa auto`: grande mientras no haya escuderos en campaña y compacto mientras haya alguno en marcha. Vuelve a grande 5 segundos después de que regrese el último.
- `/mapa demo`: Isolde recorre sus 8 escenas, 3 segundos cada una, con el nombre de la escena visible, y tres escuderos de ejemplo parten y regresan. Solo cambia lo que dibuja el panel: no ejecuta herramientas, no lanza agentes y no escribe archivos. Escribe `/mapa demo` de nuevo para detenerla; también se detiene sola al terminar el ciclo.
- `/mapa contexto N` (0 a 100): simula ese porcentaje de contexto para probar los avisos sin llenarlo de verdad; `/mapa contexto` sin número vuelve al valor real.

### Tamaños del panel

- El modo elegido dura hasta que lo cambies o cierres la sesión. Cada sesión nueva parte en `grande`.
- Para cambiar el modo con el que parten las sesiones, edita `const MODO_INICIAL = 'grande'` al inicio de `hooks/register.tsx` (acepta `'grande'`, `'compacto'`, `'mini'` o `'auto'`).
- Cambiar el modo no abre ni cierra el panel. Un modo que no existe se rechaza con un aviso y no cambia nada.
- En compacto y mini, el espacio que libera la escena lo aprovechan EN CAMPAÑA y la CRÓNICA. En grande no cambia nada:

| Modo | Escena | Tarjetas en EN CAMPAÑA | Filas de la CRÓNICA |
|---|---|---|---|
| grande | 16 filas | 4 | 8 |
| compacto | 8 filas | 6 | 12 |
| mini | una línea de texto | 8 | 16 |

En mini el estado de Isolde reemplaza a toda su tarjeta: el modelo sigue en el encabezado y la barra de estado, pero el porcentaje de contexto no se muestra.

## Qué muestra

El panel tiene cinco secciones:

- **ARSENAL**: las herramientas usadas.
- **CUARTEL**: los agentes disponibles.
- **EN CAMPAÑA**: los subagentes en ejecución (hasta 4 tarjetas en el modo grande, más en compacto y mini; los que están en marcha nunca se ocultan).
- **CRÓNICA**: los últimos 8 eventos en el modo grande (12 en compacto y 16 en mini).
- **de vuelta al campamento**: se enciende cuando un escudero entrega.

**Aviso de contexto:** el indicador `contexto N% de 400K` mide contra la ventana de autocompactación (400K si la API no la informa). Al 60% pasa a oro y la CRÓNICA anota "La orden pide descanso: usa /guardar"; al 80% pasa a rojo, aparece un aviso en la barra ("Contexto 80%: /guardar y luego /clear") e Isolde se queda "pensando" mientras está en reposo. Cada aviso sale una sola vez y se rearma cuando el contexto baja (después de `/clear` o de compactar). Solo observa: no escribe archivos ni usa la red.

### Isolde y sus escenas

| Escena | Cuándo aparece |
|---|---|
| descansa junto al fuego | en espera |
| recorre el camino | piensa, con un turno en curso y sin herramienta |
| en combate | usa Edit, Write u otra herramienta |
| lee junto a la vela | usa Read, Grep o Glob |
| invoca las runas | usa PowerShell o Bash |
| al mando de sus escuderos | hay subagentes trabajando |
| victoria | un subagente entrega su resultado (2 s) |
| herida, pero en pie | una herramienta falla (1,5 s) |

### Los escuderos

| Escudero | Agentes |
|---|---|
| Maren Thorne, la Arquera de la Bruma | `explorador`, `Explore` |
| Edda Vellum, la Escriba | `escriba` |
| Garrick Hollow, el Vigía de Hierro | `vigia` |
| Tobin Ashcall, el Heraldo | `heraldo` |
| Seren Cinderveil, la Hechicera de Brasas | `general-purpose` |
| Corvin Hale, el Estratega | `Plan` |
| Bram Ironsong, el Herrero de Runas | agentes de código (por su descripción) |
| Wren Blackmoor, la Sombra | agentes de seguridad o auditoría (por su descripción) |
| escudero sin nombre | todos los demás |

Cada agente se asigna por el `name` exacto; si no coincide, por palabras clave de su `description`; y si tampoco, queda como escudero sin nombre. El color del modelo es solo un detalle de 1 o 2 pixeles. En marcha cada escudero hace lo suyo; al regresar hinca una rodilla y alza un pergamino, y al terminar queda quieto y tenue.

## Privacidad: solo observa

- Cada hook deja pasar el evento sin cambiarlo.
- No usa red ni modelos, y no escribe archivos.
- No guarda prompts, comandos ni rutas. De cada evento solo conserva la hora, el agente y el nombre de la herramienta o del evento.
- Una excepción, a propósito: cada tarjeta de EN CAMPAÑA muestra la descripción corta que el modelo da al lanzar ese subagente (por ejemplo, "resume el README"). Esa descripción vive solo en memoria, mientras dura la sesión, y no se escribe en ningún archivo.

## Personalízalo

Todo se cambia en dos archivos: `hooks/register.tsx` (textos, escuderos, colores del panel y tiempos) y `arte/` (dibujos). Después de editar, corre `claude plugin test` y `claude plugin validate .` desde la carpeta del mod.

### Nombres y roles de los escuderos

La tabla `ORDEN`, al inicio de `hooks/register.tsx`, define a cada escudero:

```ts
{ rol: 'arquera', nombre: 'Maren Thorne', titulo: 'la Arquera de la Bruma',
  agentes: ['explorador', 'Explore'], claves: ['explora', 'recorre', 'inventario'] },
```

- `nombre` y `titulo`: lo que se ve en la tarjeta y en la crónica.
- `agentes`: nombres exactos de los agentes que le corresponden (no distingue mayúsculas). Agrega aquí los tuyos.
- `claves`: palabras de la `description` del agente, en minúsculas y sin tildes, para cuando el nombre no coincide. Se prueban en el orden de la tabla.
- `const NOMBRES = false` (justo debajo de la tabla) muestra solo el título, sin el nombre propio.

Para **sumar un escudero nuevo**: agrega su rol al tipo `Rol` y su dibujo a `SPRITE_ESCUDEROS` e `ICONO_ROL` en `arte/escuderos.ts` (14 x 18 pixeles, tres poses: `marcha`, `regresa` y `reposo`), y luego una fila en `ORDEN`.

### Nombre de la protagonista

Busca "Isolde" en `hooks/register.tsx` y reemplázalo. Aparece en el encabezado de su tarjeta ("Isolde Duskhold", "la Juramentada de Ceniza"), en la crónica, en los conectores y en los mensajes de `/mapa demo`.

### Paleta

- **Panel** (fondo, bordes, textos, brasa, oro, alertas, colores por modelo, barras): el objeto `PALETA` en `hooks/register.tsx`. Toda la paleta vive ahí; cambia los valores hexadecimales en ese único lugar.
- **Dibujos** (escenas y escuderos): `PALETA_ESCENAS` en `arte/escenas.ts`. Cada letra de un dibujo apunta a un color de esa tabla.

### Animaciones y tiempos

En `hooks/register.tsx`:

- `ANIMACIONES = false` deja todo quieto: las escenas en su primer cuadro y los escuderos sin moverse. El panel se sigue actualizando con cada evento.
- `MODO_INICIAL` es el tamaño con el que parte cada sesión (`'grande'` por defecto).
- `LIMITES` fija, para cada modo, el máximo de tarjetas visibles en EN CAMPAÑA y las filas visibles de la crónica (`MAX_LOG`, 16, es cuántas guarda).
- `FAST_MS` y `IDLE_MS` fijan el ritmo de dibujo. El mod usa un solo temporizador: como máximo 4 cuadros por segundo, 1 en reposo, y solo mientras el panel está visible. Se detiene al cerrar el panel o terminar la sesión.

### Ver el arte mientras lo editas

Desde la carpeta del mod, en una terminal con color y **fuera de Claude Code** (requiere Node.js 22.18 o superior):

```
node arte/preview.mjs <escena>
node arte/preview.mjs <escena> 3
node arte/preview.mjs <escena> todos
node arte/preview.mjs escuderos
```

`<escena>` es uno de `descansando`, `pensando`, `trabajando`, `leyendo`, `ejecutando`, `delegando`, `celebrando` o `error`. Con `3` se ve solo el cuadro 3; con `todos`, todos los cuadros uno bajo otro; Ctrl+C sale de la animación. `preview.mjs` es solo para desarrollo: el mod no lo ejecuta ni lo importa.

Las imágenes de `arte/escenas-finales/` son capturas ampliadas de cada escena; si cambias el arte, reemplázalas.

## Estructura del repositorio

```
.claude-plugin/
  plugin.json          manifiesto del plugin
  marketplace.json     permite instalarlo desde GitHub como marketplace
arte/
  escenas.ts           escenas de Isolde y paleta de los dibujos
  escuderos.ts         dibujos de los escuderos
  preview.mjs          vista previa en terminal (solo desarrollo)
  escenas-finales/     una imagen por escena
hooks/
  hooks.json           declara el módulo del mod
  register.tsx         lógica y panel
tests/
  panel.test.tsx       pruebas (claude plugin test)
types/
  index.d.ts           tipos del estado del mod
```

La carpeta `.claude-plugin/types/` (las definiciones de la API de Claude Code que usa el editor) no forma parte del repositorio: no son de este proyecto y están en `.gitignore`. `claude plugin validate` y `claude plugin test` funcionan sin ella; el `tsconfig.json` solo la necesita para el autocompletado del editor.

## Arte original

Todo el arte y los nombres de este mod son originales:

- Isolde Duskhold y los escuderos.
- La sombra, el estandarte con su llama, las runas y las escenas.

No copian ni imitan personajes, objetos, escenas ni interfaces de videojuegos u otras obras. Solo usan convenciones generales de la fantasía oscura, como caballeros, fogatas, niebla, espadas y ruinas.

## Créditos y licencia

Creado por [spacewalker-100](https://github.com/spacewalker-100).

Licencia [MIT](LICENSE).
