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

const SEND_EVERY = 10000;

export type Sharing = 'starting' | 'sharing' | 'insecure' | 'blocked' | 'no-fix' | 'not-sent';

/**
 * Sends this phone's location as the bus's position while a trip is given. Each send takes a new
 * reading, so a phone that loses GPS goes quiet and the map says the bus is not live.
 */
export function useShareLocation(tripId: string | undefined): Sharing {
  const [sharing, setSharing] = useState<Sharing>('starting');

  useEffect(() => {
    if (!tripId) return;
    // Browsers give out a location only over HTTPS, or on this computer itself.
    if (!window.isSecureContext || !navigator.geolocation) {
      setSharing('insecure');
      return;
    }
    setSharing('starting');
    let stopped = false;
    let busy = false;
    let awake: WakeLockSentinel | undefined;

    const finish = (result: Sharing) => {
      busy = false;
      if (!stopped) setSharing(result);
    };
    const send = () => {
      if (busy) return;
      busy = true;
      navigator.geolocation.getCurrentPosition(
        ({ coords }) => {
          if (stopped) return;
          api(`/api/trips/${tripId}/position`, 'POST', { lat: coords.latitude, lng: coords.longitude }).then(
            () => finish('sharing'),
            () => finish('not-sent'),
          );
        },
        (problem) => finish(problem.code === problem.PERMISSION_DENIED ? 'blocked' : 'no-fix'),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
      );
    };

    // A locked phone stops sending, so keep the screen on where the browser can.
    const stayAwake = async () => {
      try {
        const lock = await navigator.wakeLock?.request('screen');
        if (stopped) await lock?.release();
        else awake = lock;
      } catch {
        // Hidden page, low battery or an old phone: the screen sleeps as usual.
      }
    };
    const shown = () => {
      if (document.hidden) return;
      void stayAwake();
      send();
    };

    void stayAwake();
    send();
    const timer = window.setInterval(send, SEND_EVERY);
    document.addEventListener('visibilitychange', shown);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', shown);
      void awake?.release().catch(() => {});
    };
  }, [tripId]);

  return sharing;
}
