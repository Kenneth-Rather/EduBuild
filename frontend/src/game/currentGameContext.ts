// React context

import { createContext } from 'react'
import type { GenerationStage, NewGame } from '../api/games'
import type { GameQuestion, GeneratedGame } from '../types/questions'

// The game being generated in this browser tab. Once it's done it is saved on
// the backend, and the game pages load it by its ID instead.
export type CurrentGame = {
  request: NewGame // what the teacher asked for, kept so Try again can resend it
  status: 'generating' | 'done' | 'error'
  stages: GenerationStage[] // every step of building the game, in order
  stage: string // id of the step it's on (or the one that failed)
  data?: GeneratedGame // set when status is 'done'
  gameId?: string // the saved game's ID, set when status is 'done'
  removedCount?: number
  error?: string // set when status is 'error'
  suggestion?: string // what the teacher can try next, when status is 'error'
}

export type CurrentGameStore = {
  game: CurrentGame | null
  startGeneration: (request: NewGame) => void
  retry: () => void
  // The teacher edited the questions (Edit tab). Only for a finished game.
  updateQuestions: (questions: GameQuestion[]) => void
}

export const CurrentGameContext = createContext<CurrentGameStore | null>(null)
