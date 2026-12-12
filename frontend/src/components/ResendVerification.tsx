//React hooks

import { useState } from 'react'
import { AuthError, resendVerification } from '../api/auth'
import Button from './Button'

function ResendVerification({ email }: { email: string }) {
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function handleClick() {
    setSending(true)
    setMessage('')
    setError('')
    try {
      setMessage(await resendVerification(email))
    } catch (err) {
      setError(
        err instanceof AuthError
          ? err.message
          : 'Something went wrong. Please try again.',
      )
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <Button onClick={handleClick} disabled={sending}>
        {sending ? 'Sending...' : 'Resend verification email'}
      </Button>
      {message && <p role="status">{message}</p>}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

export default ResendVerification
