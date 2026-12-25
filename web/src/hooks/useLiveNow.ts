import { useEffect, useState } from 'react';

/**
 * Returns a current timestamp in milliseconds that ticks once per second
 * ONLY while `active` is true (zero timers when nothing is running).
 */
export function useLiveNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  return now;
}
