import type { ReactNode } from 'react'
import type { Employee } from '../models'
import type { ApiClient } from './ApiClient'
import { ApiContext, SessionContext } from './context'

export function ApiProvider({ api, children }: { api: ApiClient; children: ReactNode }) {
  return <ApiContext.Provider value={api}>{children}</ApiContext.Provider>
}

export function SessionProvider({ user, children }: { user: Employee; children: ReactNode }) {
  return <SessionContext.Provider value={user}>{children}</SessionContext.Provider>
}
