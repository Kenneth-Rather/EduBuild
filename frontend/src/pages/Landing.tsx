// uses react-router (open source)

import { Link, Navigate } from 'react-router'
import { useAuth } from '../auth/useAuth'

function Landing() {
  const { isLoggedIn } = useAuth()
  if (isLoggedIn) return <Navigate to="/dashboard" replace />

  return (
    <>
      <h1>EduBuild</h1>
      <p>Your all-in-one student engagement tool</p>
      <p className="landing-start">
        <Link to="/login" className="button-link large">
          Get Started
        </Link>
      </p>
    </>
  )
}

export default Landing
