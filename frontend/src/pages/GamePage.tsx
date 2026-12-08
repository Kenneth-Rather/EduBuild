// uses react-router (open source)

import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import {
  DEFAULT_QUESTION_COUNT,
  DIFFICULTIES,
  fetchGameVersion,
  GameApiError,
  GENRES,
  GRADES,
  listGameVersions,
  QUESTION_COUNTS,
  restoreGameVersion,
  saveQuestions,
  type GameVersionSummary,
  type NewGame,
  type SavedGame,
} from '../api/games'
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
  const { game: justGenerated, startGeneration } = useCurrentGame()
  const [tab, setTab] = useState<'play' | 'edit'>('play')
  const [sharing, setSharing] = useState(false)
  const [regenerating, setRegenerating] = useState(false)
  const [versionState, setVersionState] = useState<{
    gameId: string
    items: GameVersionSummary[]
  } | null>(null)
  const [historyError, setHistoryError] = useState<GameApiError | null>(null)
  const [viewingVersion, setViewingVersion] = useState<SavedGame | null>(null)
  const [loadingVersion, setLoadingVersion] = useState<number | null>(null)
  const [restoringVersion, setRestoringVersion] = useState<number | null>(null)
  // True while the Edit tab has changes that aren't saved yet.
  const [unsaved, setUnsaved] = useState(false)
  // Changes after each save, so the Preview tab starts a fresh game.
  const [playRound, setPlayRound] = useState(0)
  // The game as last saved from the Edit tab (newer than the one first loaded).
  const [edited, setEdited] = useState<SavedGame | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<GameApiError | null>(null)
  const saved = useSavedGame(id)
  const versions = versionState?.gameId === id ? versionState.items : null
  const removedCount =
    justGenerated?.status === 'done' && justGenerated.gameId === id
      ? (justGenerated.removedCount ?? 0)
      : 0

  useLeaveWarning(unsaved)

  useEffect(() => {
    let cancelled = false
    listGameVersions(id).then(
      (items) => {
        if (!cancelled) {
          setVersionState({ gameId: id, items })
          setHistoryError(null)
        }
      },
      (err) => {
        if (!cancelled) {
          setHistoryError(
            err instanceof GameApiError
              ? err
              : new GameApiError('Could not load version history.'),
          )
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [id])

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
  const displayedGame = viewingVersion ?? game

  async function refreshVersions() {
    try {
      setVersionState({ gameId: id, items: await listGameVersions(id) })
      setHistoryError(null)
    } catch (err) {
      setHistoryError(
        err instanceof GameApiError
          ? err
          : new GameApiError('Could not refresh version history.'),
      )
    }
  }

  async function handleViewVersion(version: number) {
    setLoadingVersion(version)
    setHistoryError(null)
    try {
      setViewingVersion(await fetchGameVersion(id, version))
      setTab('play')
    } catch (err) {
      setHistoryError(
        err instanceof GameApiError
          ? err
          : new GameApiError('Could not open that version.'),
      )
    } finally {
      setLoadingVersion(null)
    }
  }

  async function handleRestoreVersion(version: number) {
    if (
      !confirm(
        `Restore version ${version}? It will be tested and saved as a new version; newer versions will remain in history.`,
      )
    ) {
      return
    }
    setRestoringVersion(version)
    setHistoryError(null)
    try {
      const restored = await restoreGameVersion(id, version)
      setEdited(restored)
      setViewingVersion(null)
      setPlayRound((n) => n + 1)
      setTab('play')
      await refreshVersions()
    } catch (err) {
      setHistoryError(
        err instanceof GameApiError
          ? err
          : new GameApiError('Could not restore that version.'),
      )
    } finally {
      setRestoringVersion(null)
    }
  }

  function beginRegeneration(request: Omit<NewGame, 'existingGameId'>) {
    startGeneration({ ...request, existingGameId: id })
    navigate(`/games/${id}/generating`)
  }

  // Saves the edited questions on the server as a new version. The server
  // play-tests them first, so this can take a few seconds.
  async function handleSave(questions: GameQuestion[]) {
    setSaving(true)
    setSaveError(null)
    try {
      const updated = await saveQuestions(id, questions)
      setEdited(updated)
      setViewingVersion(null)
      setUnsaved(false)
      // Run the demo with the saved questions.
      setPlayRound((n) => n + 1)
      setTab('play')
      await refreshVersions()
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
      <h1>{displayedGame.name || 'Untitled game'}</h1>
      {viewingVersion && (
        <p role="status">
          Viewing version {viewingVersion.version}; the current version is{' '}
          {game.version}.
        </p>
      )}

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
          <GameStage
            key={`${displayedGame.version}-${playRound}`}
            game={displayedGame}
          />
        </>
      ) : viewingVersion ? (
        <p>Choose the current version or restore this version before editing.</p>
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
            if (okToLeave()) setRegenerating((show) => !show)
          }}
        >
          {regenerating ? 'Close regeneration' : 'Regenerate'}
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

      {regenerating && (
        <RegenerateForm
          game={game}
          onCancel={() => setRegenerating(false)}
          onStart={beginRegeneration}
        />
      )}

      <section className="game-version-history" aria-labelledby="version-history-title">
        <h2 id="version-history-title">Version history</h2>
        {historyError && (
          <p role="alert" className="form-error">
            {historyError.message}
          </p>
        )}
        {versions === null && !historyError && (
          <p role="status">Loading versions...</p>
        )}
        {versions?.map((version) => (
          <div className="button-row" key={version.version}>
            <span>
              Version {version.version} · {version.questionCount} questions
            </span>
            <Button
              className="link-button"
              onClick={() => void handleViewVersion(version.version)}
              disabled={loadingVersion !== null || restoringVersion !== null}
            >
              {loadingVersion === version.version ? 'Loading...' : 'View'}
            </Button>
            {version.version !== game.version && (
              <Button
                className="link-button"
                onClick={() => void handleRestoreVersion(version.version)}
                disabled={loadingVersion !== null || restoringVersion !== null}
              >
                {restoringVersion === version.version ? 'Testing...' : 'Restore'}
              </Button>
            )}
          </div>
        ))}
        {viewingVersion && (
          <Button
            onClick={() => setViewingVersion(null)}
            disabled={restoringVersion !== null}
          >
            Return to current version
          </Button>
        )}
      </section>

      {sharing && (
        <SharePopup
          gameId={id}
          isPublished={game.isPublished}
          onPublishedChange={(isPublished) =>
            setEdited({ ...game, isPublished })
          }
          onClose={() => setSharing(false)}
        />
      )}
    </>
  )
}

function RegenerateForm({
  game,
  onCancel,
  onStart,
}: {
  game: SavedGame
  onCancel: () => void
  onStart: (request: Omit<NewGame, 'existingGameId'>) => void
}) {
  const [genre, setGenre] = useState<NewGame['genre']>(
    GENRES.find((item) => item === game.genre) ?? GENRES[0],
  )
  const [grade, setGrade] = useState<NewGame['grade']>(
    GRADES.find((item) => item === game.grade) ?? GRADES[0],
  )
  const [difficulty, setDifficulty] = useState<NewGame['difficulty']>(
    DIFFICULTIES.find((item) => item === game.difficulty) ?? DIFFICULTIES[0],
  )
  const [name, setName] = useState(game.name)
  const [numQuestions, setNumQuestions] = useState(
    QUESTION_COUNTS.includes(game.questions.length as (typeof QUESTION_COUNTS)[number])
      ? (game.questions.length as (typeof QUESTION_COUNTS)[number])
      : DEFAULT_QUESTION_COUNT,
  )
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)

  function submit(event: FormEvent) {
    event.preventDefault()
    if (files.length === 0) {
      setError('Upload the lesson file to regenerate this game.')
      return
    }
    onStart({ genre, grade, difficulty, name: name.trim(), numQuestions, files })
  }

  return (
    <form className="page-form regenerate-form" onSubmit={submit}>
      <h2>Regenerate this game</h2>
      <p>
        Upload the lesson again and choose new settings. The current version
        stays available unless the new version passes its automatic test.
      </p>
      <label>
        Game name
        <input value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        Genre
        <select
          value={genre}
          onChange={(event) => setGenre(event.target.value as NewGame['genre'])}
        >
          {GENRES.map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
      <label>
        Grade level
        <select
          value={grade}
          onChange={(event) => setGrade(event.target.value as NewGame['grade'])}
        >
          {GRADES.map((item) => (
            <option key={item} value={item}>
              {item === 'K' ? 'Kindergarten' : `Grade ${item}`}
            </option>
          ))}
        </select>
      </label>
      <label>
        Difficulty
        <select
          value={difficulty}
          onChange={(event) =>
            setDifficulty(event.target.value as NewGame['difficulty'])
          }
        >
          {DIFFICULTIES.map((item) => <option key={item}>{item}</option>)}
        </select>
      </label>
      {genre === 'Trivia' && (
        <label>
          Number of questions
          <select
            value={numQuestions}
            onChange={(event) => setNumQuestions(Number(event.target.value) as typeof numQuestions)}
          >
            {QUESTION_COUNTS.map((count) => (
              <option key={count} value={count}>{count}</option>
            ))}
          </select>
        </label>
      )}
      <label>
        Lesson file (PDF, Word, PowerPoint, or text)
        <input
          type="file"
          accept=".pdf,.docx,.pptx,.txt"
          multiple
          onChange={(event) => setFiles(Array.from(event.target.files ?? []))}
        />
      </label>
      {files.length > 0 && <p>{files.length} lesson file(s) selected.</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="button-row">
        <Button type="submit">Generate new version</Button>
        <Button type="button" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  )
}

export default GamePage
