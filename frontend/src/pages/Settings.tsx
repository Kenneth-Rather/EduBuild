//uses react-router (open-source)

import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import { AuthError, deleteAccount, updateName } from '../api/auth'
import { useAuth } from '../auth/useAuth'
import Button from '../components/Button'

function Settings() {
  const { teacher, logIn, logOut } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [nameError, setNameError] = useState('')
  const [nameMessage, setNameMessage] = useState('')
  const [savingName, setSavingName] = useState(false)

  async function handleNameChange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name'))
    setNameError('')
    setNameMessage('')
    setSavingName(true)
    try {
      logIn(await updateName(name))
      setNameMessage('Your name has been updated.')
    } catch (err) {
      setNameError(
        err instanceof AuthError ? err.message : 'Something went wrong. Please try again.',
      )
    } finally {
      setSavingName(false)
    }
  }

  async function handleDelete(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const password = String(new FormData(event.currentTarget).get('password'))
    if (
      !window.confirm(
        'Delete your EduBuild account? This permanently removes your account and cannot be undone.',
      )
    ) {
      return
    }
    setError('')
    setDeleting(true)
    try {
      await deleteAccount(password)
    } catch (err) {
      setError(
        err instanceof AuthError ? err.message : 'Something went wrong. Please try again.',
      )
      setDeleting(false)
      return
    }
    await logOut().catch(() => undefined)
    navigate('/')
  }

  return (
    <div className="page-form">
      <h1>Settings</h1>
      <form onSubmit={handleNameChange}>
        <fieldset>
          <legend>Account</legend>
          <p>
            <strong>Email:</strong> {teacher?.email}
          </p>
          <label>
            Name
            <input
              name="name"
              autoComplete="name"
              defaultValue={teacher?.name}
              maxLength={150}
              required
            />
          </label>
          {nameMessage && <p role="status">{nameMessage}</p>}
          {nameError && (
            <p className="form-error" role="alert">
              {nameError}
            </p>
          )}
          <Button type="submit" className="settings-button" disabled={savingName}>
            {savingName ? 'Saving...' : 'Save name'}
          </Button>
        </fieldset>
      </form>
      <form className="danger-zone" onSubmit={handleDelete}>
        <fieldset>
          <legend>Delete account</legend>
          <p>
            Deleting your account permanently removes it and your saved game records.
            This cannot be undone.
          </p>
          <label>
            Enter your password to confirm
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" className="danger-button" disabled={deleting}>
            {deleting ? 'Deleting...' : 'Delete my account'}
          </Button>
        </fieldset>
      </form>
    </div>
  )
}

export default Settings
