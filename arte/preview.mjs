// Vista previa del arte, SOLO para desarrollo. El mod no ejecuta ni importa este archivo.
// Uso: node arte\preview.mjs <escena> [cuadro]
//   sin cuadro y en una terminal: anima la escena a 4 cuadros por segundo (Ctrl+C para salir)
//   con cuadro: dibuja ese cuadro una vez
//   todos: dibuja todos los cuadros, uno bajo otro
// Necesita Node 22.18 o superior (lee escenas.ts directamente, sin dependencias).
import { ALTO, ESCENAS, PALETA_ESCENAS, aCeldas, componer, cuadrosDe } from './escenas.ts'
import { ESC_ALTO, ESC_ANCHO, cuadroEscudero } from './escuderos.ts'

// Escena de revisión "escuderos": los 8 escuderos de la Orden lado a lado, en marcha.
const FILA_ESCUDEROS = [
  ['arquera', 'haiku'], ['escriba', 'sonnet'], ['vigia', 'haiku'], ['heraldo', 'sonnet'],
  ['hechicera', 'opus'], ['estratega', 'opus'], ['herrero', 'sonnet'], ['sombra', 'opus'],
]
const escuderos = {
  nombre: 'los escuderos de la Orden, en marcha',
  cuadros: 4,
  componer: cuadro => {
    const ancho = FILA_ESCUDEROS.length * (ESC_ANCHO + 2)
    const g = Array.from({ length: ESC_ALTO + 2 }, (_, y) => Array(ancho).fill(y >= ESC_ALTO ? '1' : '0'))
    FILA_ESCUDEROS.forEach(([rol, modelo], n) => {
      cuadroEscudero(rol, cuadro, modelo).forEach((fila, y) =>
        [...fila].forEach((k, x) => {
          if (k !== '.') g[y][n * (ESC_ANCHO + 2) + 1 + x] = k
        }),
      )
    })
    return g
  },
}

const [nombre, arg] = process.argv.slice(2)
const escena = nombre === 'escuderos' ? escuderos : nombre ? ESCENAS[nombre] : undefined
if (!escena) {
  console.log(`Uso: node arte\\preview.mjs <escena> [cuadro|todos]\nEscenas: ${Object.keys(ESCENAS).join(', ')}, escuderos`)
  process.exit(1)
}
const componerEscena = (e, cuadro) => (e === escuderos ? escuderos.componer(cuadro) : componer(e, cuadro))
const cuadrosEscena = e => (e === escuderos ? escuderos.cuadros : cuadrosDe(e))

const rgb = hex => {
  const n = parseInt(hex.slice(1), 16)
  return `${(n >> 16) & 255};${(n >> 8) & 255};${n & 255}`
}
const color = k => (k ? PALETA_ESCENAS[k] : undefined)

const dibujar = cuadro => {
  const lineas = aCeldas(componerEscena(escena, cuadro)).map(fila => {
    let s = ''
    for (const c of fila) {
      const fg = color(c.fg)
      const bg = color(c.bg)
      if (!fg && !bg) s += '\x1b[0m '
      else if (!fg) s += `\x1b[0m\x1b[38;2;${rgb(bg)}m▄`
      else s += `\x1b[0m\x1b[38;2;${rgb(fg)}m${bg ? `\x1b[48;2;${rgb(bg)}m` : ''}▀`
    }
    return `${s}\x1b[0m`
  })
  lineas.push(`\x1b[38;2;${rgb('#6f675c')}mestado: ${escena.nombre} · cuadro ${cuadro + 1}/${total}\x1b[0m`)
  return lineas.join('\n')
}

const total = cuadrosEscena(escena)
if (arg === 'todos') {
  for (let i = 0; i < total; i++) console.log(dibujar(i) + '\n')
} else if (arg !== undefined) {
  console.log(dibujar(Math.max(0, Number(arg) - 1) % total))
} else if (!process.stdout.isTTY) {
  console.log(dibujar(0))
} else {
  let i = 0
  process.stdout.write('\x1b[?25l')
  const fin = () => {
    process.stdout.write('\x1b[?25h\n')
    process.exit(0)
  }
  process.on('SIGINT', fin)
  const paso = () => {
    // Limpia la pantalla antes de cada cuadro: no quedan restos de texto.
    process.stdout.write('\x1b[2J\x1b[H' + dibujar(i % total) + '\n')
    i++
  }
  paso()
  setInterval(paso, 250)
}
