//uses react-router (open-source)

import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AuthError, verifyEmail } from '../api/auth'

type Status = 'verifying' | 'verified' | 'failed'

function VerifyEmail() {
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') ?? ''
  const [status, setStatus] = useState<Status>(token ? 'verifying' : 'failed')
  const [message, setMessage] = useState(
    token ? '' : 'This verification link is incomplete. Open the link from your email again.',
  )
  const requested = useRef(false)

  useEffect(() => {
    if (!token || requested.current) return
    requested.current = true
    verifyEmail(token).then(
      (text) => {
        setMessage(text)
        setStatus('verified')
      },
      (err) => {
        setMessage(
          err instanceof AuthError
            ? err.message
            : 'Something went wrong. Please try again.',
        )
        setStatus('failed')
      },
    )
  }, [token])

  if (status === 'verifying') {
    return (
      <div className="auth-form">
        <h1>Verifying your email...</h1>
      </div>
    )
  }

  if (status === 'verified') {
    return (
      <div className="auth-form">
        <h1>Email verified</h1>
        <p role="status">{message}</p>
        <p>
          <Link to="/login" className="button-link">
            Log in
          </Link>
        </p>
      </div>
    )
  }

  return (
    <div className="auth-form">
      <h1>Couldn't verify your email</h1>
      <p className="form-error" role="alert">
        {message}
      </p>
      <p>
        <Link to="/login">Go to log in</Link>
      </p>
    </div>
  )
}

export default VerifyEmail
