// uses react-router (open source)

import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import Button from '../components/Button'
import GameStage from '../components/GameStage'
import QuestionEditor from '../components/QuestionEditor'
import SharePopup from '../components/SharePopup'
import { LEAVE_MESSAGE, useLeaveWarning } from '../game/useLeaveWarning'
import { useCurrentGame } from '../game/useCurrentGame'

function GamePage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'play' | 'edit'>('play')
  const [sharing, setSharing] = useState(false)
  // True while the Edit tab has changes that aren't saved yet.
  const [unsaved, setUnsaved] = useState(false)
  // Changes after each save, so the Preview tab starts a fresh game.
  const [playRound, setPlayRound] = useState(0)
  const { game, updateQuestions } = useCurrentGame()

  useLeaveWarning(unsaved)

  // Leaving the Edit tab or the page loses unsaved changes: ask first.
  // Returns false if the teacher wants to stay.
  function okToLeave() {
    if (unsaved && !confirm(LEAVE_MESSAGE)) return false
    setUnsaved(false)
    return true
  }

  const questions = game?.status === 'done' ? game.data?.questions : undefined

  return (
    <>
      <h1>{game?.request.name || 'Untitled game'}</h1>

      <div role="tablist" className="button-row game-tabs">
        <Button
          onClick={() => okToLeave() && setTab('play')}
          aria-selected={tab === 'play'}
        >
          Preview
        </Button>
        <Button onClick={() => setTab('edit')} aria-selected={tab === 'edit'}>
          Edit
        </Button>
      </div>
      {tab === 'play' ? (
        <>
          <p className="hint preview-note">
            Student view: this is exactly what students will see.
          </p>
          <GameStage key={playRound} gameId={id} />
        </>
      ) : questions && game ? (
        <QuestionEditor
          questions={questions}
          genre={game.request.genre}
          grade={game.request.grade}
          onDirtyChange={setUnsaved}
          onSave={(edited) => {
            updateQuestions(edited)
            setUnsaved(false)
            // Run the demo with the saved questions.
            setPlayRound((n) => n + 1)
            setTab('play')
          }}
        />
      ) : (
        <p>Game not found.</p>
      )}

      <div className="button-row game-actions">
        <Button onClick={() => okToLeave() && navigate('/dashboard')}>Save</Button>
        <Button
          onClick={() => {
            if (confirm('Regenerate this game?') && okToLeave()) {
              navigate(`/games/${id}/generating`)
            }
          }}
        >
          Regenerate
        </Button>
        <Button
          onClick={() => {
            // Sharing doesn't leave the page, so the edits stay on screen.
            if (
              !unsaved ||
              confirm(
                'Your latest question changes aren\'t saved, so students would get the last saved version. Share anyway?',
              )
            ) {
              setSharing(true)
            }
          }}
        >
          Share
        </Button>
      </div>

      {sharing && <SharePopup gameId={id} onClose={() => setSharing(false)} />}
    </>
  )
}

export default GamePage
