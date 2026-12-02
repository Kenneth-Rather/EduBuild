// uses react-router (open source)

import { Navigate, Outlet } from 'react-router'
import { useAuth } from './useAuth'

// Wraps teacher-only routes: sends logged-out visitors to Login.
function RequireAuth() {
  const { isLoggedIn, isLoading } = useAuth()
  if (isLoading) return <p>Loading...</p>
  return isLoggedIn ? <Outlet /> : <Navigate to="/login" replace />
}

export default RequireAuth
