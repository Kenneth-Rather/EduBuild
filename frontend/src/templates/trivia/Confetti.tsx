import { useState, type CSSProperties } from 'react'
import './Confetti.css'

const COLORS = ['#f94144', '#f8961e', '#f9c74f', '#90be6d', '#43aa8b', '#4d96ff', '#c77dff']

const AMOUNTS = {
  burst: { count: 50, maxDelay: 0.3, minDuration: 1.6, extraDuration: 1.2 },
  shower: { count: 90, maxDelay: 1.6, minDuration: 2.4, extraDuration: 1.6 },
}

type Amount = keyof typeof AMOUNTS

type Piece = {
  id: number
  style: CSSProperties
  round: boolean
}

function makePieces(amount: Amount): Piece[] {
  const { count, maxDelay, minDuration, extraDuration } = AMOUNTS[amount]
  return Array.from({ length: count }, (_, id) => ({
    id,
    round: Math.random() < 0.3,
    style: {
      '--left': `${Math.random() * 100}%`,
      '--size': `${6 + Math.random() * 7}px`,
      '--color': COLORS[Math.floor(Math.random() * COLORS.length)],
      '--delay': `${Math.random() * maxDelay}s`,
      '--duration': `${minDuration + Math.random() * extraDuration}s`,
      '--drift': `${(Math.random() - 0.5) * 240}px`,
      '--spin': `${(Math.random() - 0.5) * 1440}deg`,
    } as CSSProperties,
  }))
}

function Confetti({ amount }: { amount: Amount }) {
  const [pieces] = useState(() => makePieces(amount))
  return (
    <div className="confetti" aria-hidden="true">
      {pieces.map((piece) => (
        <span
          key={piece.id}
          className={`confetti-piece${piece.round ? ' is-round' : ''}`}
          style={piece.style}
        />
      ))}
    </div>
  )
}

export default Confetti
