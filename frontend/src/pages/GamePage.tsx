// uses react-router (open source)

import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { GameApiError, saveQuestions, type SavedGame } from '../api/games'
import Button from '../components/Button'
import GameStage from '../components/GameStage'
import QuestionEditor from '../components/QuestionEditor'
import SharePopup from '../components/SharePopup'
import { useCurrentGame } from '../game/useCurrentGame'
import { LEAVE_MESSAGE, useLeaveWarning } from '../game/useLeaveWarning'
import { useSavedGame } from '../game/useSavedGame'
import type { GameQuestion } from '../types/questions'

function GamePage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const [tab, setTab] = useState<'play' | 'edit'>('play')
  const [sharing, setSharing] = useState(false)
  // True while the Edit tab has changes that aren't saved yet.
  const [unsaved, setUnsaved] = useState(false)
  // Changes after each save, so the Preview tab starts a fresh game.
  const [playRound, setPlayRound] = useState(0)
  // The game as last saved from the Edit tab (newer than the one first loaded).
  const [edited, setEdited] = useState<SavedGame | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<GameApiError | null>(null)
  const saved = useSavedGame(id)
  const { game: justGenerated } = useCurrentGame()
  const removedCount =
    justGenerated?.status === 'done' && justGenerated.gameId === id
      ? (justGenerated.removedCount ?? 0)
      : 0

  useLeaveWarning(unsaved)

  // Leaving the Edit tab or the page loses unsaved changes: ask first.
  // Returns false if the teacher wants to stay.
  function okToLeave() {
    if (unsaved && !confirm(LEAVE_MESSAGE)) return false
    setUnsaved(false)
    return true
  }

  if (saved.status === 'loading') {
    return <p role="status">Loading your game...</p>
  }
  if (saved.status === 'error') {
    return (
      <>
        <h1>We couldn't open this game</h1>
        <p className="form-error" role="alert">
          {saved.error.message}
        </p>
        <Link to="/dashboard" className="button-link">
          Back to My Games
        </Link>
      </>
    )
  }

  const game = edited?.id === id ? edited : saved.game

  // Saves the edited questions on the server as a new version. The server
  // play-tests them first, so this can take a few seconds.
  async function handleSave(questions: GameQuestion[]) {
    setSaving(true)
    setSaveError(null)
    try {
      setEdited(await saveQuestions(id, questions))
      setUnsaved(false)
      // Run the demo with the saved questions.
      setPlayRound((n) => n + 1)
      setTab('play')
    } catch (err) {
      setUnsaved(true) // the edits are still only on this screen
      setSaveError(
        err instanceof GameApiError
          ? err
          : new GameApiError('Something went wrong.', 'Click Save again.'),
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <h1>{game.name || 'Untitled game'}</h1>

      {removedCount > 0 && (
        <div role="status" className="form-notice removed-questions-notice">
          <p>
            We're sorry. Our agents could not generate enough valid questions
            for your game. Please try a different lesson plan or add more
            questions in the Edit tab.
          </p>
        </div>
      )}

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
          <GameStage key={playRound} game={game} />
        </>
      ) : (
        <>
          {saving && (
            <p role="status">Saving and testing your game... This can take a few seconds.</p>
          )}
          {saveError && (
            <div className="form-error" role="alert">
              <p>{saveError.message}</p>
              {saveError.suggestion && <p>{saveError.suggestion}</p>}
            </div>
          )}
          <QuestionEditor
            questions={game.questions}
            genre={game.genre}
            grade={game.grade}
            onDirtyChange={setUnsaved}
            onSave={(questions) => void handleSave(questions)}
          />
        </>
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
