//uses react-router (open-source)

import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { AccountNotFoundError, EmailNotVerifiedError, login } from '../api/auth'
import { useAuth } from '../auth/useAuth'
import AccountNotice from '../components/AccountNotice'
import AuthForm from '../components/AuthForm'

type Notice = { message: string; email: string }

function Login() {
  const { logIn } = useAuth()
  const navigate = useNavigate()
  const [notice, setNotice] = useState<Notice | null>(null)

  async function handleSubmit(form: FormData) {
    const email = String(form.get('email')).trim()
    setNotice(null)
    try {
      logIn(await login(email, String(form.get('password'))))
    } catch (err) {
      if (err instanceof AccountNotFoundError || err instanceof EmailNotVerifiedError) {
        setNotice({ message: err.message, email })
        return
      }
      throw err
    }
    navigate('/dashboard')
  }

  return (
    <AuthForm
      title="Log in"
      submitLabel="Log in"
      onSubmit={handleSubmit}
      footer={
        <>
          No account? <Link to="/register">Register</Link>
        </>
      }
    >
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      <p className="form-link">
        <Link to="/forgot-password">Forgot password?</Link>
      </p>
      {notice && <AccountNotice message={notice.message} email={notice.email} />}
    </AuthForm>
  )
}

export default Login
