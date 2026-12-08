'use client';

import { useEffect, useRef, useState } from 'react';
import { liveStreamPath } from '@bizgo/contracts';
import { useBackoffice } from '@/components/AuthGate';

/**
 * Staff realtime refresh over SSE (cookie session). The stream only says "something changed"; callers refetch.
 * While the stream is down it polls every 15 s. A stream the browser gave up on (typically 401 after the 15-minute
 * access token expired during a reconnect) is re-opened: one authenticated call first, which refreshes the session
 * through the client's auto-refresh, then a new EventSource.
 */
export function useLive(onChange: () => void): boolean {
  const { api } = useBackoffice();
  const [live, setLive] = useState(false);
  const cb = useRef(onChange);
  cb.current = onChange;

  useEffect(() => {
    const base = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000';
    let timer: number | undefined;
    let poll: number | undefined;
    let retry: number | undefined;
    let retrying = false;
    let wasDown = false;
    let es: EventSource | null = null;
    let stopped = false;

    const fire = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => cb.current(), 150);
    };

    const connect = () => {
      if (stopped) return;
      const src = new EventSource(`${base}${liveStreamPath.admin}`, { withCredentials: true });
      es = src;
      src.onopen = () => {
        setLive(true);
        window.clearInterval(poll);
        poll = undefined;
        // events missed while the stream was down
        if (wasDown) cb.current();
        wasDown = false;
      };
      src.addEventListener('order', fire);
      src.addEventListener('support', fire);
      src.onerror = () => {
        setLive(false);
        wasDown = true;
        if (poll === undefined) poll = window.setInterval(() => cb.current(), 15_000);
        if (src.readyState === EventSource.CLOSED && !retrying) {
          retrying = true;
          src.close();
          retry = window.setTimeout(() => {
            api.admin.orders.summary().then(
              () => undefined,
              () => undefined,
            );
            window.setTimeout(() => {
              retrying = false;
              connect();
            }, 1500);
          }, 5000);
        }
      };
    };
    connect();

    return () => {
      stopped = true;
      es?.close();
      window.clearTimeout(timer);
      window.clearTimeout(retry);
      window.clearInterval(poll);
    };
  }, [api]);

  return live;
}
