// Where the buses are now, asked for every few seconds and apart from the other records.
import { useEffect, useState } from 'react';
import { api } from '../auth';

export interface BusPosition {
  tripId: string;
  lat: number;
  lng: number;
  /** How long ago the bus sent it. It keeps growing while no news arrives. */
  secondsAgo: number;
}

const EVERY = 5000;

/** Asks only while `active` and the page is showing. */
export function useBusPositions(active: boolean): BusPosition[] {
  const [answer, setAnswer] = useState<{ list: BusPosition[]; at: number }>({ list: [], at: 0 });
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (!active) return;
    let stopped = false;
    let busy = false;
    const ask = async () => {
      setNow(performance.now());
      if (document.hidden || busy) return;
      busy = true;
      try {
        const list = await api<BusPosition[]>('/api/bus-positions');
        if (stopped) return;
        setAnswer({ list, at: performance.now() });
        setNow(performance.now());
      } catch {
        // The last answer stays, and its age shows that it is old.
      } finally {
        busy = false;
      }
    };
    void ask();
    const timer = window.setInterval(ask, EVERY);
    document.addEventListener('visibilitychange', ask);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', ask);
    };
  }, [active]);

  if (!active) return [];
  const waited = Math.max(0, Math.round((now - answer.at) / 1000));
  return answer.list.map((p) => ({ ...p, secondsAgo: p.secondsAgo + waited }));
}
