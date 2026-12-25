import type { Ball } from '../../shared/types'

/** What goes in the ball's circle: "4", "W", "Wd", "Nb+2". */
export function symbol(b: Ball): string {
  if (b.wicket) return 'W'
  if (b.extraType === 'wide') return b.extras > 1 ? `Wd+${b.extras - 1}` : 'Wd'
  if (b.extraType === 'noball') return b.runsOffBat ? `Nb+${b.runsOffBat}` : 'Nb'
  return String(b.runsOffBat)
}

export function outcome(b: Ball): string {
  if (b.wicket) return `Wicket, ${b.wicket}`
  if (b.extraType === 'wide') return b.extras > 1 ? `Wide, ${b.extras} runs` : 'Wide'
  if (b.extraType === 'noball') return b.runsOffBat ? `No-ball and ${b.runsOffBat}` : 'No-ball'
  if (b.runsOffBat === 0) return 'No run'
  return b.runsOffBat === 1 ? '1 run' : `${b.runsOffBat} runs`
}

export const label = (b: Ball) => `${b.over - 1}.${b.ball}`

export function color(b: Ball): string {
  if (b.wicket) return 'bg-leather text-white'
  if (b.runsOffBat === 6) return 'bg-six text-white'
  if (b.runsOffBat === 4) return 'bg-four text-white'
  return 'bg-line text-chalk'
}
