//uses react-router (open-source)

import { useState } from 'react'
import { Link } from 'react-router'
import {
  AccountNotFoundError,
  EmailNotVerifiedError,
  forgotPassword,
} from '../api/auth'
import AccountNotice from '../components/AccountNotice'
import AuthForm from '../components/AuthForm'

type Notice = { message: string; email: string }

function ForgotPassword() {
  const [sentTo, setSentTo] = useState('')
  const [notice, setNotice] = useState<Notice | null>(null)

  async function handleSubmit(form: FormData) {
    const email = String(form.get('email')).trim()
    setNotice(null)
    try {
      await forgotPassword(email)
    } catch (err) {
      if (err instanceof AccountNotFoundError || err instanceof EmailNotVerifiedError) {
        setNotice({ message: err.message, email })
        return
      }
      throw err
    }
    setSentTo(email)
  }

  if (sentTo) {
    return (
      <div className="auth-form">
        <h1>Check your email</h1>
        <p>
          We sent a password reset link to <strong>{sentTo}</strong>. The link
          expires in 1 hour.
        </p>
        <p>
          <Link to="/login">Back to log in</Link>
        </p>
      </div>
    )
  }

  return (
    <AuthForm
      title="Forgot password"
      submitLabel="Send reset link"
      onSubmit={handleSubmit}
      footer={
        <>
          Remembered it? <Link to="/login">Log in</Link>
        </>
      }
    >
      <p>Enter your account's email and we'll send you a link to reset your password.</p>
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      {notice && <AccountNotice message={notice.message} email={notice.email} />}
    </AuthForm>
  )
}

export default ForgotPassword
