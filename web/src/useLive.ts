import { useEffect, useRef, useState } from 'react';
import type { LiveEvent } from './api';

export function useLive(token: string | null, onEvent: (event: LiveEvent) => void): boolean {
  const [connected, setConnected] = useState(false);
  const eventHandler = useRef(onEvent);

  useEffect(() => {
    eventHandler.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!token) {
      setConnected(false);
      return;
    }

    let stopped = false;
    let socket: WebSocket | null = null;
    let retryTimer: number | undefined;
    let attempt = 0;

    const connect = () => {
      if (stopped) {
        return;
      }
      const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws';
      socket = new WebSocket(`${scheme}://${window.location.host}/ws`);

      socket.addEventListener('open', () => {
        attempt = 0;
        setConnected(true);
        socket?.send(JSON.stringify({ token }));
      });

      socket.addEventListener('message', (message) => {
        try {
          const event = JSON.parse(String(message.data)) as LiveEvent;
          if (event && (event.type === 'alert' || event.type === 'reading')) {
            eventHandler.current(event);
          }
        } catch {
          return;
        }
      });

      socket.addEventListener('close', () => {
        setConnected(false);
        if (stopped) {
          return;
        }
        attempt += 1;
        const delay = Math.min(30000, 1000 * 2 ** Math.min(attempt, 5));
        retryTimer = window.setTimeout(connect, delay);
      });

      socket.addEventListener('error', () => {
        socket?.close();
      });
    };

    connect();

    return () => {
      stopped = true;
      setConnected(false);
      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer);
      }
      const current = socket;
      socket = null;
      current?.close();
    };
  }, [token]);

  return connected;
}
