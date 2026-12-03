// React hook (from scratch): loads a saved game from the backend by its ID.

import { useEffect, useState } from 'react'
import { fetchGame, GameApiError, type SavedGame } from '../api/games'

export type SavedGameState =
  | { status: 'loading' }
  | { status: 'ready'; game: SavedGame }
  | { status: 'error'; error: GameApiError }

type Loaded = { id: string; game?: SavedGame; error?: GameApiError }

// Used by the teacher's game page and the student's play page, so a game opens
// the same way on any device, from its link.
export function useSavedGame(gameId: string): SavedGameState {
  const [loaded, setLoaded] = useState<Loaded | null>(null)

  useEffect(() => {
    let cancelled = false // ignore the answer if the page moved to another game
    fetchGame(gameId).then(
      (game) => {
        if (!cancelled) setLoaded({ id: gameId, game })
      },
      (err) => {
        if (!cancelled) {
          setLoaded({
            id: gameId,
            error:
              err instanceof GameApiError
                ? err
                : new GameApiError('Something went wrong.', 'Reload the page to try again.'),
          })
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [gameId])

  if (!loaded || loaded.id !== gameId) return { status: 'loading' }
  if (loaded.game) return { status: 'ready', game: loaded.game }
  return { status: 'error', error: loaded.error! }
}
