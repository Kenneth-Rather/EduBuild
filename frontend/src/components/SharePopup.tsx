// From scratch

import { useState } from 'react'
import { GameApiError, setGamePublished } from '../api/games'
import Button from './Button'

type SharePopupProps = {
  gameId: string
  isPublished: boolean
  onPublishedChange: (published: boolean) => void
  onClose: () => void
}

function SharePopup({
  gameId,
  isPublished,
  onPublishedChange,
  onClose,
}: SharePopupProps) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const link = `${window.location.origin}/play/${gameId}`

  async function changePublication(published: boolean) {
    setSaving(true)
    setError(null)
    try {
      await setGamePublished(gameId, published)
      onPublishedChange(published)
    } catch (err) {
      setError(
        err instanceof GameApiError
          ? err.message
          : 'We could not update the share link. Please try again.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setError(null)
    } catch {
      setError('We could not copy the link. Copy it from the text above instead.')
    }
  }

  return (
    <div role="dialog" aria-label="Share game">
      <label>
        <input
          type="checkbox"
          role="switch"
          checked={isPublished}
          disabled={saving}
          onChange={(event) => void changePublication(event.target.checked)}
        />
        Share link is {isPublished ? 'on' : 'off'}
      </label>
      <p>
        {isPublished
          ? 'Anyone with this link can play the latest version.'
          : "The link is off. Students will see that this game isn't available."}
      </p>
      <p>{link}</p>
      {error && <p role="alert" className="form-error">{error}</p>}
      <div className="button-row">
        <Button onClick={() => void copyLink()} disabled={!isPublished}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
        <Button onClick={onClose}>Close</Button>
      </div>
    </div>
  )
}

export default SharePopup
