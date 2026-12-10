import { createContext, useContext, useSyncExternalStore } from 'react'
import type { Employee } from '../models'
import type { ApiClient, Snapshot } from './ApiClient'

// Контексти й хуки API та сесії (D27, D28). Провайдери — у session.tsx.

export const ApiContext = createContext<ApiClient | null>(null)
export const SessionContext = createContext<Employee | null>(null)

export function useApi(): ApiClient {
  const api = useContext(ApiContext)
  if (!api) throw new Error('useApi викликано поза ApiProvider')
  return api
}

/** Актуальний знімок даних; компонент перемальовується після кожної зміни в API. */
export function useSnapshot(): Snapshot {
  const api = useApi()
  return useSyncExternalStore(api.subscribe, api.getSnapshot)
}

/** Користувач, що увійшов. Працює лише всередині SessionProvider (тобто після входу). */
export function useUser(): Employee {
  const user = useContext(SessionContext)
  if (!user) throw new Error('useUser викликано поза SessionProvider')
  return user
}
