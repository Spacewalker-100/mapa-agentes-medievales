export type Main = {
  model: string
  status: 'inactivo' | 'trabajando' | 'esperando'
  tool: string | null
  toolId: string | null
}
// rol: escudero de la Orden que le toca (por su name o por palabras clave de su
// description); la description en sí no se guarda.
export type AgentDef = { name: string; model: string; group: string; rol: string }
export type Card = {
  id: string
  type: string
  model: string
  description: string
  startedAt: number
  endedAt: number | null
  status: 'working' | 'done' | 'failed' | 'stopped'
  tool: string | null
  toolId: string | null
  buckets: number[]
  tokens: number | null
  window: number | null
}
export type LogRow = { at: number; who: string; what: string }
export type Demo = { at: number } | null
// Tamaño del panel (/mapa grande | compacto | mini | auto).
export type Modo = 'grande' | 'compacto' | 'mini' | 'auto'
export type Returned = { from: string; what: string; at: number; id: string } | null

declare module 'claude-code' {
  interface PluginState {
    'mapa-agentes': {
      main: Shaped<Main>
      counts: Shaped<Record<string, number>>
      invoked: Shaped<Record<string, number>>
      defs: Shaped<AgentDef[]>
      cards: Shaped<Card[]>
      log: Shaped<LogRow[]>
      tick: Shaped<number>
      returned: Shaped<Returned>
      t0: Shaped<number>
      ctx: Shaped<number | null>
      errAt: Shaped<number>
      demo: Shaped<Demo>
      modo: Shaped<Modo>
    }
  }
}
