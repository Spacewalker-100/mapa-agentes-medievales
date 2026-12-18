import { expect, mock, test } from 'claude-code/testing'
import type { Engine, TestBody } from 'claude-code/testing'

// Ciclo de contexto limpio, etapa 1: avisos a 60% y 80% del contexto, medido
// contra la ventana de autocompactación (400000 si la API no la entrega).
// Sin sesión: la API de uso y el toast se simulan.

type Kit = Engine
type Hooks = Parameters<TestBody>[1]

const ORO = '#c9a24a'
const SANGRE = '#9c1f1f'
const BRASA = '#d9762b'
const AVISO_CRONICA = 'La orden pide descanso: usa /guardar'
const AVISO_ALERTA = 'Contexto 80%: /guardar y luego /clear'

const pane = (bodyColumns: number) =>
  ({
    plugin: 'mapa-agentes',
    surface: 'terminal',
    component: 'Pane',
    requestId: 'mapa-agentes',
    props: { title: 'Mapa de agentes', isFocused: false, bodyColumns, placement: 'dock', scroll: { offset: 0, bodyRows: 80 }, view: {} },
  }) as const

type Nodo = { type?: string; props?: Record<string, unknown>; children?: unknown[] }
const hijos = (n: Nodo): unknown[] => {
  const c = n.children ?? (n.props?.children as unknown)
  return c === undefined || c === null ? [] : Array.isArray(c) ? c.flat(Infinity) : [c]
}
const texto = (n: unknown): string =>
  typeof n === 'string' || typeof n === 'number' ? String(n) : n && typeof n === 'object' ? hijos(n as Nodo).map(texto).join('') : ''

// Estado que el motor simulado entrega: tokens del contexto y ventana de autocompactación.
type Motor = { tokens: number | undefined; ventana: number | undefined; toasts: { text: string; place?: string }[]; usos: unknown[] }

const motor = (on: Hooks): { reloj: ReturnType<typeof mock.clock>; m: Motor } => {
  const reloj = mock.clock(on, { now: 1_800_000_000_000 })
  const m: Motor = { tokens: undefined, ventana: 400000, toasts: [], usos: [] }
  on('ui.panes', () => ({
    value: [{ id: 'mapa-agentes', title: 'Mapa de agentes', isShown: true, isFocused: false, isPlaced: true }],
  }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('agent.spawn', (_, e) => ({ model: 'claude-haiku-5-5', agentId: `id-${e.description}` }))
  on('agent.report', () => ({ text: 'informe' }))
  on('session.usage', (_, e) => {
    m.usos.push(e)
    const pedido = (e as { breakdown?: string } | undefined)?.breakdown
    return {
      value: {
        startedAt: 0,
        rateLimits: [],
        context: {
          window: 1_000_000,
          ...(m.tokens === undefined ? {} : { tokens: m.tokens }),
          ...(pedido && m.ventana !== undefined ? { breakdown: { rawMaxTokens: m.ventana } } : {}),
        },
      },
    } as never
  })
  on('ui.toast', (_, e) => {
    m.toasts.push({ text: e.text, place: e.place })
    return { value: undefined } as never
  })
  return { reloj, m }
}

// Abre el panel, deja correr el reloj y lee la crónica y el indicador de contexto.
const ver = async ($: Kit) => {
  const ui = await $.ui.mount(pane(120))
  const cronica = (await ui.findAll({ type: 'Text', text: /^\d{2}:\d{2}:\d{2} / })).map(n => n.text)
  const linea = await ui.find({ type: 'Text', text: /^contexto / })
  const estado = await ui.find({ type: 'Text', text: /estado:/ })
  // El color del porcentaje se lee del árbol dibujado.
  let colorPct: unknown
  const recorre = (n: unknown) => {
    if (!n || typeof n !== 'object') return
    const nodo = n as Nodo
    if (nodo.type === 'Text' && /^\d+%$/.test(texto(nodo)) && nodo.props?.color !== undefined) colorPct = nodo.props.color
    hijos(nodo).forEach(recorre)
  }
  recorre(await ui.drawn())
  const out = { cronica, linea: linea?.text, estado: estado?.text, color: colorPct }
  await ui.unmount()
  return out
}

// Un pulso del reloj basta para que el mod lea el uso (se sincroniza cada 1 s).
const abiertos = new WeakSet<object>()
const pulso = async ($: Kit, reloj: ReturnType<typeof mock.clock>) => {
  if (!abiertos.has($)) {
    abiertos.add($)
    // Un escudero que parte y regresa arranca el temporizador del mod (el panel está "abierto").
    const origen = { plugin: 'engine' } as unknown as Parameters<Kit['agent']['spawn']>[0]['provider']
    await $.agent.spawn({ tool_use_id: 't-arranque', prompt: 'x', description: 'arranque', subagentType: 'explorador', provider: origen } as Parameters<Kit['agent']['spawn']>[0])
    await $.agent.report({ agentId: 'id-arranque', subagentType: 'explorador', provider: origen, status: 'completed', text: 'listo' })
    await reloj.advance(8000) // pasa la victoria y el aviso "de vuelta al campamento"
  }
  await reloj.advance(1500)
}
const con = (m: Motor, porcentaje: number) => {
  m.tokens = Math.round((porcentaje / 100) * 400000)
}
const mapa = ($: Kit, args: string) => $.command.run({ command: 'mapa', args } as Parameters<typeof $.command.run>[0])
const avisos = (m: Motor) => m.toasts.filter(t => t.text === AVISO_ALERTA)
const filasAviso = (c: string[]) => c.filter(f => f.includes(AVISO_CRONICA))

test('59%: sin avisos y con el color normal', { timeoutMs: 60000 }, async ($, on) => {
  const { reloj, m } = motor(on)
  con(m, 59)
  await pulso($, reloj)
  const v = await ver($)
  expect(v.linea ?? '').toContain('59%')
  expect(v.linea ?? '').toContain('de 400K')
  expect(v.color).toBe(BRASA)
  expect(filasAviso(v.cronica)).toEqual([])
  expect(m.toasts).toEqual([])
  expect(v.estado ?? '').not.toContain('recorre el camino')
})

test('60%: una línea en la crónica, una sola vez, y el indicador en oro', { timeoutMs: 60000 }, async ($, on) => {
  const { reloj, m } = motor(on)
  con(m, 60)
  await pulso($, reloj)
  for (let i = 0; i < 4; i++) await pulso($, reloj) // varias lecturas seguidas
  const v = await ver($)
  expect(v.color).toBe(ORO)
  expect(filasAviso(v.cronica)).toHaveLength(1)
  expect(m.toasts).toEqual([]) // a 60% no hay toast
})

test('80%: toast en la barra, indicador en sangre seca e Isolde pensando', { timeoutMs: 60000 }, async ($, on) => {
  const { reloj, m } = motor(on)
  con(m, 80)
  await pulso($, reloj)
  for (let i = 0; i < 4; i++) await pulso($, reloj)
  const v = await ver($)
  expect(v.color).toBe(SANGRE)
  expect(avisos(m)).toHaveLength(1) // una sola vez, aunque siga arriba
  expect(avisos(m)[0]?.place).toBe('bar')
  expect(filasAviso(v.cronica)).toHaveLength(1)
  expect(v.estado ?? '').toContain('recorre el camino') // la escena "pensando"
})

test('salto directo de 10% a 85%: salen los dos avisos, cada uno una vez', { timeoutMs: 60000 }, async ($, on) => {
  const { reloj, m } = motor(on)
  con(m, 10)
  await pulso($, reloj)
  con(m, 85)
  await pulso($, reloj)
  await pulso($, reloj)
  const v = await ver($)
  expect(filasAviso(v.cronica)).toHaveLength(1)
  expect(avisos(m)).toHaveLength(1)
})

test('se rearma al bajar (/clear o compactar) y vuelve a avisar al subir', { timeoutMs: 60000 }, async ($, on) => {
  const { reloj, m } = motor(on)
  con(m, 85)
  await pulso($, reloj)
  expect(avisos(m)).toHaveLength(1)

  // /clear: el contexto queda sin dato (0%).
  m.tokens = undefined
  await pulso($, reloj)
  const limpio = await ver($)
  expect(limpio.linea).toBeUndefined() // sin dato, el indicador se omite
  expect(avisos(m)).toHaveLength(1)

  con(m, 85)
  await pulso($, reloj)
  expect(avisos(m)).toHaveLength(2)
  expect(filasAviso((await ver($)).cronica)).toHaveLength(2)

  // Compactar: baja a 40% y sube otra vez.
  con(m, 40)
  await pulso($, reloj)
  con(m, 62)
  await pulso($, reloj)
  expect(filasAviso((await ver($)).cronica)).toHaveLength(3)
  expect(avisos(m)).toHaveLength(2) // 62% no es 80%
})

test('histéresis: oscilar justo bajo el umbral no repite el aviso', { timeoutMs: 60000 }, async ($, on) => {
  const { reloj, m } = motor(on)
  con(m, 80)
  await pulso($, reloj)
  con(m, 78) // bajó, pero no 5 puntos
  await pulso($, reloj)
  con(m, 81)
  await pulso($, reloj)
  expect(avisos(m)).toHaveLength(1)
})

test('sin ventana en la API se usa 400000; con ventana, esa', { timeoutMs: 60000 }, async ($, on) => {
  const { reloj, m } = motor(on)
  m.ventana = undefined
  m.tokens = 240000 // 60% de 400000
  await pulso($, reloj)
  const v = await ver($)
  expect(v.linea ?? '').toContain('60%')
  expect(v.linea ?? '').toContain('de 400K')

  m.ventana = 200000
  await reloj.advance(31000) // toca refrescar la ventana
  const w = await ver($)
  expect(w.linea ?? '').toContain('100%')
  expect(w.linea ?? '').toContain('de 200K')
})

test('una sola llamada a usage por ciclo, con breakdown solo al refrescar la ventana', { timeoutMs: 60000 }, async ($, on) => {
  const { reloj, m } = motor(on)
  con(m, 10)
  await pulso($, reloj)
  await reloj.advance(3500)
  const conBreakdown = m.usos.filter(u => (u as { breakdown?: string } | undefined)?.breakdown === 'summary')
  expect(conBreakdown).toHaveLength(1) // solo la primera lectura
  expect(m.usos.length).toBeGreaterThan(1)
  await reloj.advance(31000)
  expect(m.usos.filter(u => (u as { breakdown?: string } | undefined)?.breakdown === 'summary')).toHaveLength(2)
})

test('/mapa contexto N simula el porcentaje y "/mapa contexto" vuelve al real', { timeoutMs: 60000 }, async ($, on) => {
  const { reloj, m } = motor(on)
  con(m, 5)
  expect((await mapa($, 'contexto 85')).text).toContain('85%')
  await pulso($, reloj)
  const v = await ver($)
  expect(v.linea ?? '').toContain('85%')
  expect(v.color).toBe(SANGRE)
  expect(avisos(m)).toHaveLength(1)

  expect((await mapa($, 'contexto')).text).toContain('quitado')
  await pulso($, reloj)
  expect((await ver($)).linea ?? '').toContain('5%')
})
