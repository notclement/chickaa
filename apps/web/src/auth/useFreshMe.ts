import { useEffect } from 'react';
import { useAuth } from './AuthContext.tsx';

/** Re-reads my profile when a screen opens, so Supporter status and admin changes show at once. */
export function useFreshMe(): void {
  const { sync } = useAuth();
  useEffect(() => {
    void sync();
  }, [sync]);
}
