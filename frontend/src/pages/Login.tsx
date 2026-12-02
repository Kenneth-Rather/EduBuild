import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { EmailNotVerifiedError, login } from '../api/auth'
import { useAuth } from '../auth/useAuth'
import AuthForm from '../components/AuthForm'
import ResendVerification from '../components/ResendVerification'

function Login() {
  const { logIn } = useAuth()
  const navigate = useNavigate()
  const [unverifiedEmail, setUnverifiedEmail] = useState('')

  async function handleSubmit(form: FormData) {
    const email = String(form.get('email')).trim()
    setUnverifiedEmail('')
    try {
      logIn(await login(email, String(form.get('password'))))
    } catch (err) {
      if (err instanceof EmailNotVerifiedError) setUnverifiedEmail(email)
      throw err
    }
    navigate('/dashboard')
  }

  return (
    <>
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
      </AuthForm>
      {unverifiedEmail && (
        <div className="auth-form">
          <ResendVerification email={unverifiedEmail} />
        </div>
      )}
    </>
  )
}

export default Login
