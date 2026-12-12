//React context

import { createContext } from 'react'
import type { Teacher } from '../api/auth'

export type Auth = {
  teacher: Teacher | null
  isLoggedIn: boolean
  isLoading: boolean
  logIn: (teacher: Teacher) => void
  logOut: () => Promise<void>
}

export const AuthContext = createContext<Auth | null>(null)
