// uses react-router (open source)

import { Link } from 'react-router'
import { useAuth } from '../auth/useAuth'

function Landing() {
  // Logged-in teachers can visit too (via the EduBuild logo); their button
  // goes to their games instead of the log-in page.
  const { isLoggedIn } = useAuth()

  return (
    <section className="landing">
      <h1>EduBuild</h1>
      <p className="landing-tagline">Your all-in-one student engagement tool</p>
      <p className="landing-start">
        <Link
          to={isLoggedIn ? '/dashboard' : '/login'}
          className="button-link large"
        >
          {isLoggedIn ? 'Go to My Games' : 'Get Started'}
        </Link>
      </p>
    </section>
  )
}

export default Landing
