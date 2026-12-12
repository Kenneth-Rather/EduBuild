//React hooks

import { useEffect, useState, type ReactNode } from 'react'
import { fetchCurrentTeacher, logout, type Teacher } from '../api/auth'
import { AuthContext } from './authContext'

export function AuthProvider({ children }: { children: ReactNode }) {
  const [teacher, setTeacher] = useState<Teacher | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let active = true
    fetchCurrentTeacher()
      .catch(() => null)
      .then((current) => {
        if (!active) return
        setTeacher(current)
        setIsLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const logIn = (loggedIn: Teacher) => {
    setTeacher(loggedIn)
  }

  const logOut = async () => {
    try {
      await logout()
    } finally {
      setTeacher(null)
    }
  }

  return (
    <AuthContext.Provider
      value={{ teacher, isLoggedIn: teacher !== null, isLoading, logIn, logOut }}
    >
      {children}
    </AuthContext.Provider>
  )
}
