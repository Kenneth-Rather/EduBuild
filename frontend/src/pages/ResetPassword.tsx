//uses react-router (open-source)

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AuthError, resetPassword } from '../api/auth'
import AuthForm from '../components/AuthForm'

function ResetPassword() {
  const [searchParams] = useSearchParams()
  const token = searchParams.get('token') ?? ''
  const [doneMessage, setDoneMessage] = useState('')

  async function handleSubmit(form: FormData) {
    const password = String(form.get('password'))
    if (password !== String(form.get('confirm'))) {
      throw new AuthError("The passwords don't match.")
    }
    setDoneMessage(await resetPassword(token, password))
  }

  if (!token) {
    return (
      <div className="auth-form">
        <h1>Reset password</h1>
        <p className="form-error" role="alert">
          This reset link is incomplete. Open the link from your email again.
        </p>
        <p>
          <Link to="/forgot-password">Request a new link</Link>
        </p>
      </div>
    )
  }

  if (doneMessage) {
    return (
      <div className="auth-form">
        <h1>Password reset</h1>
        <p role="status">{doneMessage}</p>
        <p>
          <Link to="/login" className="button-link">
            Log in
          </Link>
        </p>
      </div>
    )
  }

  return (
    <AuthForm
      title="Reset password"
      submitLabel="Save new password"
      onSubmit={handleSubmit}
      footer={
        <>
          Link expired? <Link to="/forgot-password">Request a new one</Link>
        </>
      }
    >
      <label>
        New password
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </label>
      <label>
        Confirm new password
        <input
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </label>
    </AuthForm>
  )
}

export default ResetPassword
