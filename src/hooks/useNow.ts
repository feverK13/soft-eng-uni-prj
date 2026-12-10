import { useEffect, useState } from 'react'

/** Поточний час, що оновлюється з заданим інтервалом (мс): для «зараз на зміні», годин сьогодні тощо. */
export function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), intervalMs)
    return () => window.clearInterval(id)
  }, [intervalMs])
  return now
}
