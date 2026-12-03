// uses react-router (open source); library list from scratch

import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import {
  deleteGame,
  GameApiError,
  listGames,
  type GameSummary,
} from '../api/games'
import Button from '../components/Button'
import './MyGames.css'

const toApiError = (err: unknown) =>
  err instanceof GameApiError
    ? err
    : new GameApiError('Something went wrong.', 'Reload the page to try again.')

const formatDate = (iso: string) => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString()
}

// The teacher's game library (FR-3): every saved game, newest first.
function MyGames() {
  const [games, setGames] = useState<GameSummary[] | null>(null)
  const [error, setError] = useState<GameApiError | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    listGames().then(
      (list) => {
        if (!cancelled) setGames(list)
      },
      (err) => {
        if (!cancelled) setError(toApiError(err))
      },
    )
    return () => {
      cancelled = true
    }
  }, [])

  async function handleDelete(game: GameSummary) {
    const name = game.name || 'Untitled game'
    if (
      !confirm(
        `Delete "${name}"? Students won't be able to open its link anymore. This can't be undone.`,
      )
    ) {
      return
    }
    setError(null)
    setDeletingId(game.id)
    try {
      await deleteGame(game.id)
      setGames((list) => list?.filter((g) => g.id !== game.id) ?? null)
    } catch (err) {
      setError(toApiError(err))
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div className="my-games">
      <h1>My Games</h1>
      <Link to="/create" className="button-link">
        Create New Game
      </Link>

      {error && (
        <div className="form-error" role="alert">
          <p>{error.message}</p>
          {error.suggestion && <p>{error.suggestion}</p>}
        </div>
      )}

      {games === null && !error && <p role="status">Loading your games...</p>}

      {games?.length === 0 && (
        <p>You haven't made any games yet. Create one to see it here.</p>
      )}

      {games && games.length > 0 && (
        <div className="library-scroll">
          <table className="library">
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Genre</th>
                <th scope="col">Grade</th>
                <th scope="col">Difficulty</th>
                <th scope="col">Questions</th>
                <th scope="col">Created</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {games.map((game) => (
                <tr key={game.id}>
                  <td>
                    <Link to={`/games/${game.id}`}>
                      {game.name || 'Untitled game'}
                    </Link>
                  </td>
                  <td>{game.genre}</td>
                  <td>{game.grade}</td>
                  <td>{game.difficulty}</td>
                  <td>{game.questionCount}</td>
                  <td>{formatDate(game.createdAt)}</td>
                  <td>
                    <Button
                      className="danger-button"
                      onClick={() => handleDelete(game)}
                      disabled={deletingId !== null}
                      aria-label={`Delete ${game.name || 'Untitled game'}`}
                    >
                      {deletingId === game.id ? 'Deleting...' : 'Delete'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default MyGames
