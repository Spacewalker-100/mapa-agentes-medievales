import { expect, mock, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

// Prueba de anchos del panel, sin sesión: dibuja el panel (terminal) a varios
// anchos en cada una de las 8 escenas de /mapa demo y comprueba que ninguna
// línea pase del espacio que le dejan sus cajas y que la escena mida 16 filas.
//
// El kit entrega el árbol dibujado, no la pintura de la terminal, así que esta
// prueba reparte el ancho como lo hace el diseño: paddingX, bordes, gap,
// márgenes y anchos fijos de cada Box, y en una fila el sobrante va a la caja
// con flexGrow.

const ESCENAS = ['trabajando', 'leyendo', 'pensando', 'ejecutando', 'delegando', 'descansando', 'celebrando', 'error']
const ANCHOS = [44, 60, 80, 100, 120, 140]
const PASO_DEMO = 3000
const CORTAN = new Set(['end', 'middle', 'truncate', 'truncate-start', 'truncate-middle', 'truncate-end', 'clip'])

const pane = (bodyColumns: number) =>
  ({
    plugin: 'mapa-agentes',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'mapa-agentes',
    props: {
      title: 'Mapa de agentes',
      isFocused: false,
      bodyColumns,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 80 },
      view: {},
    },
  }) as const

type Nodo = { type?: string; props?: Record<string, unknown>; children?: unknown[] }
const hijos = (n: Nodo): unknown[] => {
  const c = n.children ?? (n.props?.children as unknown)
  return c === undefined || c === null ? [] : Array.isArray(c) ? c.flat(Infinity) : [c]
}
const texto = (n: unknown): string =>
  typeof n === 'string' || typeof n === 'number' ? String(n) : n && typeof n === 'object' ? hijos(n as Nodo).map(texto).join('') : ''
const num = (v: unknown) => (typeof v === 'number' ? v : 0)
const largo = (s: string) => Math.max(0, ...s.split('\n').map(l => Array.from(l).length))
const corta = (n: Nodo) => CORTAN.has(String(n.props?.wrap ?? 'wrap'))
const esEscena = (s: string) => s.length >= 24 && /^[▀▄ ]+$/.test(s)
const esSeparador = (s: string) => s.length >= 10 && /^═+$/.test(s)

const marco = (p: Record<string, unknown>) =>
  (p.borderStyle ? 2 : 0) + (num(p.paddingLeft) || num(p.paddingX) || num(p.padding)) + (num(p.paddingRight) || num(p.paddingX) || num(p.padding))
const margen = (p: Record<string, unknown>) =>
  (num(p.marginLeft) || num(p.marginX) || num(p.margin)) + (num(p.marginRight) || num(p.marginX) || num(p.margin))

// Un Box sin flexDirection es una fila (como en Ink).
const esFila = (p: Record<string, unknown>) => p.flexDirection === undefined || p.flexDirection === 'row'

// Ancho natural: lo que una caja pide si nadie le fija el ancho.
const natural = (n: unknown): number => {
  if (typeof n === 'string' || typeof n === 'number') return largo(String(n))
  if (!n || typeof n !== 'object') return 0
  const nodo = n as Nodo
  const p = nodo.props ?? {}
  if (nodo.type === 'Text') return corta(nodo) ? 1 : largo(texto(nodo))
  if (typeof p.width === 'number') return p.width
  const hs = hijos(nodo).filter(h => h && typeof h === 'object') as Nodo[]
  const fila = esFila(p)
  const gap = num(p.gap) || num(p.columnGap)
  const cont = fila
    ? hs.reduce((s, h) => s + natural(h) + margen(h.props ?? {}), 0) + gap * Math.max(0, hs.length - 1)
    : Math.max(0, ...hs.map(h => natural(h) + margen(h.props ?? {})))
  return marco(p) + cont
}

type Hallazgo = { donde: string; largo: number; cabe: number }
type Medida = { fallas: Hallazgo[]; escena: string[]; anchoEscena: number[]; separadores: number[] }

const medir = (n: unknown, cabe: number, donde: string, m: Medida) => {
  if (!n || typeof n !== 'object') return
  const nodo = n as Nodo
  const p = nodo.props ?? {}
  if (nodo.type === 'Text') {
    const s = texto(nodo)
    const l = largo(s)
    if (esEscena(s)) {
      m.escena.push(s)
      m.anchoEscena.push(cabe)
      if (l > cabe) m.fallas.push({ donde: `${donde} fila de escena`, largo: l, cabe })
    } else if (esSeparador(s)) {
      m.separadores.push(l)
      if (l > cabe) m.fallas.push({ donde: `${donde} separador`, largo: l, cabe })
    } else if (!corta(nodo) && l > cabe) m.fallas.push({ donde: `${donde} "${s.slice(0, 40)}"`, largo: l, cabe })
    return
  }
  let ancho = cabe
  if (typeof p.width === 'number') {
    if (p.width > cabe) m.fallas.push({ donde: `${donde} Box width`, largo: p.width, cabe })
    ancho = Math.min(p.width, cabe)
  }
  const dentro = ancho - marco(p)
  const hs = hijos(nodo).filter(h => h && typeof h === 'object') as Nodo[]
  if (esFila(p)) {
    const gap = (num(p.gap) || num(p.columnGap)) * Math.max(0, hs.length - 1)
    const fijos = hs.map(h => (typeof h.props?.width === 'number' ? (h.props.width as number) : null))
    const crece = hs.findIndex(h => num(h.props?.flexGrow) > 0)
    const naturales = hs.map((h, i) => fijos[i] ?? natural(h))
    const usados = naturales.reduce((s, v, i) => s + (i === crece ? 0 : v), 0) + hs.reduce((s, h) => s + margen(h.props ?? {}), 0) + gap
    if (crece < 0 && usados > dentro && hs.every(h => h.type !== 'Text' || !corta(h)))
      m.fallas.push({ donde: `${donde} fila de cajas`, largo: usados, cabe: dentro })
    hs.forEach((h, i) =>
      medir(h, i === crece ? Math.max(1, dentro - usados) : Math.min(naturales[i] ?? dentro, dentro), `${donde}/${h.type}`, m),
    )
  } else hs.forEach(h => medir(h, dentro - margen(h.props ?? {}), `${donde}/${h.type}`, m))
}

test('el panel cabe a 44, 60, 80, 100, 120 y 140 columnas en las 8 escenas', { timeoutMs: 120000 }, async ($, on) => {
  const reloj = mock.clock(on, { now: 1_800_000_000_000 })
  on('ui.panes', () => ({
    value: [{ id: 'mapa-agentes', title: 'Mapa de agentes', isShown: true, isFocused: false, isPlaced: true }],
  }))
  on('ui.open', () => ({ value: { isPlaced: true } }))

  // origin y presentation los pone el motor en una sesión; aquí no importan.
  await $.command.run({ command: 'mapa', args: 'demo' } as Parameters<typeof $.command.run>[0])
  const inicio = reloj.now()
  const resumen: string[] = []

  for (const [i, escena] of ESCENAS.entries()) {
    // Entra a la escena y deja pasar el fundido a negro de 1 cuadro.
    await reloj.set(inicio + i * PASO_DEMO + 1000)
    await (await $.ui.mount(pane(120))).unmount()
    await reloj.advance(300)

    for (const cols of ANCHOS) {
      const ui = await $.ui.mount(pane(cols))
      const m: Medida = { fallas: [], escena: [], anchoEscena: [], separadores: [] }
      medir(await ui.drawn(), cols, `${escena}@${cols}`, m)
      const estado = await ui.find({ type: 'Text', text: /estado:/ })
      await ui.unmount()

      const anchos = [...new Set(m.escena.map(s => s.length))]
      resumen.push(
        `${escena.padEnd(11)} ${String(cols).padStart(3)} col · escena ${m.escena.length} filas x ${anchos.join('/')} (cabe ${Math.min(...m.anchoEscena)}) · separadores ${[...new Set(m.separadores)].join('/')} · fallas ${m.fallas.length}`,
      )
      expect(m.fallas).toEqual([])
      expect(m.escena.length).toBe(16)
      expect(anchos.length).toBe(1)
      expect(anchos[0] ?? 0).toBeGreaterThanOrEqual(24)
      expect(estado?.text ?? '').toContain('demo')
    }
  }
  // El kit muestra la consola de la prueba: el resumen queda a la vista.
  ;(globalThis as unknown as { console: { log: (s: string) => void } }).console.log(['RESUMEN', ...resumen].join('\n'))
})

// Cinco escuderos parten y uno regresa: EN CAMPAÑA muestra 4 tarjetas (los que
// siguen en marcha primero) y resume el resto en una línea, sin líneas cortadas.
test('4 tarjetas de escuderos caben a 60, 100 y 140 columnas', { timeoutMs: 120000 }, async ($, on) => {
  const reloj = mock.clock(on, { now: 1_800_000_000_000 })
  on('ui.panes', () => ({
    value: [{ id: 'mapa-agentes', title: 'Mapa de agentes', isShown: true, isFocused: false, isPlaced: true }],
  }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  // El motor: cada subagente recibe un id y un modelo; el informe se entrega tal cual.
  const MODELOS: Record<string, string> = {
    explorador: 'claude-haiku-5-5',
    escriba: 'claude-sonnet-5-5',
    vigia: 'claude-haiku-5-5',
    'general-purpose': 'claude-opus-5-5',
    Plan: 'claude-sonnet-5-5',
  }
  on('agent.spawn', (_, e) => ({ model: MODELOS[e.subagentType] ?? 'claude-sonnet-5-5', agentId: `id-${e.subagentType}` }))
  on('agent.report', () => ({ text: 'informe' }))

  const origen = { plugin: 'engine' } as unknown as Parameters<typeof $.agent.spawn>[0]['provider']
  for (const tipo of Object.keys(MODELOS)) {
    await $.agent.spawn({
      tool_use_id: `t-${tipo}`,
      prompt: 'tarea de prueba',
      description: `tarea de ${tipo}`,
      subagentType: tipo,
      provider: origen,
      // parentModel, background y fork los pone el motor; aquí no importan.
    } as Parameters<typeof $.agent.spawn>[0])
    await reloj.advance(1000)
  }
  await $.agent.report({ agentId: 'id-escriba', subagentType: 'escriba', provider: origen, status: 'completed', text: 'listo' })
  await reloj.advance(5000) // deja pasar los destellos y "de vuelta al campamento"

  const resumen: string[] = []
  for (const cols of [60, 100, 140]) {
    const ui = await $.ui.mount(pane(cols))
    const m: Medida = { fallas: [], escena: [], anchoEscena: [], separadores: [] }
    medir(await ui.drawn(), cols, `tarjetas@${cols}`, m)
    const nombres = (await ui.findAll({ type: 'Text', text: /^(Maren Thorne|Edda Vellum|Garrick Hollow|Seren Cinderveil|Corvin Hale)$/ })).map(n => n.text)
    const resto = await ui.find({ type: 'Text', text: /^\+\d/ })
    await ui.unmount()

    resumen.push(`${String(cols).padStart(3)} col · tarjetas ${nombres.length} (${nombres.join(', ')}) · ${resto?.text ?? 'sin resto'} · fallas ${m.fallas.length}`)
    expect(m.fallas).toEqual([])
    expect(nombres.length).toBe(4)
    // Los 4 en marcha van primero; Edda Vellum regresó y queda en el resumen.
    expect(nombres).not.toContain('Edda Vellum')
    expect(resto?.text ?? '').toBe('+1 regresaron antes')
  }
  ;(globalThis as unknown as { console: { log: (s: string) => void } }).console.log(['TARJETAS', ...resumen].join('\n'))
})

// ---------------------------------------------------------------------------
// Tamaños del panel: /mapa grande | compacto | mini | auto
// ---------------------------------------------------------------------------

type Kit = Engine
type Hooks = Parameters<TestBody>[1]
const mapa = ($: Kit, args: string) => $.command.run({ command: 'mapa', args } as Parameters<typeof $.command.run>[0])
const motor = (on: Hooks) => {
  const reloj = mock.clock(on, { now: 1_800_000_000_000 })
  on('ui.panes', () => ({
    value: [{ id: 'mapa-agentes', title: 'Mapa de agentes', isShown: true, isFocused: false, isPlaced: true }],
  }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.spawn', (_, e) => ({ model: 'claude-haiku-5-5', agentId: `id-${e.description}` }))
  on('agent.report', () => ({ text: 'informe' }))
  on('tool.call', () => ({ result: {} }))

  return reloj
}
const origen = { plugin: 'engine' } as unknown as Parameters<Kit['agent']['spawn']>[0]['provider']
const parte = ($: Kit, descripcion: string) =>
  $.agent.spawn({
    tool_use_id: `t-${descripcion}`,
    prompt: 'tarea de prueba',
    description: descripcion,
    subagentType: 'explorador',
    provider: origen,
  } as Parameters<typeof $.agent.spawn>[0])
const regresa = ($: Kit, descripcion: string) =>
  $.agent.report({ agentId: `id-${descripcion}`, subagentType: 'explorador', provider: origen, status: 'completed', text: 'listo' })

// Dibuja el panel y cuenta lo que importa: filas de escena, la línea de Isolde,
// las filas de la crónica y las tarjetas (por su descripción "tarea N").
const ver = async ($: Kit, cols: number) => {
  const ui = await $.ui.mount(pane(cols))
  const m: Medida = { fallas: [], escena: [], anchoEscena: [], separadores: [] }
  medir(await ui.drawn(), cols, `modo@${cols}`, m)
  const linea = await ui.find({ type: 'Text', text: /^Isolde · / })
  const estado = await ui.find({ type: 'Text', text: /estado:/ })
  const cronica = await ui.findAll({ type: 'Text', text: /^\d{2}:\d{2}:\d{2} / })
  const tarjetas = await ui.findAll({ type: 'Text', text: /^tarea \d+$/ })
  await ui.unmount()

  return { m, linea: linea?.text, estado: estado?.text, cronica: cronica.length, tarjetas: tarjetas.length, filas: m.escena.length }
}

test('los 4 modos: grande por defecto, compacto (8 filas), mini (una línea) y comandos', { timeoutMs: 120000 }, async ($, on) => {
  motor(on)

  for (const cols of [80, 120, 140]) {
    // Por defecto: grande, igual que antes (escena de 16 filas y su tarjeta).
    const g = await ver($, cols)
    expect(g.m.fallas).toEqual([])
    expect(g.filas).toBe(16)
    expect(g.estado ?? '').toContain('estado: descansa junto al fuego')
    expect(g.linea).toBeUndefined()
  }

  expect((await mapa($, 'compacto')).text).toContain('modo compacto')
  for (const cols of [80, 120, 140]) {
    const c = await ver($, cols)
    expect(c.m.fallas).toEqual([])
    expect(c.filas).toBe(8)
    expect(c.estado ?? '').toContain('estado: descansa junto al fuego')
    expect(c.linea).toBeUndefined()
  }

  expect((await mapa($, 'mini')).text).toContain('modo mini')
  for (const cols of [44, 80, 120, 140]) {
    const mi = await ver($, cols)
    expect(mi.m.fallas).toEqual([])
    expect(mi.filas).toBe(0)
    expect(mi.linea).toBe('Isolde · descansa junto al fuego')
    expect(mi.estado).toBeUndefined()
  }

  // De vuelta a grande, sin rastro de los otros modos.
  expect((await mapa($, 'grande')).text).toContain('modo grande')
  const g = await ver($, 120)
  expect(g.filas).toBe(16)
  expect(g.linea).toBeUndefined()

  // Un modo desconocido no cambia nada ni abre o cierra el panel.
  expect((await mapa($, 'enorme')).text).toContain('Modo desconocido')
  expect((await ver($, 120)).filas).toBe(16)
})

test('mini muestra el estado de Isolde de cada escena', { timeoutMs: 60000 }, async ($, on) => {
  const reloj = motor(on)
  await mapa($, 'mini')
  await mapa($, 'demo')
  const inicio = reloj.now()
  const textos = [
    'en combate',
    'lee junto a la vela',
    'recorre el camino',
    'invoca las runas',
    'al mando de sus escuderos',
    'descansa junto al fuego',
    'victoria',
    'herida, pero en pie',
  ]
  for (const [i, texto] of textos.entries()) {
    await reloj.set(inicio + i * PASO_DEMO + 1000)
    await (await $.ui.mount(pane(120))).unmount()
    await reloj.advance(300)
    const v = await ver($, 120)
    expect(v.filas).toBe(0)
    expect(v.linea ?? '').toContain(`Isolde · ${texto}`)
  }
})

test('auto: compacto con escuderos en campaña y grande 5 s después de que regrese el último', { timeoutMs: 60000 }, async ($, on) => {
  const reloj = motor(on)
  await mapa($, 'auto')

  expect((await ver($, 120)).filas).toBe(16) // sin escuderos: grande

  await parte($, 'tarea 1')
  await reloj.advance(1000)
  await parte($, 'tarea 2')
  await reloj.advance(1000)
  expect((await ver($, 120)).filas).toBe(8) // en campaña: compacto

  await regresa($, 'tarea 1')
  await reloj.advance(10000)
  expect((await ver($, 120)).filas).toBe(8) // aún queda uno en marcha, por mucho que pase

  await regresa($, 'tarea 2') // regresa el último
  await reloj.advance(4900)
  expect((await ver($, 120)).filas).toBe(8) // todavía dentro de los 5 s
  await reloj.advance(200)
  expect((await ver($, 120)).filas).toBe(16) // pasaron 5 s: grande

  // Un escudero nuevo vuelve a compactar.
  await parte($, 'tarea 3')
  expect((await ver($, 120)).filas).toBe(8)
})

test('compacto y mini dan más lugar a EN CAMPAÑA y a la CRÓNICA; grande no cambia', { timeoutMs: 120000 }, async ($, on) => {
  const reloj = motor(on)
  // 9 escuderos parten y todos regresan: 18 hechos en la crónica y 9 tarjetas posibles.
  for (let i = 1; i <= 9; i++) {
    await parte($, `tarea ${i}`)
    await reloj.advance(500)
  }
  for (let i = 1; i <= 9; i++) {
    await regresa($, `tarea ${i}`)
    await reloj.advance(500)
  }
  await reloj.advance(6000)

  const esperado = { grande: [4, 8], compacto: [6, 12], mini: [8, 16] } as const
  for (const modo of ['grande', 'compacto', 'mini'] as const) {
    await mapa($, modo)
    for (const cols of [60, 140]) {
      const v = await ver($, cols)
      expect(v.m.fallas).toEqual([])
      expect([modo, v.tarjetas, v.cronica]).toEqual([modo, ...esperado[modo]])
    }
  }
})

test('la primera barra del ARSENAL es #e07a2e y las barras alternan con #8a3f17', { timeoutMs: 60000 }, async ($, on) => {
  const reloj = motor(on)
  // Cuatro herramientas con usos distintos: ya ordenadas de mayor a menor.
  const usos: [string, number][] = [['Bash', 4], ['Glob', 3], ['Grep', 2], ['Edit', 1]]
  for (const [tool, n] of usos)
    for (let i = 0; i < n; i++) await $.tool.call({ tool, command: 'ls' } as unknown as Parameters<typeof $.tool.call>[0])
  await reloj.advance(1300) // con cualquier latido, ninguna herramienta está en uso

  const colores = async (cols: number) => {
    const ui = await $.ui.mount(pane(cols))
    const out: unknown[] = []
    const recorre = (n: unknown) => {
      if (!n || typeof n !== 'object') return
      const nodo = n as Nodo
      if (nodo.type === 'Text' && /^█+$/.test(texto(nodo))) out.push([nodo.props?.color, nodo.props?.dimColor])
      hijos(nodo).forEach(recorre)
    }
    recorre(await ui.drawn())
    await ui.unmount()

    return out
  }
  for (const cols of [80, 140]) {
    expect(await colores(cols)).toEqual([
      ['#e07a2e', undefined],
      ['#8a3f17', undefined],
      ['#e07a2e', undefined],
      ['#8a3f17', undefined],
    ])
  }
})
