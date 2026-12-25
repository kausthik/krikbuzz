import type { MatchDetail } from '../../../shared/types'
import { formatOvers } from '../../../server/src/scoring/scorecard'

const num = 'py-1.5 pl-2 text-right tabular-nums'

export function Scorecard({ match }: { match: MatchDetail }) {
  const { innings } = match.scorecard
  if (innings.length === 0) return <p className="text-mute">The scorecard fills up once play starts.</p>
  return innings
    .map((inn, i) => (
      <div key={i} className="mb-5 last:mb-0">
        <h3 className="mb-1 font-medium">
          {match.teams[i]} {inn.runs}/{inn.wickets} ({inn.overs})
        </h3>
        <table className="w-full text-sm">
          <caption className="sr-only">Batting, {match.teams[i]}</caption>
          <thead className="text-mute">
            <tr>
              <th scope="col" className="text-left font-normal">Batter</th>
              <th scope="col" className={`${num} font-normal`}>Runs</th>
              <th scope="col" className={`${num} font-normal`}>Balls</th>
              <th scope="col" className={`${num} font-normal`}>4s</th>
              <th scope="col" className={`${num} font-normal`}>6s</th>
            </tr>
          </thead>
          <tbody>
            {inn.batters.map((b) => (
              <tr key={b.name} className="border-t border-line">
                <th scope="row" className="py-1.5 text-left font-normal">
                  {b.name}
                  <span className="block text-xs text-mute">{b.out ?? 'not out'}</span>
                </th>
                <td className={`${num} font-semibold`}>{b.runs}</td>
                <td className={num}>{b.balls}</td>
                <td className={num}>{b.fours}</td>
                <td className={num}>{b.sixes}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="border-t border-line py-1.5 text-sm text-mute">Extras {inn.extras}</p>
        <table className="mt-2 w-full text-sm">
          <caption className="sr-only">Bowling, {match.teams[1 - i]}</caption>
          <thead className="text-mute">
            <tr>
              <th scope="col" className="text-left font-normal">Bowler</th>
              <th scope="col" className={`${num} font-normal`}>Overs</th>
              <th scope="col" className={`${num} font-normal`}>Runs</th>
              <th scope="col" className={`${num} font-normal`}>Wkts</th>
            </tr>
          </thead>
          <tbody>
            {inn.bowlers.map((b) => (
              <tr key={b.name} className="border-t border-line">
                <th scope="row" className="py-1.5 text-left font-normal">{b.name}</th>
                <td className={num}>{formatOvers(b.legalBalls)}</td>
                <td className={num}>{b.runs}</td>
                <td className={`${num} font-semibold`}>{b.wickets}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    ))
    .reverse()
}
