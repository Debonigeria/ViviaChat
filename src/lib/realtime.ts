import { auth } from './firebase';

type EventHandler = (event: Record<string, unknown>) => void;

class VividRealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<EventHandler>();
  private reconnectTimer: number | null = null;
  private activeUid: string | null = null;
  private displayName = 'Member';
  private joinedRooms = new Set<string>();
  private intentionalClose = false;

  connect(uid: string, displayName: string) {
    this.activeUid = uid;
    this.displayName = displayName;
    this.intentionalClose = false;

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws`;
    const socket = new WebSocket(wsUrl);
    this.ws = socket;

    socket.onopen = async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (token && socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: 'auth', token, displayName: this.displayName }));
        }
      } catch {
        // Retry on reconnect
      }
    };

    socket.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(String(evt.data)) as Record<string, unknown>;
        if (parsed.type === 'auth:ok') {
          for (const rk of this.joinedRooms) {
            this.send({ type: 'room:join', roomKey: rk });
          }
        }
        for (const fn of this.listeners) {
          fn(parsed);
        }
      } catch {
        // Ignore invalid frame
      }
    };

    socket.onclose = () => {
      this.ws = null;
      if (!this.intentionalClose && this.activeUid) {
        if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
        this.reconnectTimer = window.setTimeout(() => {
          if (this.activeUid) this.connect(this.activeUid, this.displayName);
        }, 2500);
      }
    };
  }

  disconnect() {
    this.intentionalClose = true;
    this.activeUid = null;
    this.joinedRooms.clear();
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  send(payload: Record<string, unknown>) {
    if (payload.type === 'room:join' && typeof payload.roomKey === 'string') {
      this.joinedRooms.add(payload.roomKey);
    } else if (payload.type === 'room:leave' && typeof payload.roomKey === 'string') {
      this.joinedRooms.delete(payload.roomKey);
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  subscribe(handler: EventHandler): () => void {
    this.listeners.add(handler);
    return () => {
      this.listeners.delete(handler);
    };
  }
}

export const realtime = new VividRealtimeClient();
