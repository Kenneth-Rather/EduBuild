// uses react-router (open source)

import { useParams } from 'react-router'
import GameStage from '../components/GameStage'

// Student page: no navbar, no login. Same game as the teacher's Preview tab.
function Play() {
  const { id = '' } = useParams()
  return (
    <main className="play-page">
      <GameStage gameId={id} />
    </main>
  )
}

export default Play
