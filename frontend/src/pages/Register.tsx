//uses react-router (open-source)

import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { register } from '../api/auth'
import AuthForm from '../components/AuthForm'
import ResendVerification from '../components/ResendVerification'

function Register() {
  const [registeredEmail, setRegisteredEmail] = useState('')
  const location = useLocation()
  const suggestedEmail =
    typeof location.state?.email === 'string' ? location.state.email : ''

  async function handleSubmit(form: FormData) {
    const email = String(form.get('email')).trim()
    await register(String(form.get('name')), email, String(form.get('password')))
    setRegisteredEmail(email)
  }

  if (registeredEmail) {
    return (
      <div className="auth-form">
        <h1>Check your email</h1>
        <p>
          We sent a verification link to <strong>{registeredEmail}</strong>.
          Click it to activate your account, then log in.
        </p>
        <ResendVerification email={registeredEmail} />
        <p>
          <Link to="/login">Go to log in</Link>
        </p>
      </div>
    )
  }

  return (
    <AuthForm
      title="Register"
      submitLabel="Create account"
      onSubmit={handleSubmit}
      footer={
        <>
          Already have an account? <Link to="/login">Log in</Link>
        </>
      }
    >
      <label>
        Name
        <input name="name" autoComplete="name" required />
      </label>
      <label>
        Email
        <input
          name="email"
          type="email"
          autoComplete="email"
          defaultValue={suggestedEmail}
          required
        />
      </label>
      <label>
        Password
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </label>
    </AuthForm>
  )
}

export default Register
