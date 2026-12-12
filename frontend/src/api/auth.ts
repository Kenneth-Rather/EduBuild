//From scratch 

import { API_URL } from './client'

export class AuthError extends Error {}

export class EmailNotVerifiedError extends AuthError {}

export class AccountNotFoundError extends AuthError {}

export type Teacher = {
  id: number
  name: string
  email: string
}

type AuthResponse = {
  status?: string
  message?: string
  code?: string
  teacher?: Teacher
}

const FALLBACK_MESSAGE = 'Something went wrong. Please try again.'

async function send(
  path: string,
  method: 'GET' | 'POST',
  data?: Record<string, string>,
): Promise<{ ok: boolean; status: number; body: AuthResponse }> {
  let response: Response
  try {
    response = await fetch(`${API_URL}/api/auth/${path}/`, {
      method,
      credentials: 'include',
      headers: data ? { 'Content-Type': 'application/json' } : undefined,
      body: data ? JSON.stringify(data) : undefined,
    })
  } catch {
    throw new AuthError("Couldn't reach the server. Please try again.")
  }

  let body: AuthResponse
  try {
    body = await response.json()
  } catch {
    body = {}
  }
  return { ok: response.ok, status: response.status, body }
}

function throwFor(body: AuthResponse): never {
  const message = body.message ?? FALLBACK_MESSAGE
  if (body.code === 'email_not_verified') throw new EmailNotVerifiedError(message)
  if (body.code === 'account_not_found') throw new AccountNotFoundError(message)
  throw new AuthError(message)
}

async function post(path: string, data: Record<string, string> = {}) {
  const result = await send(path, 'POST', data)
  if (!result.ok) throwFor(result.body)
  return result.body
}

export async function login(email: string, password: string): Promise<Teacher> {
  const body = await post('login', { email, password })
  if (!body.teacher) throw new AuthError(FALLBACK_MESSAGE)
  return body.teacher
}

export async function register(
  name: string,
  email: string,
  password: string,
): Promise<void> {
  await post('register', { name, email, password })
}

export async function logout(): Promise<void> {
  await post('logout')
}

export async function verifyEmail(token: string): Promise<string> {
  const body = await post('verify-email', { token })
  return body.message ?? 'Your email is verified. You can now log in.'
}

export async function resendVerification(email: string): Promise<string> {
  const body = await post('resend-verification', { email })
  return body.message ?? 'If that account still needs verifying, a new link is on its way.'
}

export async function forgotPassword(email: string): Promise<string> {
  const body = await post('forgot-password', { email })
  return body.message ?? 'Check your email for a link to reset your password.'
}

export async function resetPassword(token: string, password: string): Promise<string> {
  const body = await post('reset-password', { token, password })
  return body.message ?? 'Your password has been reset. You can now log in.'
}

export async function updateName(name: string): Promise<Teacher> {
  const body = await post('update-name', { name })
  if (!body.teacher) throw new AuthError(FALLBACK_MESSAGE)
  return body.teacher
}

export async function deleteAccount(password: string): Promise<void> {
  await post('delete-account', { password })
}

export async function fetchCurrentTeacher(): Promise<Teacher | null> {
  const result = await send('me', 'GET')
  if (result.status === 401) return null
  if (!result.ok || !result.body.teacher) throwFor(result.body)
  return result.body.teacher
}
