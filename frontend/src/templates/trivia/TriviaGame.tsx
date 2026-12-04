// From scratch: our trivia game template

import { useEffect, useState } from 'react'
import type { TriviaGameData, TriviaQuestion } from '../../types/trivia'
import Confetti from './Confetti'
import './TriviaGame.css'

type TriviaGameProps = {
  title: string
  data: TriviaGameData
}

type Phase = 'start' | 'playing' | 'end'

// Copy of the questions with each question's choices in a random order, so
// the right answer isn't always in the same spot.
function shuffleChoices(questions: TriviaQuestion[]): TriviaQuestion[] {
  return questions.map((q) => {
    const choices = [...q.choices]
    for (let i = choices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[choices[i], choices[j]] = [choices[j], choices[i]]
    }
    return { ...q, choices }
  })
}

// A short cheer for the results screen, based on the share answered right.
function resultMessage(score: number, total: number): string {
  const share = score / total
  if (share === 1) return 'Perfect score! Amazing job!'
  if (share >= 0.7) return 'Great job!'
  if (share >= 0.4) return 'Good try! Play again to beat your score.'
  return 'Keep practicing. You can do it!'
}

function starCount(score: number, total: number): number {
  const share = score / total
  if (share === 1) return 3
  return Math.min(2, Math.round(share * 3))
}

const COUNT_UP_MS = 900

function useCountUp(target: number): number {
  const [value, setValue] = useState(0)
  useEffect(() => {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const startedAt = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const progress = reduceMotion ? 1 : Math.min(1, (now - startedAt) / COUNT_UP_MS)
      setValue(Math.round(target * (1 - (1 - progress) ** 3)))
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target])
  return value
}

function Celebration({ score, total }: { score: number; total: number }) {
  const shownScore = useCountUp(score)
  const stars = starCount(score, total)
  return (
    <>
      <h1 className="trivia-title trivia-end-title">All done!</h1>
      <div className="trivia-stars" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span key={i} className={i < stars ? 'is-earned' : ''}>
            ★
          </span>
        ))}
      </div>
      <p className="visually-hidden">
        {stars} out of 3 stars. You got {score} out of {total}.
      </p>
      <p className="trivia-score" aria-hidden="true">
        You got <span className="trivia-score-number">{shownScore}</span> out of {total}
      </p>
    </>
  )
}

// Trivia template: the "mold" the AI fills with questions.
// Start screen -> one question at a time with feedback -> results screen.
function TriviaGame({ title, data }: TriviaGameProps) {
  const [phase, setPhase] = useState<Phase>('start')
  const [questions, setQuestions] = useState<TriviaQuestion[]>([])
  const [index, setIndex] = useState(0)
  // The choice the player picked for each question, in order.
  const [answers, setAnswers] = useState<string[]>([])

  const total = data.questions.length
  const score = answers.filter((a, i) => a === questions[i]?.answer).length

  function start() {
    setQuestions(shuffleChoices(data.questions))
    setIndex(0)
    setAnswers([])
    setPhase('playing')
  }

  function pick(choice: string) {
    if (answers[index] !== undefined) return // already answered
    setAnswers([...answers, choice])
  }

  function next() {
    if (index + 1 < questions.length) setIndex(index + 1)
    else setPhase('end')
  }

  if (total === 0) {
    return (
      <div className="trivia trivia-center">
        <p className="trivia-message">This game has no questions yet.</p>
      </div>
    )
  }

  if (phase === 'start') {
    return (
      <div className="trivia trivia-center">
        <p className="trivia-badge">Trivia time!</p>
        <h1 className="trivia-title">{title}</h1>
        <p className="trivia-message">
          <span className="trivia-pill">
            {total} {total === 1 ? 'question' : 'questions'}
          </span>
        </p>
        <button type="button" className="trivia-big-button" onClick={start}>
          Start
        </button>
      </div>
    )
  }

  if (phase === 'end') {
    return (
      <>
        <Confetti amount="shower" />
        <div className="trivia">
          <div className="trivia-center">
            <Celebration score={score} total={total} />
            <p className="trivia-message trivia-end-message">{resultMessage(score, total)}</p>
            <button type="button" className="trivia-big-button" onClick={start}>
              Play again
            </button>
          </div>

          <h2 className="trivia-review-title">Your answers</h2>
          <ol className="trivia-review">
            {questions.map((q, i) => {
              const right = answers[i] === q.answer
              return (
                <li key={i} className={right ? 'is-right' : 'is-wrong'}>
                  <p className="trivia-review-question">{q.question}</p>
                  <p>
                    <span aria-hidden="true">{right ? '✓ ' : '✗ '}</span>
                    You said: {answers[i]}
                    {!right && <> · Answer: {q.answer}</>}
                  </p>
                </li>
              )
            })}
          </ol>
        </div>
      </>
    )
  }

  const q = questions[index]
  const picked = answers[index]
  const answered = picked !== undefined
  const gotItRight = picked === q.answer

  return (
    <>
      {gotItRight && <Confetti key={index} amount="burst" />}
      <div className="trivia">
        <div className="trivia-top">
          <span className="trivia-pill">
            Question {index + 1} of {total}
          </span>
          <span className="trivia-pill trivia-score-pill">
            <span aria-hidden="true">★ </span>Score: {score}
          </span>
        </div>
        <progress
          className="trivia-progress"
          value={index + (answered ? 1 : 0)}
          max={total}
          aria-label="Progress"
        />

        <h2 className="trivia-question">{q.question}</h2>

        <div className="trivia-choices">
          {q.choices.map((choice, i) => {
            let state = ''
            if (answered && choice === q.answer) state = 'is-correct'
            else if (answered && choice === picked) state = 'is-wrong'
            return (
              <button
                key={choice}
                type="button"
                className={`trivia-choice ${state}`}
                onClick={() => pick(choice)}
                disabled={answered}
              >
                <span className="trivia-choice-badge" aria-hidden="true">
                  {state === 'is-correct'
                    ? '✓'
                    : state === 'is-wrong'
                      ? '✗'
                      : String.fromCharCode(65 + i)}
                </span>
                <span>{choice}</span>
              </button>
            )
          })}
        </div>

        <div className="trivia-feedback" aria-live="polite">
          {answered && (
            <>
              <p className={gotItRight ? 'trivia-right' : 'trivia-wrong'}>
                {gotItRight ? 'Correct!' : `Not quite. The answer is ${q.answer}.`}
              </p>
              {q.source && (
                <p className="trivia-source">From the lesson: “{q.source}”</p>
              )}
              <button
                type="button"
                className="trivia-big-button"
                onClick={next}
                autoFocus
              >
                {index + 1 < total ? 'Next question' : 'See my score'}
              </button>
            </>
          )}
        </div>
      </div>
    </>
  )
}

export default TriviaGame
