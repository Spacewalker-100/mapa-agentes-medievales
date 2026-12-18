import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import type { AgentDef, Avisos, Card, Demo, LogRow, Main, Modo, Returned } from '../types'

// Tamaño del panel al abrir una sesión nueva: 'grande', 'compacto', 'mini' o 'auto'.
// Con /mapa <modo> se cambia durante la sesión; al cerrarla, vuelve a este valor.
const MODO_INICIAL: Modo = 'grande'
import { ALTO, ANCHO, ESCENAS, PALETA_ESCENAS, componer, cuadrosDe } from '../arte/escenas'
import type { Escena } from '../arte/escenas'
import { ESC_ANCHO, ICONO_ROL, cuadroEscudero } from '../arte/escuderos'
import type { PoseEscudero, Rol } from '../arte/escuderos'

// La Orden: cada escudero (subagente) es un personaje ORIGINAL. Se asigna por el
// `name` exacto del agente (`agentes`); si no, por palabras clave de su
// `description` (`claves`, en este orden de la tabla); si no, el genérico.
// Para sumar un escudero: agrega una fila aquí y su dibujo en arte/escuderos.ts.
const ORDEN: readonly { rol: Rol; nombre: string; titulo: string; agentes: readonly string[]; claves: readonly string[] }[] = [
  { rol: 'sombra', nombre: 'Wren Blackmoor', titulo: 'la Sombra', agentes: [], claves: ['seguridad', 'audita', 'auditoria', 'vulnerab'] },
  { rol: 'arquera', nombre: 'Maren Thorne', titulo: 'la Arquera de la Bruma', agentes: ['explorador', 'Explore'], claves: ['explora', 'recorre', 'inventario'] },
  { rol: 'escriba', nombre: 'Edda Vellum', titulo: 'la Escriba', agentes: ['escriba'], claves: ['resume', 'resumen', 'documenta'] },
  { rol: 'vigia', nombre: 'Garrick Hollow', titulo: 'el Vigía de Hierro', agentes: ['vigia'], claves: ['revisa', 'revision', 'review', 'errores'] },
  { rol: 'heraldo', nombre: 'Tobin Ashcall', titulo: 'el Heraldo', agentes: ['heraldo'], claves: ['reune', 'consolida', 'proclama'] },
  { rol: 'hechicera', nombre: 'Seren Cinderveil', titulo: 'la Hechicera de Brasas', agentes: ['general-purpose'], claves: [] },
  { rol: 'estratega', nombre: 'Corvin Hale', titulo: 'el Estratega', agentes: ['Plan'], claves: ['planifica', 'estrategia', 'arquitectura'] },
  { rol: 'herrero', nombre: 'Bram Ironsong', titulo: 'el Herrero de Runas', agentes: [], claves: ['codigo', 'implementa', 'edita', 'construye'] },
]
const GENERICO = { rol: 'generico' as Rol, nombre: 'escudero sin nombre', titulo: 'escudero sin nombre', agentes: [], claves: [] }
// En false se muestra solo el rol ("la Arquera de la Bruma"), sin el nombre propio.
const NOMBRES = true

const sinTildes = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const rolPorNombre = (name: string): Rol | undefined =>
  ORDEN.find(o => o.agentes.some(a => a.toLowerCase() === name.toLowerCase()))?.rol
const rolPorClaves = (description: string): Rol | undefined => {
  const d = sinTildes(description)

  return ORDEN.find(o => o.claves.some(k => d.includes(k)))?.rol
}
const ficha = (rol: string) => ORDEN.find(o => o.rol === rol) ?? GENERICO
// Cómo se nombra a un escudero en la tarjeta y la crónica.
const etiqueta = (rol: string) => (NOMBRES ? ficha(rol).nombre : ficha(rol).titulo)

// mapa-agentes SOLO observa: cada hook deja pasar el evento sin cambiarlo y
// devuelve lo que `next` devolvió. No guarda prompts, comandos ni rutas de
// archivos: del registro solo se conserva hora, agente y nombre del evento.
// Excepción: en cada tarjeta de EN CAMPAÑA se muestra la `description` corta que
// el modelo da al lanzar el subagente. Vive solo en memoria (estado de la sesión)
// y no se escribe en ningún archivo ni sale por la red.
// Sin red, sin modelos y sin escribir archivos.

type Dollar = Parameters<Hook<'session.start'>>[0]

const PANE = 'mapa-agentes'
const WIDE = 140 // desde este ancho (columnas) se usa el diseño de dos columnas
const MAX_LOG = 16 // filas que guarda la crónica; cuántas se ven depende del modo
const MAX_CARDS = 12
// Tamaños del panel. En grande todo queda como siempre; en compacto y mini el
// espacio que libera la escena se reparte entre EN CAMPAÑA (tarjetas visibles) y
// la CRÓNICA (filas visibles).
const LIMITES = {
  grande: { tarjetas: 4, cronica: 8 },
  compacto: { tarjetas: 6, cronica: 12 },
  mini: { tarjetas: 8, cronica: 16 },
} as const
const MODOS: readonly Modo[] = ['grande', 'compacto', 'mini', 'auto']
const FILAS_COMPACTO = 8 // alto de la franja del modo compacto (de las 16 filas de la escena)
const AUTO_VUELTA_MS = 5000 // en modo auto: cuánto tarda en volver a grande tras regresar el último
const BUCKET_MS = 5000 // intervalo del minigráfico de actividad
const RETURN_MS = 4000 // cuánto se ilumina "de vuelta al orquestador"

const main = atom({ plugin: 'mapa-agentes', key: 'main' } as const, {
  model: '…',
  status: 'inactivo',
  tool: null,
  toolId: null,
} as Main, { shape: 'main-1' })
const counts = atom({ plugin: 'mapa-agentes', key: 'counts' } as const, {} as Record<string, number>, { shape: 'counts-1' })
const invoked = atom({ plugin: 'mapa-agentes', key: 'invoked' } as const, {} as Record<string, number>, { shape: 'invoked-1' })
const defs = atom({ plugin: 'mapa-agentes', key: 'defs' } as const, [] as AgentDef[], { shape: 'defs-3' })
const cards = atom({ plugin: 'mapa-agentes', key: 'cards' } as const, [] as Card[], { shape: 'cards-3' })
const log = atom({ plugin: 'mapa-agentes', key: 'log' } as const, [] as LogRow[], { shape: 'log-1' })
const tick = atom({ plugin: 'mapa-agentes', key: 'tick' } as const, 0, { shape: 'tick-1' })
const returned = atom({ plugin: 'mapa-agentes', key: 'returned' } as const, null as Returned, { shape: 'returned-2' })
const t0 = atom({ plugin: 'mapa-agentes', key: 't0' } as const, 0, { shape: 't0-1' })
const ctx = atom({ plugin: 'mapa-agentes', key: 'ctx' } as const, null as number | null, { shape: 'ctx-1' })
const errAt = atom({ plugin: 'mapa-agentes', key: 'errAt' } as const, 0, { shape: 'errAt-1' })
const demo = atom({ plugin: 'mapa-agentes', key: 'demo' } as const, null as Demo, { shape: 'demo-1' })
// Modo elegido con /mapa. Vive en el estado de la sesión: una sesión nueva parte de MODO_INICIAL.
const modo = atom({ plugin: 'mapa-agentes', key: 'modo' } as const, MODO_INICIAL, { shape: 'modo-1' })
// Avisos de contexto ya emitidos y porcentaje simulado con "/mapa contexto N" (null = el real).
const avisos = atom({ plugin: 'mapa-agentes', key: 'avisos' } as const, { u60: false, u80: false } as Avisos, { shape: 'avisos-1' })
const sim = atom({ plugin: 'mapa-agentes', key: 'sim' } as const, null as number | null, { shape: 'sim-1' })

// Ciclo de contexto limpio: el porcentaje se mide contra la ventana de
// autocompactación (la API la da en context.breakdown.rawMaxTokens; si no, 400000).
const VENTANA_AUTO = 400000
const REFRESCO_VENTANA_MS = 30000
const HISTERESIS = 5 // el aviso se rearma cuando el contexto baja 5 puntos bajo su umbral
const AVISO_CRONICA = 'La orden pide descanso: usa /guardar'
const AVISO_ALERTA = 'Contexto 80%: /guardar y luego /clear'
let ventanaAuto = VENTANA_AUTO
let ventanaAt = 0
const abreviar = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}K` : String(n))

// Toda la paleta vive aquí: cámbiala en este único lugar.
// Paleta "Ceniza y Brasa": sin verdes, turquesas, celestes ni morados.
const PALETA = {
  fondo: '#060507', // fondo del panel
  tarjeta: '#0d0c0f', // fondo de las cajas
  bordeNeutro: '#1f1b1f',
  hierro: '#3a3438', // bordes de las tarjetas
  texto: '#d4cab5', // hueso: texto y "×N"
  tenue: '#6f675c', // ceniza: horas de la crónica, "en espera", lo inactivo
  principal: '#d9762b', // brasa: modelo del encabezado, herramienta en uso, tokens
  principalTenue: '#8a3f17', // borde de la tarjeta de la heroína
  destacado: '#c9a24a', // oro viejo: títulos de sección, porcentajes, nombre de la heroína
  hueso: '#e8dcc0',
  alerta: '#9c1f1f', // sangre seca: errores
  negro: '#000000', // fundido a negro entre escenas
  herramientas: '#a65a2e', // leyenda: herramientas (distinto de opus)
  subagentes: '#c9a24a', // minigráfico de los escuderos en marcha
  bordeSubagente: '#3a3438', // tarjetas en campaña
  // Color por familia de modelo (en los escuderos, solo un detalle de 1 o 2 pixeles).
  modelo: {
    opus: '#e07a2e',
    sonnet: '#c9a24a',
    haiku: '#e8dcc0',
    otros: '#8c857b',
  },
  // Barras del arsenal: se alternan en este orden, desde la primera.
  barras: ['#e07a2e', '#8a3f17'],
  // Grupos del cuartel, asignados en orden.
  categorias: ['#d9762b', '#c9a24a', '#e8dcc0', '#a65a2e', '#8c857b', '#b0413e'],
} as const

const BG = PALETA.fondo

// Interruptor rápido de todas las animaciones (escenas, escuderos, conectores,
// latido, destellos). En false todo queda quieto.
const ANIMACIONES = true
const FAST_MS = 250 // un solo temporizador: 4 cuadros por segundo como máximo
const IDLE_MS = 1000 // en reposo, el panel se redibuja a 1 cuadro por segundo
const FLASH_MS = 1500 // destello del borde de una tarjeta nueva
const TRAVEL_MS = 2000 // el punto viaja de vuelta hacia Isolde
const LINK = 18 // puntos de cada conector
// Eventos internos del motor: no son herramientas y no se cuentan.
const INTERNAL_TOOLS = new Set(['SubagentHandback'])
const CELEBRATE_MS = 2000 // victoria: un escudero entrega (8 cuadros)
const ERROR_MS = 1500 // herida: una herramienta falla (6 cuadros)
const DEMO_STEP_MS = 3000 // /mapa demo: duración de cada escena
const READ_TOOLS = new Set(['Read', 'Grep', 'Glob'])
const EXEC_TOOLS = new Set(['PowerShell', 'Bash'])
const ESCENA_MAX = 120 // ancho máximo de la escena extendida (columnas)
const MIN_ESCENA_MS = 2500 // una escena dura al menos esto, aunque cambie la herramienta
const RETRATO = 24 // ancho del retrato, con Isolde al centro

// Isolde Duskhold, la Juramentada de Ceniza: personaje original. Sus escenas
// (40 x 32 pixeles, 3 capas) están en arte/escenas.ts. Orden de /mapa demo:
const ESTADOS = [
  'trabajando',
  'leyendo',
  'pensando',
  'ejecutando',
  'delegando',
  'descansando',
  'celebrando',
  'error',
] as const
type Estado = (typeof ESTADOS)[number]
const ESTADO_TEXTO: Record<Estado, string> = {
  descansando: 'descansa junto al fuego',
  pensando: 'recorre el camino',
  trabajando: 'en combate',
  leyendo: 'lee junto a la vela',
  ejecutando: 'invoca las runas',
  delegando: 'al mando de sus escuderos',
  celebrando: 'victoria',
  error: 'herida, pero en pie',
}

// Mezcla dos colores #rrggbb: t = 0 da `a`, t = 1 da `b`.
const mezclar = (a: string, b: string, t: number) => {
  const pa = parseInt(a.slice(1), 16)
  const pb = parseInt(b.slice(1), 16)
  const canal = (s: number) =>
    Math.round(((pa >> s) & 255) * (1 - t) + ((pb >> s) & 255) * t)
      .toString(16)
      .padStart(2, '0')

  return `#${canal(16)}${canal(8)}${canal(0)}`
}

// Un tramo: caracteres seguidos con el mismo color de texto y de fondo.
type Tramo = { t: string; fg?: string; bg?: string }

// Pixeles -> filas de tramos ▀ (arriba = color de texto, abajo = fondo).
const aTramos = (
  filas: readonly string[],
  ancho: number,
  color: (k: string) => string | undefined,
): Tramo[][] => {
  const out: Tramo[][] = []
  for (let y = 0; y < filas.length; y += 2) {
    const arriba = filas[y] ?? ''
    const abajo = filas[y + 1] ?? ''
    const linea: Tramo[] = []
    for (let x = 0; x < ancho; x++) {
      const a = arriba[x] ?? '.'
      const b = abajo[x] ?? '.'
      const fg = a === '.' ? undefined : color(a)
      const bg = b === '.' ? undefined : color(b)
      const ch = fg === undefined && bg !== undefined ? '▄' : fg === undefined ? ' ' : '▀'
      const f = ch === '▄' ? bg : fg
      const g = ch === '▄' ? undefined : bg
      const last = linea[linea.length - 1]
      if (last && last.fg === f && last.bg === g && last.t[0] === ch) last.t += ch
      else linea.push({ t: ch, fg: f, bg: g })
    }
    out.push(linea)
  }

  return out
}

// Escenas de Isolde: cada cuadro se compone y se convierte a tramos UNA sola
// vez (fondo estático incluido) y queda en memoria; luego solo se reutiliza.
const cacheEscena = new Map<string, Tramo[][]>()
const cacheCuadros = new Map<string, number>()
const cacheCentro = new Map<string, number>()

const cuadrosEscena = (nombre: Estado) => {
  let n = cacheCuadros.get(nombre)
  if (n === undefined) {
    const e = ESCENAS[nombre]
    n = e ? cuadrosDe(e) : 1
    cacheCuadros.set(nombre, n)
  }

  return n
}

// Columna central de Isolde en su escena (para el retrato recortado).
const centroEscena = (nombre: Estado, e: Escena) => {
  let c = cacheCentro.get(nombre)
  if (c === undefined) {
    let min = ANCHO
    let max = -1
    for (const fila of e.personaje.cuadros[0] ?? [])
      Array.from(fila).forEach((ch, x) => {
        if (ch === '.') return
        min = Math.min(min, x)
        max = Math.max(max, x)
      })
    c = e.personaje.x + (max >= min ? (min + max) / 2 : ANCHO / 2 - e.personaje.x)
    cacheCentro.set(nombre, c)
  }

  return c
}

// Para llenar la tarjeta, la escena se centra y sus costados se extienden: las
// franjas (árboles, sendero) siguen su patrón, y el resto del fondo repite sus 8
// columnas de la orilla, pero solo con claves de fondo (suelo, piedra, ruinas;
// no la tierra ni la madera, que repetirían astas o el brillo de la fogata);
// lo demás (luna, objetos, luces) se vuelve noche, el tono más oscuro (#07070a).
const ORILLA = 8
const FONDO_EXTENSIBLE = new Set(['1', '2', 'K', 'a', 'b', 'h', 'i'])
const NOCHE = '0'
const extender = (e: Escena, n: number, ancho: number): string[] => {
  const centro = componer(e, n)
  if (ancho <= ANCHO) return centro
  const izq = Math.floor((ancho - ANCHO) / 2)
  const lado = (x: number, y: number) => {
    for (const f of e.franjas) {
      const fila = f.filas[y - f.y]
      const w = fila?.length ?? 0
      if (!fila || !w) continue
      const ch = fila[((((x + f.paso * n) % w) + w) % w)]
      if (ch && ch !== '.') return ch
    }
    const fondo = e.fondo[y] ?? ''
    const col = x < 0 ? ((x % ORILLA) + ORILLA) % ORILLA : ANCHO - ORILLA + ((x - ANCHO) % ORILLA)
    const ch = fondo[col] ?? NOCHE
    // La niebla baja (tramada) se extiende; el halo de la luna, no.
    if (ch === 'n') return y >= ALTO / 2 ? 'n' : NOCHE

    return FONDO_EXTENSIBLE.has(ch) ? ch : NOCHE
  }

  return centro.map((fila, y) => {
    let s = ''
    for (let x = -izq; x < ancho - izq; x++) s += x >= 0 && x < ANCHO ? (fila[x] ?? NOCHE) : lado(x, y)

    return s
  })
}

const tramosEscena = (nombre: Estado, cuadro: number, retrato: boolean, ancho = ANCHO): Tramo[][] => {
  const e = ESCENAS[nombre]
  if (!e) return []
  const n = ((cuadro % cuadrosEscena(nombre)) + cuadrosEscena(nombre)) % cuadrosEscena(nombre)
  const w = retrato ? RETRATO : Math.max(ANCHO, ancho)
  const key = `${nombre}:${n}:${retrato ? 'r' : w}`
  const hit = cacheEscena.get(key)
  if (hit) return hit
  const x0 = retrato
    ? Math.max(0, Math.min(ANCHO - RETRATO, Math.round(centroEscena(nombre, e) - RETRATO / 2)))
    : 0
  const filas = retrato ? componer(e, n).map(f => f.slice(x0, x0 + RETRATO)) : extender(e, n, w)
  const out = aTramos(filas, w, k => PALETA_ESCENAS[k])
  if (cacheEscena.size > 3000) cacheEscena.clear() // al cambiar mucho el ancho del panel
  cacheEscena.set(key, out)

  return out
}

// Modo compacto: la franja de FILAS_COMPACTO filas se recorta de la MISMA escena
// ya dibujada (sin rehacer el arte). Se centra, para cada escena, en el rango
// vertical que ocupan Isolde y su elemento principal (fuego, sombra, atril,
// runas...): los efectos de casi toda la escena (niebla, haces de luz) no cuentan.
// Como Isolde mide 12 filas y la franja 8, el recorte nunca baja de la fila 4
// para no perder el yelmo. Se calcula una vez por escena.
const cacheFila = new Map<string, number>()
const filaCompacto = (nombre: Estado): number => {
  let r = cacheFila.get(nombre)
  if (r === undefined) {
    const e = ESCENAS[nombre]
    r = 0
    if (e) {
      const rango = (filas: readonly string[], y0: number): [number, number] => {
        let a = ALTO
        let b = -1
        filas.forEach((f, i) => {
          if (Array.from(f).some(ch => ch !== '.')) {
            a = Math.min(a, y0 + i)
            b = Math.max(b, y0 + i)
          }
        })

        return [a, b]
      }
      let [a, b] = rango(e.personaje.cuadros[0] ?? [], e.personaje.y)
      for (const s of e.efectos) {
        const [c, d] = rango(s.cuadros[0] ?? [], s.y)
        if (d >= c && d - c + 1 < ALTO - 6) {
          a = Math.min(a, c)
          b = Math.max(b, d)
        }
      }
      const medio = (Math.max(0, a) + Math.min(ALTO - 1, b)) / 2
      const max = ALTO / 2 - FILAS_COMPACTO // última fila inicial posible
      r = Math.max(0, Math.min(max, 4, Math.round((medio - FILAS_COMPACTO) / 2)))
    }
    cacheFila.set(nombre, r)
  }

  return r
}

// Modo vigente. En 'auto': compacto mientras haya escuderos en marcha y hasta
// AUTO_VUELTA_MS después de que regrese el último; si no, grande.
type Vista = 'grande' | 'compacto' | 'mini'
const ultimoRegreso = (list: readonly Card[]) =>
  list.reduce((n, c) => (c.status !== 'working' ? Math.max(n, c.endedAt ?? 0) : n), 0)
const enCampana = (list: readonly Card[], now: number, margen = 0) => {
  const fin = ultimoRegreso(list)

  return list.some(c => c.status === 'working') || (fin > 0 && now - fin < AUTO_VUELTA_MS + margen)
}
const vistaDe = (elegido: Modo, list: readonly Card[], now: number): Vista =>
  elegido === 'auto' ? (enCampana(list, now) ? 'compacto' : 'grande') : elegido

// Escudero (arte/escuderos.ts, 14 x 18 pixeles = 14 columnas x 9 filas): en
// marcha, al regresar (de rodillas con el pergamino) o en reposo; `tenue` lo
// apaga cuando ya terminó. Su modelo es solo un detalle de 1 o 2 pixeles.
const cacheEscudero = new Map<string, Tramo[][]>()
const tramosEscudero = (rol: Rol, pose: PoseEscudero, cuadro: number, model: string, tenue: boolean) => {
  const fam = family(model)
  const key = `${rol}:${pose}:${cuadro}:${fam}:${tenue ? 't' : ''}`
  const hit = cacheEscudero.get(key)
  if (hit) return hit
  const out = aTramos(cuadroEscudero(rol, cuadro, fam, pose), ESC_ANCHO, k => {
    const c = PALETA_ESCENAS[k]

    return c && tenue ? mezclar(c, PALETA.tarjeta, 0.55) : c
  })
  cacheEscudero.set(key, out)

  return out
}
// Estado del fundido a negro: al cambiar de escena se dibuja 1 cuadro en negro.
let escenaActual = ''
let escenaDesde = 0 // desde cuándo se ve la escena actual
// Herramientas de Isolde de los últimos 60 s, solo como tipo de escena (para el
// tiempo mínimo por escena); sin comandos, rutas ni resultados.
const usosRecientes: { at: number; k: Estado }[] = []
const escenaDeHerramienta = (tool: string): Estado =>
  READ_TOOLS.has(tool) ? 'leyendo' : EXEC_TOOLS.has(tool) ? 'ejecutando' : 'trabajando'
let fundidoHasta = 0

// Colores por familia de modelo.
const family = (model: string) => /opus/i.test(model)
  ? 'opus'
  : /sonnet/i.test(model)
    ? 'sonnet'
    : /haiku/i.test(model)
      ? 'haiku'
      : 'otro'
const FAMILY_COLOR: Record<string, string> = {
  opus: PALETA.modelo.opus,
  sonnet: PALETA.modelo.sonnet,
  haiku: PALETA.modelo.haiku,
  otro: PALETA.modelo.otros,
}
const colorOf = (model: string) => FAMILY_COLOR[family(model)] ?? PALETA.modelo.otros

// "claude-sonnet-5-5" -> "SONNET 5.5"; sin reconocerlo, el texto tal cual.
const modelName = (model: string) => {
  const m = model.match(/(opus|sonnet|haiku|fable)-?(\d+)?(?:-(\d{1,2}))?(?!\d)/i)
  if (!m) return model.toUpperCase()

  return [(m[1] ?? '').toUpperCase(), m[2] ? (m[3] ? `${m[2]}.${m[3]}` : m[2]) : '']
    .filter(Boolean)
    .join(' ')
}

const clock = (ms: number) => {
  const d = new Date(ms)
  const two = (n: number) => String(n).padStart(2, '0')

  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
}

const elapsed = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  const two = (n: number) => String(n).padStart(2, '0')

  return s >= 3600
    ? `${Math.floor(s / 3600)}h ${two(Math.floor((s % 3600) / 60))}m`
    : s >= 60
      ? `${Math.floor(s / 60)}m ${two(s % 60)}s`
      : `${s}s`
}

const fmtTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))

const SPARK = '▁▂▃▄▅▆▇'
const spark = (buckets: number[], width = 12) => {
  const tail = buckets.slice(-width)
  const cells = [...Array(width - tail.length).fill(0), ...tail] as number[]
  const top = Math.max(1, ...cells)

  return cells
    .map(v => (v <= 0 ? '▁' : (SPARK[Math.min(6, Math.ceil((v / top) * 6))] ?? '▁')))
    .join('')
}

// Eventos internos a texto claro (lo que se guarda en la crónica).
const REPORT_TEXT: Record<string, string> = {
  completed: 'entregó resultado',
  failed: 'terminó con error',
  stopped: 'fue detenido',
}

// Una fila de la crónica como frase: "Isolde usó Edit", "partió Maren Thorne
// (explorador)", "Maren Thorne regresó con su informe", "falló PowerShell".
// `rolDe` dice qué escudero de la Orden es cada tipo de agente.
const frase = (r: { who: string; what: string }, rolDe: (type: string) => string) => {
  if (r.who === 'mapa-agentes') return `mapa-agentes · ${r.what}`
  const yo = r.who === 'principal'
  const rol = yo ? '' : rolDe(r.who)
  const generico = rol === 'generico'
  const quien = yo ? 'Isolde' : generico ? `el escudero sin nombre (${r.who})` : etiqueta(rol)
  const uso = r.what.match(/^usó (.+)$/)?.[1]
  if (uso) return `${quien} usó ${uso}`
  const falla = r.what.match(/^falló (.+)$/)?.[1]
  if (falla) return yo ? `falló ${falla}` : `falló ${falla} (${generico ? r.who : etiqueta(rol)})`
  switch (r.what) {
    case 'inició tarea':
      return generico ? `partió un escudero sin nombre (${r.who})` : `partió ${etiqueta(rol)} (${r.who})`
    case 'entregó resultado':
      return `${quien} regresó con su informe`
    case 'terminó con error':
      return `${quien} regresó con heridas`
    case 'fue detenido':
      return `${quien} volvió antes de tiempo`
    case 'terminó':
      return `${quien} regresó`
    default:
      return `${quien} · ${r.what}`
  }
}

// Del encabezado de un archivo de agente se leen `name` y `model`; su `description`
// solo se mira para elegir el escudero (no se guarda). Nunca su prompt. No
// confundir con la `description` corta de cada lanzamiento (agent.spawn), que sí
// se muestra en la tarjeta, solo en memoria.
const header = (text: string, file: string, folder: string): AgentDef => {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? ''
  const pick = (k: string) =>
    block
      .match(new RegExp(`^${k}:\\s*(.+)$`, 'm'))?.[1]
      ?.trim()
      .replace(/^["']|["']$/g, '')
  const name = pick('name') ?? file.replace(/\.md$/i, '')
  const prefix = name.match(/^([A-Za-z0-9]+)[-_:.]/)?.[1]

  return {
    name,
    model: pick('model') ?? 'hereda',
    group: folder || prefix || 'general',
    rol: rolPorNombre(name) ?? rolPorClaves(pick('description') ?? '') ?? 'generico',
  }
}
let stopTick: { cancel: () => void } | undefined

const safe = async (work: () => Promise<unknown>) => {
  try {
    await work()
  } catch {
    // Observar nunca debe afectar al evento.
  }
}

// Los átomos guardan JSON: un Map se vuelve {} y un Object.create(null) se pierde
// al releer. Por eso los contadores por nombre externo (herramienta, subagente)
// se leen solo por clave propia: "constructor" o "__proto__" no leen el prototipo.
const propio = (o: Record<string, number>, k: string): number =>
  Object.prototype.hasOwnProperty.call(o, k) ? (o[k] ?? 0) : 0
const sumar = (o: Record<string, number>, k: string): Record<string, number> => ({
  ...o,
  [k]: propio(o, k) + 1,
})

// Tope de tarjetas: solo se descartan las que ya regresaron (las más antiguas
// primero). Un escudero en marcha nunca se descarta.
const recortar = (list: Card[]): Card[] => {
  let sobran = list.length - MAX_CARDS
  if (sobran <= 0) return list

  return list.filter(c => {
    if (sobran > 0 && c.status !== 'working') {
      sobran--

      return false
    }

    return true
  })
}

const note = ($: Dollar, who: string, what: string) =>
  $.clock.now().then(at =>
    update($, log, rows => [...rows, { at, who, what }].slice(-MAX_LOG)),
  )

// Si el código del mod falla, el error queda solo en el registro del panel
// (nombre del error, sin su mensaje) y el evento sigue su curso.
const fail = async ($: Dollar, err: unknown) => {
  try {
    await note($, 'mapa-agentes', `error: ${err instanceof Error ? err.name : 'desconocido'}`)
  } catch {
    // Ni siquiera el registro del error puede afectar al evento.
  }
}

// Si la lectura de la API falla, el panel sigue vivo: el error se anota en la
// crónica (solo su nombre, sin mensaje) y solo cuando cambia, para no llenarla.
const fallas = new Map<string, string>()
const sincronizar = async ($: Dollar, que: string, work: () => Promise<void>) => {
  try {
    await work()
    fallas.delete(que)
  } catch (err) {
    const nombre = err instanceof Error ? err.name : 'desconocido'
    if (fallas.get(que) === nombre) return
    fallas.set(que, nombre)
    await safe(() => note($, 'mapa-agentes', `error al leer ${que}: ${nombre}`))
  }
}

const loadDefs = async ($: Dollar) => {
  // `||` y no `??`: una variable vacía también cuenta como ausente.
  const home =
    (await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || ''
  const root = await $.session.root()
  const found = new Map<string, AgentDef>()
  const scan = async (dir: string, folder: string, depth: number) => {
    const entries = await $.fs.list(dir).catch(() => [])
    for (const entry of entries) {
      if (entry.kind === 'file') {
        if (!/\.md$/i.test(entry.name)) continue
        const text = await $.fs
          .read(`${dir}/${entry.name}`, { length: 4000 })
          .catch(() => '')
        const def = header(text, entry.name, folder)
        found.set(def.name, def) // el del proyecto pisa al del usuario
      } else if (depth < 1) {
        await scan(`${dir}/${entry.name}`, entry.name, depth + 1)
      }
    }
  }
  // Sin carpeta de usuario (o sin raíz) no se escanea "/.claude/agents".
  const dirs = [home, root].filter(d => d !== '').map(d => `${d}/.claude/agents`)
  for (const dir of dirs) {
    await scan(dir, '', 0)
  }
  await update($, defs, () => [...found.values()])
}

// Los tokens por subagente solo se muestran porque la API los entrega
// (`$.agent.list()` -> `tokenCount`); si no hay dato, la tarjeta no los muestra.
const syncTokens = async ($: Dollar) => {
  const infos = await $.agent.list()
  const byId = new Map(infos.map(i => [i.id, i]))
  const current = await read($, cards)
  const changed = current.some(c => {
    const i = byId.get(c.id)

    return (
      i !== undefined &&
      i.tokenCount > 0 &&
      (i.tokenCount !== c.tokens || (i.contextWindowSize ?? null) !== c.window)
    )
  })
  if (!changed) return
  await update($, cards, list =>
    list.map(c => {
      const i = byId.get(c.id)

      return i !== undefined && i.tokenCount > 0
        ? { ...c, tokens: i.tokenCount, window: i.contextWindowSize ?? c.window }
        : c
    }),
  )
}

// Avisos de contexto: a 60% una línea en la crónica y a 80% un toast en la barra.
// Cada uno sale una sola vez; se rearma cuando el contexto baja (/clear o compactar).
const avisar = async ($: Dollar, pct: number) => {
  const a = await read($, avisos)
  const n: Avisos = {
    u60: pct >= 60 ? true : pct < 60 - HISTERESIS ? false : a.u60,
    u80: pct >= 80 ? true : pct < 80 - HISTERESIS ? false : a.u80,
  }
  if (n.u60 === a.u60 && n.u80 === a.u80) return
  await update($, avisos, () => n)
  if (n.u60 && !a.u60) await note($, 'mapa-agentes', AVISO_CRONICA)
  if (n.u80 && !a.u80) await $.ui.toast(AVISO_ALERTA, { place: 'bar', key: 'contexto', timeoutMs: 20000 })
}

// El "contexto N%" del agente principal solo se muestra si la API entrega los
// tokens (`$.session.usage().context.tokens`); si no, queda en null y se omite.
// Una sola llamada a usage por ciclo: con breakdown 'summary' (estimación local,
// sin red) solo cuando toca refrescar la ventana de autocompactación.
const syncContext = async ($: Dollar) => {
  const at = await $.clock.now()
  const refrescar = at - ventanaAt >= REFRESCO_VENTANA_MS
  const uso = await $.session.usage(refrescar ? { breakdown: 'summary' } : undefined)
  if (refrescar) {
    ventanaAt = at
    const w = uso.context.breakdown?.rawMaxTokens
    ventanaAuto = w !== undefined && w > 0 ? w : VENTANA_AUTO
  }
  const tokens = uso.context.tokens
  const real = tokens === undefined ? null : Math.min(100, Math.round((tokens / ventanaAuto) * 100))
  const simulado = await read($, sim)
  const percent = simulado ?? real
  if ((await read($, ctx)) !== percent) await update($, ctx, () => percent)
  await avisar($, percent ?? 0)
}

const finish = async (
  $: Dollar,
  id: string,
  status: Card['status'],
  what: string,
) => {
  const at = await $.clock.now()
  let type = ''
  await update($, cards, list =>
    list.map(c => {
      if (c.id !== id || c.status !== 'working') return c
      type = c.type

      return { ...c, status, endedAt: at, tool: null, toolId: null }
    }),
  )
  if (!type) return
  await note($, type, what)
  await update($, returned, () => ({ from: type, what, at, id }))
}

// Un solo temporizador ($.clock.every). Cada pulso decide si redibuja: con
// animación en curso (algo trabajando o un efecto) a ~3 cuadros por segundo; si
// todo está en espera, a 1 por segundo (solo para el parpadeo); y nunca si el
// panel está oculto. Escribir `tick` redibuja solo a quienes lo leen: el panel
// de este mod, no Claude Code.
let lastDraw = 0
let lastSync = 0
let visible = true
let visibleAt = 0

const frame = async ($: Dollar) => {
  const at = await $.clock.now()
  if (at - lastSync >= 1000) {
    lastSync = at
    await sincronizar($, 'tokens', () => syncTokens($))
    await sincronizar($, 'contexto', () => syncContext($))
  }
  const m = await read($, main)
  const list = await read($, cards)
  const back = await read($, returned)
  const err = await read($, errAt)
  const run = await read($, demo)
  const elegido = await read($, modo)
  // La demo termina sola al acabar el ciclo y vuelve al modo normal.
  if (run !== null && at - run.at >= ESTADOS.length * DEMO_STEP_MS) {
    await update($, demo, () => null)
  }
  const busy =
    run !== null ||
    (ANIMACIONES &&
      (m.status === 'trabajando' ||
        (err > 0 && at - err < ERROR_MS) ||
        at < fundidoHasta + FAST_MS || // tras el fundido a negro, dibujar la escena nueva
        // En auto, dibuja a tiempo el regreso a grande, 5 s después del último.
        (elegido === 'auto' && enCampana(list, at, FAST_MS)) ||
        // Fuego vivo: mientras se ve "descansando", el fuego anima a 4 cuadros
        // por segundo aunque todo lo demás esté en reposo (solo con el panel visible).
        // En mini no hay escena que animar.
        (escenaActual === 'descansando' && vistaDe(elegido, list, at) !== 'mini') ||
        list.some(c => c.status === 'working' || at - c.startedAt < FLASH_MS) ||
        (back !== null && at - back.at < RETURN_MS)))
  if (!busy && at - lastDraw < IDLE_MS) return
  if (at - visibleAt >= 1000) {
    visibleAt = at
    visible = (await $.ui.panes()).some(p => p.id === PANE)
  }
  if (!visible) return // panel oculto: no se anima
  lastDraw = at
  await update($, tick, n => n + 1)
}

const startTick = ($: Dollar) => {
  if (stopTick) return
  stopTick = $.clock.every(FAST_MS, () => {
    void safe(() => frame($))
  })
}

// Sin panel no hay nada que animar: se detiene al cerrarlo o al terminar la sesión.
const stopTimer = () => {
  stopTick?.cancel()
  stopTick = undefined
}
const panelAbierto = async ($: Dollar) => (await $.ui.panes()).some(p => p.id === PANE)

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await safe(async () => {
      await $.command.register({
        name: 'mapa',
        description:
          'Muestra u oculta el panel mapa-agentes; "/mapa grande|compacto|mini|auto" cambia su tamaño; "/mapa demo" muestra a Isolde en sus 8 escenas',
      })
      const model = await $.session.model()
      await update($, main, m => ({ ...m, model }))
      if ((await read($, t0)) === 0) {
        const at = await $.clock.now()
        await update($, t0, () => at)
      }
      await loadDefs($)
      startTick($)
      // Sin esperar la respuesta, pero sin dejar un rechazo sin manejar.
      void $.ui
        .open({
          id: PANE,
          title: 'Mapa de agentes',
          backgroundColor: BG,
          columns: 120,
        })
        .catch(err => fail($, err))
    })

    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'mapa' }, async ($, e) => {
    // "/mapa demo": Isolde recorre sus escenas y un escudero de ejemplo camina y
    // entrega; solo cambia lo que dibuja el panel (no ejecuta nada).
    if (e.args.trim().toLowerCase() === 'demo') {
      if ((await read($, demo)) !== null) {
        await update($, demo, () => null)

        return { text: 'Demo de Isolde detenida.' }
      }
      const at = await $.clock.now()
      await update($, demo, () => ({ at }))
      visibleAt = 0 // vuelve a comprobar si el panel está visible
      const shown = (await $.ui.panes()).some(p => p.id === PANE)
      if (!shown) {
        await $.ui.open({
          id: PANE,
          title: 'Mapa de agentes',
          backgroundColor: BG,
          columns: 120,
        })
      }

      return {
        text: `Demo de Isolde: ${ESTADOS.length} escenas, ${DEMO_STEP_MS / 1000} s cada una. Escribe /mapa demo para detenerla.`,
      }
    }
    // "/mapa contexto N" (0 a 100): simula ese porcentaje para probar los avisos sin
    // llenar el contexto; "/mapa contexto" sin número vuelve al valor real.
    const simulacion = e.args.trim().toLowerCase().match(/^contexto(?:\s+(\d{1,3}))?$/)
    if (simulacion) {
      const n = simulacion[1] === undefined ? null : Math.min(100, Number(simulacion[1]))
      await update($, sim, () => n)
      lastSync = 0 // aplica en el próximo pulso
      lastDraw = 0

      return {
        text:
          n === null
            ? 'Contexto simulado quitado: se muestra el valor real.'
            : `Contexto simulado en ${n}%. "/mapa contexto" vuelve al valor real.`,
      }
    }
    // "/mapa grande|compacto|mini|auto": cambia el tamaño (dura hasta cambiarlo o
    // cerrar la sesión). No abre ni cierra el panel.
    const pedido = e.args.trim().toLowerCase()
    if (pedido !== '') {
      const nuevo = MODOS.find(x => x === pedido)
      if (nuevo === undefined) {
        return { text: `Modo desconocido: "${pedido}". Usa /mapa grande, compacto, mini, auto o demo; /mapa solo muestra u oculta el panel.` }
      }
      await update($, modo, () => nuevo)
      const oculto = !(await $.ui.panes()).some(p => p.id === PANE)

      return {
        text: `Panel mapa-agentes en modo ${nuevo}.${oculto ? ' Está oculto: /mapa lo muestra.' : ''}`,
      }
    }
    const isUp = (await $.ui.panes()).some(p => p.id === PANE)
    if (isUp) {
      await $.ui.close({ id: PANE })

      return { text: 'Panel mapa-agentes oculto.' }
    }
    await $.ui.open({
      id: PANE,
      title: 'Mapa de agentes',
      backgroundColor: BG,
      columns: 120,
    })

    return { text: 'Panel mapa-agentes visible.' }
  }).catch(() => ({ text: 'No se pudo cambiar el panel mapa-agentes.' }))

  // El temporizador sigue al panel: arranca cuando se abre y se detiene cuando se
  // cierra (la persona, /mapa o el motor) o cuando termina la sesión.
  on('ui.open', async ($, e, next) => {
    const opened = await next(e)
    await safe(async () => {
      if (e.id === PANE && (await panelAbierto($))) startTick($)
    })

    return opened
  }).catch(($, e, next) => next(e))

  on('ui.close', async ($, e, next) => {
    const closed = await next(e)
    await safe(async () => {
      if (e.id === PANE && !(await panelAbierto($))) stopTimer()
    })

    return closed
  }).catch(($, e, next) => next(e))

  on('session.end', async ($, e, next) => {
    await safe(async () => stopTimer())

    return next(e)
  }).catch(($, e, next) => next(e))

  on('session.state', async ($, e, next) => {
    await safe(() =>
      update($, main, m => ({
        ...m,
        status: (e.status === 'busy'
          ? 'trabajando'
          : e.status === 'waiting'
            ? 'esperando'
            : 'inactivo') as Main['status'],
      })),
    )

    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.start', async ($, e, next) => {
    if (!e.agentId) {
      await safe(async () => {
        const model = await $.session.model()
        await update($, main, m => ({ ...m, model }))
      })
    }

    return next(e)
  }).catch(($, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    // Solo el nombre de la herramienta: ni comando ni ruta ni contenido.
    // SubagentHandback es un evento interno: no se cuenta ni aparece como
    // herramienta; su aviso en el registro ("entregó resultado") lo escribe
    // agent.report.
    if (INTERNAL_TOOLS.has(e.tool)) return next(e)
    let who = 'principal'
    try {
      // Cuenta TODAS las herramientas, dinámicamente: principal y subagentes.
      await update($, counts, c => sumar(c, e.tool))
      if (e.agentId) {
        const id = e.agentId
        const at = await $.clock.now()
        const found = (await read($, cards)).find(c => c.id === id)
        who = found?.type ?? 'subagente'
        await update($, cards, list =>
          list.map(c => {
            if (c.id !== id) return c
            const idx = Math.min(199, Math.max(0, Math.floor((at - c.startedAt) / BUCKET_MS)))
            const buckets = [...c.buckets]
            while (buckets.length <= idx) buckets.push(0)
            buckets[idx] = (buckets[idx] ?? 0) + 1

            return { ...c, tool: e.tool, toolId: e.tool_use_id, buckets }
          }),
        )
      } else {
        const at = await $.clock.now()
        usosRecientes.push({ at, k: escenaDeHerramienta(e.tool) })
        while (usosRecientes.length > 0 && at - (usosRecientes[0]?.at ?? at) > 60000) usosRecientes.shift()
        await update($, main, m => ({
          ...m,
          tool: e.tool,
          toolId: e.tool_use_id,
        }))
      }
      await note($, who, `usó ${e.tool}`)
    } catch (err) {
      await fail($, err)
    }
    try {
      const result = await next(e)
      try {
        // Solo el indicador de error de la herramienta; nunca el texto del
        // resultado. Queda en la crónica ("falló PowerShell") y, si es de
        // Isolde (el agente principal), activa la escena "herida".
        if ('isError' in result && result.isError === true) {
          await note($, who, `falló ${e.tool}`)
          if (!e.agentId) {
            const at = await $.clock.now()
            await update($, errAt, () => at)
          }
        }
      } catch (err) {
        await fail($, err)
      }

      return result
    } finally {
      try {
        if (e.agentId) {
          const id = e.agentId
          await update($, cards, list =>
            list.map(c =>
              c.id === id && c.toolId === e.tool_use_id
                ? { ...c, tool: null, toolId: null }
                : c,
            ),
          )
        } else {
          await update($, main, m =>
            m.toolId === e.tool_use_id ? { ...m, tool: null, toolId: null } : m,
          )
        }
      } catch (err) {
        await fail($, err)
      }
    }
  }).catch(($, e, next) => next(e))

  on('agent.spawn', async ($, e, next) => {
    const started = await next(e)
    try {
      if (!('agentId' in started) || !started.agentId) return started
      const id = started.agentId
      const at = await $.clock.now()
      const card: Card = {
        id,
        type: e.subagentType,
        model: started.model,
        description: e.description,
        startedAt: at,
        endedAt: null,
        status: 'working',
        tool: null,
        toolId: null,
        buckets: [],
        tokens: null,
        window: null,
      }
      await update($, cards, list => recortar([...list, card]))
      await update($, invoked, n => sumar(n, e.subagentType))
      await note($, e.subagentType, 'inició tarea')
      if (await panelAbierto($)) startTick($)
    } catch (err) {
      await fail($, err)
    }

    return started
  }).catch(($, e, next) => next(e))

  on('agent.report', async ($, e, next) => {
    const delivered = await next(e)
    try {
      await finish(
        $,
        e.agentId,
        e.status === 'completed' ? 'done' : e.status === 'failed' ? 'failed' : 'stopped',
        REPORT_TEXT[e.status] ?? 'terminó',
      )
    } catch (err) {
      await fail($, err)
    }

    return delivered
  }).catch(($, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    const id = e.agentId
    if (id) await safe(() => finish($, id, 'done', 'terminó'))

    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const now = await $.clock.now()
    const m = await read($, main)
    const c = await read($, counts)
    const inv = await read($, invoked)
    const available = await read($, defs)
    const realCards = await read($, cards)
    const rows = await read($, log)
    const realBack = await read($, returned)
    const start = await read($, t0)
    const context = await read($, ctx)
    const errorAt = await read($, errAt)
    const demoRun = await read($, demo)
    const elegido = await read($, modo)
    await read($, tick) // se redibuja con el reloj
    const vista = vistaDe(elegido, realCards, now)
    const limites = LIMITES[vista]

    // Anchos: un Pane se dibuja en `e.props.bodyColumns` celdas (el cuerpo del
    // panel, más angosto que la terminal cuando está acoplado al lado del chat);
    // `e.viewport.columns` es la superficie entera y no sirve para esto.
    const cols = Math.max(24, e.props.bodyColumns || e.viewport?.columns || 80)
    const util = cols - 2 // el Box raíz tiene paddingX 1
    const wide = cols >= WIDE
    // En dos columnas, cada caja tiene un ancho en celdas (no en %), para que la
    // suma con el gap de 1 nunca pase del panel.
    const anchoPrincipal = wide ? Math.floor((util - 1) * 0.45) : util
    const anchoArsenal = wide ? util - 1 - anchoPrincipal : util
    const anchoCuartel = wide ? Math.floor((util - 1) * 0.34) : util
    const anchoCampana = wide ? util - 1 - anchoCuartel : util
    const perRow = anchoCampana >= 120 ? 3 : anchoCampana >= 80 ? 2 : 1
    const anchoTarjeta = Math.floor((anchoCampana - (perRow - 1)) / perRow)
    // Interior de la tarjeta de la heroína: menos borde (2) y paddingX 1 x 2.
    const interior = anchoPrincipal - 4
    const retrato = interior < ANCHO
    const mc = colorOf(m.model)
    const anim = ANIMACIONES
    const phase = anim ? Math.floor(now / FAST_MS) : 0
    const beat = anim && Math.floor(now / 600) % 2 === 1

    // --- /mapa demo: escena en curso y un escudero de ejemplo ---
    const demoIdx = demoRun ? Math.floor((now - demoRun.at) / DEMO_STEP_MS) : -1
    const demoState: Estado | undefined =
      demoRun && demoIdx >= 0 && demoIdx < ESTADOS.length ? ESTADOS[demoIdx] : undefined
    const demoStepAt = demoRun ? demoRun.at + Math.max(0, demoIdx) * DEMO_STEP_MS : 0
    // Tres escuderos de ejemplo salen y regresan en distintos momentos (24 s en
    // total). No existen: solo los dibuja el panel.
    const DEMO_ESCUDEROS = [
      { id: 'demo-1', type: 'explorador', model: 'haiku', description: 'recorre la carpeta arte', sale: 0, vuelve: 18000 },
      { id: 'demo-2', type: 'escriba', model: 'sonnet', description: 'resume el README', sale: 1500, vuelve: 10000 },
      { id: 'demo-3', type: 'general-purpose', model: 'opus', description: 'prepara la campaña', sale: 4000, vuelve: 15000 },
    ]
    const demoT = demoRun ? now - demoRun.at : -1
    const demoCards: Card[] =
      demoState === undefined || !demoRun
        ? []
        : DEMO_ESCUDEROS.filter(d => demoT >= d.sale).map(d => {
            const hecho = demoT >= d.vuelve
            const vivo = Math.min(demoT, d.vuelve) - d.sale

            return {
              id: d.id,
              type: d.type,
              model: d.model,
              description: d.description,
              startedAt: demoRun.at + d.sale,
              endedAt: hecho ? demoRun.at + d.vuelve : null,
              status: hecho ? 'done' : 'working',
              tool: hecho ? null : 'Read',
              toolId: null,
              buckets: [1, 2, 3, 2, 4, 3, 5, 2, 3, 4, 2, 1].slice(0, Math.max(1, Math.min(12, Math.floor(vivo / BUCKET_MS) + 1))),
              tokens: 800 + Math.floor(vivo / 10),
              window: 200000,
            }
          })
    const running = demoCards.length ? [...demoCards, ...realCards] : realCards
    // En la demo, el último que regresó hace menos de RETURN_MS.
    const demoVuelta = DEMO_ESCUDEROS.filter(d => demoT >= d.vuelve && demoT - d.vuelve < RETURN_MS).pop()
    const back = demoState
      ? demoVuelta && demoRun
        ? { from: demoVuelta.type, what: 'entregó resultado', at: demoRun.at + demoVuelta.vuelve, id: demoVuelta.id }
        : demoState === 'celebrando'
          ? { from: 'explorador', what: 'entregó resultado', at: demoStepAt, id: 'demo-1' }
          : null
      : realBack
    // Qué escudero de la Orden es cada tipo de agente.
    const rolDe = (type: string): Rol =>
      (rolPorNombre(type) ?? (available.find(d => d.name === type)?.rol as Rol | undefined) ?? 'generico')
    const active = running.filter(a => a.status === 'working')
    const sessionTokens = running.reduce((n, a) => n + (a.tokens ?? 0), 0)
    const callsOf = (a: Card) => a.buckets.reduce((n, v) => n + v, 0)

    const title = (text: string, color: string = PALETA.destacado) => (
      <Text bold color={color} wrap="truncate-end">
        ══ {text} ══
      </Text>
    )
    // Separador ═ del ancho exacto del espacio útil del panel.
    const separador = (
      <Text color={PALETA.hierro} wrap="truncate-end">
        {'═'.repeat(util)}
      </Text>
    )
    // Cada fila de pixeles es UN Text, del ancho exacto, que nunca se envuelve.
    const dibujo = (lineas: Tramo[][]) =>
      lineas.map((linea, y) => (
        <Text key={`f${y}`} wrap="truncate-end">
          {linea.map((x, i) => (
            <Text key={`t${i}`} color={x.fg} backgroundColor={x.bg}>
              {x.t}
            </Text>
          ))}
        </Text>
      ))

    // --- Encabezado y leyenda ---
    const headerBox = (
      <Box flexDirection="column">
        <Text bold color={PALETA.texto} wrap="truncate-end">
          LA ORDEN · MAPA DE AGENTES · <Text color={PALETA.principal}>{modelName(m.model)}</Text>{' '}
          COMANDA · {running.length} ESCUDEROS
        </Text>
        <Text wrap="truncate-end">
          <Text color={PALETA.modelo.opus}>■ opus</Text>
          {'   '}
          <Text color={PALETA.modelo.sonnet}>■ sonnet</Text>
          {'   '}
          <Text color={PALETA.modelo.haiku}>■ haiku</Text>
          {'   '}
          <Text color={PALETA.herramientas}>■ herramientas</Text>
        </Text>
        {separador}
      </Box>
    )

    // --- Escena de Isolde: error > celebrando > delegando > según la herramienta
    // (leyendo, ejecutando, trabajando) > pensando > descansando ---
    // Con 80% de contexto o más, en reposo Isolde "piensa" (el aviso de /guardar).
    let deseado: Estado = (context ?? 0) >= 80 ? 'pensando' : 'descansando'
    let desde = 0 // inicio de las escenas que se ven una vez (victoria, herida)
    if (errorAt > 0 && now - errorAt < ERROR_MS) {
      deseado = 'error'
      desde = errorAt
    } else if (back !== null && now - back.at < CELEBRATE_MS) {
      deseado = 'celebrando'
      desde = back.at
    } else if (active.length > 0) deseado = 'delegando'
    else if (m.status === 'trabajando') deseado = m.tool ? escenaDeHerramienta(m.tool) : 'pensando'
    // Cada escena dura al menos MIN_ESCENA_MS aunque cambie la herramienta.
    // "herida" y "victoria" interrumpen de inmediato y, al terminar, se vuelve
    // al estado actual. Al cumplirse el mínimo, si en ese intervalo hubo
    // herramientas de distintos tipos, se muestra la que más se usó.
    const previa = escenaActual === '' ? undefined : (escenaActual as Estado)
    let state: Estado = deseado
    if (demoState) {
      state = demoState
      desde = demoStepAt
    } else if (
      previa !== undefined &&
      previa !== deseado &&
      deseado !== 'error' &&
      deseado !== 'celebrando' &&
      previa !== 'error' &&
      previa !== 'celebrando'
    ) {
      if (now - escenaDesde < MIN_ESCENA_MS) state = previa
      else if (deseado !== 'delegando' && deseado !== 'descansando') {
        const cuenta = new Map<Estado, number>()
        for (const u of usosRecientes)
          if (u.at >= escenaDesde) cuenta.set(u.k, (cuenta.get(u.k) ?? 0) + 1)
        const max = Math.max(0, ...cuenta.values())
        if (max > 0 && (cuenta.get(deseado) ?? 0) < max)
          state = [...cuenta.entries()].find(([, n]) => n === max)?.[0] ?? deseado
        if (state === previa) escenaDesde = now // sigue la misma: nuevo intervalo
      }
    }
    const errFlash = state === 'error'
    // Fundido a negro de 1 cuadro al cambiar de escena.
    if (state !== escenaActual) {
      if (anim && escenaActual !== '') fundidoHasta = now + FAST_MS
      escenaActual = state
      escenaDesde = now
    }
    const fundido = anim && now < fundidoHasta
    const unaVez = state === 'celebrando' || state === 'error'
    const cuadro = !anim
      ? 0
      : unaVez && !demoState
        ? Math.min(cuadrosEscena(state) - 1, Math.max(0, Math.floor((now - desde) / FAST_MS)))
        : unaVez
          ? Math.max(0, Math.floor((now - desde) / FAST_MS))
          : phase
    // Ancho de la escena = mínimo(interior de la tarjeta, ancho máximo de la
    // escena extendida); con menos de 40, retrato de 24 (nunca menos).
    const anchoEscena = retrato ? RETRATO : Math.min(interior, ESCENA_MAX)
    // Mini no dibuja escena; compacto recorta una franja de la misma escena.
    const completa =
      vista === 'mini'
        ? []
        : fundido
          ? Array.from({ length: ALTO / 2 }, () => [{ t: ' '.repeat(anchoEscena), bg: PALETA.negro }])
          : tramosEscena(state, cuadro, retrato, anchoEscena)
    const escena =
      vista === 'compacto'
        ? completa.slice(filaCompacto(state), filaCompacto(state) + FILAS_COMPACTO)
        : completa

    // --- Tarjeta de la heroína ---
    const mainCard = (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor={errFlash && phase % 2 === 0 ? PALETA.alerta : PALETA.principalTenue}
        backgroundColor={PALETA.tarjeta}
        paddingX={1}
        width={anchoPrincipal}
      >
        <Box flexDirection="column" alignItems="center" backgroundColor={PALETA_ESCENAS['0'] ?? PALETA.negro}>
          {dibujo(escena)}
        </Box>
        <Text bold color={PALETA.destacado}>
          Isolde Duskhold
        </Text>
        <Text color={PALETA.tenue} wrap="truncate-end">la Juramentada de Ceniza</Text>
        <Text color={mc} wrap="truncate-end">{m.model}</Text>
        <Text color={PALETA.texto} wrap="truncate-end">
          ahora: <Text color={PALETA.principal}>{m.tool ?? '—'}</Text>
        </Text>
        {context !== null && (
          <Text color={PALETA.texto} wrap="truncate-end">
            contexto{' '}
            <Text color={context >= 80 ? PALETA.alerta : context >= 60 ? PALETA.destacado : PALETA.principal}>
              {context}%
            </Text>{' '}
            de {abreviar(ventanaAuto)}
          </Text>
        )}
        <Text color={PALETA.tenue} wrap="truncate-end">
          estado: <Text color={PALETA.texto}>{ESTADO_TEXTO[state]}</Text>
          {demoState !== undefined && (
            <Text color={PALETA.destacado}>
              {' '}
              · demo {demoIdx + 1}/{ESTADOS.length}
            </Text>
          )}
        </Text>
      </Box>
    )

    // En mini, el estado de Isolde es una sola línea y el arsenal usa todo el ancho.
    const lineaIsolde = (
      <Text color={PALETA.tenue} wrap="truncate-end">
        <Text bold color={PALETA.destacado}>Isolde</Text> · <Text color={PALETA.texto}>{ESTADO_TEXTO[state]}</Text>
        {demoState !== undefined && (
          <Text color={PALETA.destacado}>
            {' '}
            · demo {demoIdx + 1}/{ESTADOS.length}
          </Text>
        )}
      </Text>
    )
    const anchoArsenalVista = vista === 'mini' ? util : anchoArsenal

    // --- ARSENAL: todas las herramientas con uso, de mayor a menor ---
    const used = Object.entries(c)
      .filter(([t, n]) => n > 0 && !INTERNAL_TOOLS.has(t))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    const top = Math.max(1, ...used.map(([, n]) => n))
    const totalCalls = used.reduce((s, [, n]) => s + n, 0)
    const nameW = Math.max(6, ...used.map(([t]) => t.length))
    const current = [
      ...new Set([...(m.tool ? [m.tool] : []), ...active.flatMap(a => (a.tool ? [a.tool] : []))]),
    ]
    // La herramienta en uso late. `dimColor` en la terminal pinta con el gris del tema
    // (la barra más larga, casi siempre la primera, se veía gris): el latido es el
    // mismo color mezclado con el fondo de la tarjeta.
    const barra = (color: string, late: boolean) => (late ? mezclar(color, PALETA.tarjeta, 0.5) : color)
    const toolsCard = (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor={PALETA.hierro}
        backgroundColor={PALETA.tarjeta}
        paddingX={1}
        width={anchoArsenalVista}
      >
        <Box justifyContent="space-between">
          {title('ARSENAL')}
          <Text color={PALETA.texto} wrap="truncate-end">llamadas {totalCalls}</Text>
        </Box>
        {used.length === 0 && <Text color={PALETA.tenue} wrap="truncate-end">Sin uso todavía.</Text>}
        {used.map(([t, n], i) => (
          <Text key={t} color={PALETA.texto} wrap="truncate-end">
            {t.padEnd(nameW)}{' '}
            <Text
              color={barra(PALETA.barras[i % PALETA.barras.length] ?? PALETA.principal, beat && current.includes(t))}
            >
              {'█'.repeat(Math.max(1, Math.round((n / top) * 16)))}
            </Text>{' '}
            ×{n} <Text color={PALETA.destacado}>{Math.round((n / Math.max(1, totalCalls)) * 100)}%</Text>
          </Text>
        ))}
        <Text color={PALETA.tenue} wrap="truncate-end">
          en uso →{' '}
          <Text color={PALETA.principal}>{current.length ? current.join(', ') : '—'}</Text>
        </Text>
      </Box>
    )

    // --- CUARTEL: agentes disponibles, agrupados ---
    const known = new Set(available.map(a => a.name))
    const extra: AgentDef[] = Object.keys(inv)
      .filter(n => !known.has(n))
      .map(n => ({ name: n, model: '—', group: 'integrados', rol: rolDe(n) }))
    const all = [...available, ...extra]
    const groups = new Map<string, AgentDef[]>()
    for (const a of all) groups.set(a.group, [...(groups.get(a.group) ?? []), a])
    const availableBox = (
      <Box
        flexDirection="column"
        borderStyle="round"
        borderColor={PALETA.hierro}
        backgroundColor={PALETA.tarjeta}
        paddingX={1}
        width={anchoCuartel}
      >
        {title(`CUARTEL · ${all.length}`)}
        {all.length === 0 && <Text color={PALETA.tenue} wrap="truncate-end">Sin agentes definidos.</Text>}
        {[...groups.entries()].map(([g, list], gi) => {
          const cat = PALETA.categorias[gi % PALETA.categorias.length] ?? PALETA.destacado

          return (
            <Box key={g} flexDirection="column" marginTop={1}>
              <Text bold color={cat}>
                {g.toUpperCase()}
              </Text>
              {list.map(a => {
                const n = propio(inv, a.name)
                const tono = n > 0 ? PALETA.principal : PALETA.tenue
                const rol = (a.rol || rolDe(a.name)) as Rol

                return (
                  <Box key={a.name} justifyContent="space-between" gap={1}>
                    <Text color={tono} wrap="truncate-end">
                      <Text color={n > 0 ? PALETA.destacado : PALETA.tenue}>{ICONO_ROL[rol] ?? '·'}</Text> {a.name}
                      <Text color={PALETA.tenue}> · {etiqueta(rol)}</Text>
                      {n > 0 && <Text color={PALETA.destacado}> ×{n}</Text>}
                    </Text>
                    <Text color={tono} wrap="truncate-end">{a.model === '—' ? '—' : modelName(a.model)}</Text>
                  </Box>
                )
              })}
            </Box>
          )
        })}
      </Box>
    )

    // --- EN CAMPAÑA: escuderos en tarjetas ---
    // Los que están en marcha se muestran SIEMPRE; el tope de 4 solo recorta a los
    // que ya regresaron (los más recientes primero) y el resto se resume en una línea.
    const enMarcha = running.filter(a => a.status === 'working').sort((x, y) => x.startedAt - y.startedAt)
    const regresados = running
      .filter(a => a.status !== 'working')
      .sort((x, y) => (y.endedAt ?? 0) - (x.endedAt ?? 0))
    const visibles = [
      ...enMarcha,
      ...regresados.slice(0, Math.max(0, limites.tarjetas - enMarcha.length)),
    ]
    const ocultos = running.length - visibles.length
    const chunks: Card[][] = []
    for (let i = 0; i < visibles.length; i += perRow) chunks.push(visibles.slice(i, i + perRow))
    const lit = back !== null && now - back.at < RETURN_MS
    // La API no da el avance de una tarea: mientras trabaja, la barra muestra
    // cuánto de su ventana de contexto lleva usada (si se conoce) y, si no, un
    // tramo que se desplaza con el reloj; al terminar queda llena.
    const BAR = 12
    const progress = (a: Card, working: boolean) => {
      if (!working) return '█'.repeat(BAR)
      if (a.tokens !== null && a.window)
        return '█'.repeat(Math.max(1, Math.round(Math.min(1, a.tokens / a.window) * BAR))).padEnd(BAR, '░')
      const at = Math.floor((now - a.startedAt) / 1000) % BAR

      return Array.from({ length: BAR }, (_, i) => (i >= at && i < at + 3 ? '█' : '░')).join('')
    }
    // Texto de la tarjeta: ancho menos borde (2), paddingX (2), escudero y margen.
    const anchoTexto = Math.max(1, anchoTarjeta - 4 - ESC_ANCHO - 1)
    const runningBox = (
      <Box flexDirection="column" width={anchoCampana}>
        {title(`EN CAMPAÑA · ${active.length}`)}
        {running.length === 0 && <Text color={PALETA.tenue} wrap="truncate-end">Ningún escudero ha partido.</Text>}
        {chunks.map((row, ri) => (
          <Box key={`r${ri}`} flexDirection="row" gap={1}>
            {row.map(a => {
              const working = a.status === 'working'
              const end = a.endedAt ?? now
              const entregando = back !== null && back.id === a.id && now - back.at < RETURN_MS
              const rol = rolDe(a.type)
              const f = ficha(rol)
              const pose: PoseEscudero = working ? 'marcha' : entregando ? 'regresa' : 'reposo'
              const escudero = tramosEscudero(rol, pose, anim ? phase : 0, a.model, pose === 'reposo')
              const dur = elapsed(end - a.startedAt)
              // La flecha de la arquera cruza la tarjeta mientras está en marcha.
              const flechaPos = (phase * 3) % (anchoTexto + 4)
              const flecha =
                anim && working && rol === 'arquera'
                  ? `${' '.repeat(Math.max(0, flechaPos - 3))}${'──>'.slice(Math.max(0, 3 - flechaPos))}`
                  : ''

              return (
                <Box
                  key={a.id}
                  flexDirection="row"
                  borderStyle="round"
                  borderColor={
                    anim && now - a.startedAt < FLASH_MS && phase % 2 === 0
                      ? PALETA.hueso // destello de una tarjeta nueva
                      : working
                        ? PALETA.bordeSubagente
                        : PALETA.bordeNeutro
                  }
                  backgroundColor={PALETA.tarjeta}
                  paddingX={1}
                  width={anchoTarjeta}
                >
                  <Box flexDirection="column" marginRight={1} width={ESC_ANCHO}>
                    {dibujo(escudero)}
                  </Box>
                  <Box flexDirection="column" flexGrow={1}>
                    <Text bold color={PALETA.destacado} wrap="truncate-end">
                      {NOMBRES && rol !== 'generico' ? f.nombre : f.titulo}
                    </Text>
                    <Text color={PALETA.tenue} wrap="truncate-end">
                      {NOMBRES && rol !== 'generico' ? f.titulo : a.type} ·{' '}
                      <Text color={colorOf(a.model)}>{family(a.model)}</Text>
                    </Text>
                    <Text color={PALETA.texto} wrap="truncate-end">
                      {a.description}
                    </Text>
                    <Text color={PALETA.tenue} wrap="truncate-end">partió {clock(a.startedAt)}</Text>
                    <Text color={working ? PALETA.subagentes : PALETA.tenue} wrap="truncate-end">{spark(a.buckets)}</Text>
                    {a.tokens !== null && (
                      <Text bold color={PALETA.principal} wrap="truncate-end">
                        {fmtTokens(a.tokens)} tokens ·{' '}
                        {Math.round((a.tokens / Math.max(1, sessionTokens)) * 100)}%
                      </Text>
                    )}
                    <Text color={working ? PALETA.principal : PALETA.principalTenue} wrap="truncate-end">
                      {progress(a, working)}
                    </Text>
                    <Text
                      wrap="truncate-end"
                      color={
                        working ? PALETA.principal : a.status === 'done' ? PALETA.destacado : PALETA.alerta
                      }
                    >
                      {working
                        ? `en marcha · ${dur}`
                        : a.status === 'done'
                          ? `regresó · ${dur} · ${callsOf(a)} llamadas`
                          : `${a.status === 'failed' ? 'regresó con heridas' : 'volvió antes'} · ${dur} · ${callsOf(a)} llamadas`}
                    </Text>
                    {flecha !== '' && (
                      <Text color={PALETA_ESCENAS.l ?? PALETA.texto} wrap="truncate-end">
                        {flecha}
                      </Text>
                    )}
                  </Box>
                </Box>
              )
            })}
          </Box>
        ))}
        {ocultos > 0 && (
          <Text color={PALETA.tenue} wrap="truncate-end">
            {`+${ocultos} regresaron antes`}
          </Text>
        )}        {/* Caja "de vuelta al campamento": se enciende en brasa 4 s */}
        <Box
          marginTop={1}
          borderStyle="round"
          borderColor={lit ? PALETA.principal : PALETA.hierro}
          backgroundColor={PALETA.tarjeta}
          paddingX={1}
        >
          <Text color={lit ? PALETA.principal : PALETA.tenue} bold={lit} wrap="truncate-end">
            ↩ de vuelta al campamento
            {lit && back ? ` · ${frase({ who: back.from, what: back.what }, rolDe)}` : ' · en espera'}
          </Text>
        </Box>
      </Box>
    )

    // --- Conectores Isolde ⇄ escudero: un punto ● viaja por una línea punteada.
    // Mientras trabaja va hacia el escudero; al entregar, vuelve hacia Isolde.
    const linked = running.filter(
      a => a.status === 'working' || (back !== null && back.id === a.id && now - back.at < TRAVEL_MS),
    )
    const links = linked.length > 0 && (
      <Box flexDirection="column" marginTop={1}>
        {linked.map(a => {
          const returning = a.status !== 'working' && back !== null
          const pos = !anim
            ? 0
            : returning && back
              ? LINK - 1 - Math.floor(Math.min(1, (now - back.at) / TRAVEL_MS) * (LINK - 1))
              : phase % LINK

          return (
            <Text key={a.id} color={PALETA.tenue} wrap="truncate-end">
              Isolde {'· '.repeat(pos)}
              <Text bold color={colorOf(a.model)}>
                ●
              </Text>
              {' ·'.repeat(LINK - 1 - pos)} {rolDe(a.type) === 'generico' ? a.type : etiqueta(rolDe(a.type))}
              {returning ? ' ← regresó' : ''}
            </Text>
          )
        })}
      </Box>
    )

    // --- CRÓNICA y barra de estado ---
    // En la demo, la crónica cuenta también las salidas y regresos de ejemplo.
    const demoFilas =
      demoState && demoRun
        ? DEMO_ESCUDEROS.flatMap(d => [
            ...(demoT >= d.sale ? [{ at: demoRun.at + d.sale, who: d.type, what: 'inició tarea' }] : []),
            ...(demoT >= d.vuelve ? [{ at: demoRun.at + d.vuelve, who: d.type, what: 'entregó resultado' }] : []),
          ])
        : []
    const cronica = [...rows, ...demoFilas].sort((x, y) => x.at - y.at).slice(-limites.cronica)
    const logBox = (
      <Box flexDirection="column" marginTop={1}>
        {title('CRÓNICA')}
        {cronica.length === 0 && <Text color={PALETA.tenue} wrap="truncate-end">Sin hechos que contar aún.</Text>}
        {cronica.map((r, i) => (
          <Text key={`${r.at}-${i}`} color={PALETA.texto} wrap="truncate-end">
            <Text color={PALETA.tenue}>{clock(r.at)}</Text> {frase(r, rolDe)}
          </Text>
        ))}
      </Box>
    )
    const statusBar = (
      <Box flexDirection="column" marginTop={1}>
        {separador}
        <Box backgroundColor={PALETA.tarjeta} paddingX={1}>
          <Text color={PALETA.tenue} wrap="truncate-end">
            <Text color={mc}>{modelName(m.model)}</Text> · {active.length}/{running.length} escuderos en
            campaña · {start ? elapsed(now - start) : '0s'}
          </Text>
        </Box>
      </Box>
    )

    return (
      <Box flexDirection="column" paddingX={1}>
        {headerBox}
        {vista === 'mini' ? (
          <Box flexDirection="column" marginTop={1}>
            {lineaIsolde}
            {toolsCard}
          </Box>
        ) : wide ? (
          <Box flexDirection="row" gap={1} marginTop={1}>
            {mainCard}
            {toolsCard}
          </Box>
        ) : (
          <Box flexDirection="column" gap={1} marginTop={1}>
            {mainCard}
            {toolsCard}
          </Box>
        )}
        {links}
        <Box flexDirection={wide ? 'row' : 'column'} marginTop={1} gap={1}>
          {availableBox}
          {runningBox}
        </Box>
        {logBox}
        {statusBar}
      </Box>
    )
  }).catch(($, e, next) => next(e))
}
