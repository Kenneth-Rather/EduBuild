// uses react-router (open source)

import { useParams } from 'react-router'
import GameStage from '../components/GameStage'
import { useSavedGame } from '../game/useSavedGame'

// Student page: no navbar, no login. Same game as the teacher's Preview tab,
// opened from its share link on any device (FR-16).
function Play() {
  const { id = '' } = useParams()
  const saved = useSavedGame(id)

  return (
    <main className="play-page">
      {saved.status === 'loading' && <p role="status">Loading the game...</p>}
      {saved.status === 'error' && (
        <div className="play-unavailable" role="alert">
          <h1>This game isn't available</h1>
          <p>{saved.error.message}</p>
          {saved.error.suggestion && <p>{saved.error.suggestion}</p>}
        </div>
      )}
      {saved.status === 'ready' && <GameStage game={saved.game} />}
    </main>
  )
}

export default Play
