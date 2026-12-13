import { createMqttListenOver, type MqttConnect, type QrEvent, type QrEventListener } from '@yakult-green-tea/qq-music-api/mqtt';

/**
 * Durable Object host for the QQ Music App MQTT QR channel.
 * It stores only transient QR data/events, never credentials or session tokens.
 */
interface DurableObjectStateLike {
  storage: {
    setAlarm(scheduledTime: number): Promise<void>;
    deleteAlarm(): Promise<void>;
  };
}

const MAX_TTL_MS = 180_000;

export const cloudflareMqttConnect: MqttConnect = (url, protocol, handlers) =>
  new Promise((resolve, reject) => {
    const socket = new WebSocket(url, protocol);
    socket.binaryType = 'arraybuffer';
    let opened = false;
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('MQTT handshake timeout'));
    }, 20_000);
    const onOpen = (): void => {
      opened = true;
      clearTimeout(timer);
      socket.removeEventListener('open', onOpen);
      resolve({
        send: data => {
          const frame = new Uint8Array(data.byteLength);
          frame.set(data);
          socket.send(frame.buffer);
        },
        close: () => socket.close(),
      });
    };
    socket.addEventListener('open', onOpen);
    socket.addEventListener('message', event => handlers.message(event.data));
    socket.addEventListener('close', () => {
      clearTimeout(timer);
      if (opened) handlers.close();
      else reject(new Error('MQTT WebSocket closed before opening'));
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      const error = new Error('MQTT WebSocket error');
      if (opened) handlers.error(error);
      else reject(error);
    });
  });

const isStateChange = (event: QrEvent): boolean => event.type !== 'waiting';
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

export class QqQrChannel {
  private readonly state: DurableObjectStateLike;
  private readonly connect: MqttConnect;
  private listener: QrEventListener | null = null;
  private opening: Promise<void> | null = null;
  private events: QrEvent[] = [];
  private image = '';
  private waiters: Array<() => void> = [];

  public constructor(state: DurableObjectStateLike, _env: unknown, connect: MqttConnect = cloudflareMqttConnect) {
    this.state = state;
    this.connect = connect;
  }

  public async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/open') {
        const body = (await request.json()) as { qrcodeId?: string; image?: string; ttlMs?: number };
        await this.open(String(body.qrcodeId ?? ''), String(body.image ?? ''), Number(body.ttlMs ?? 0));
        return json({ ok: true });
      }
      if (url.pathname === '/image') {
        if (!this.image) return json({ error: 'no qr image' }, 404);
        return json({ image: this.image });
      }
      if (url.pathname === '/poll') {
        const body = (await request.json()) as { budgetMs?: number };
        return json({ events: await this.poll(Number(body.budgetMs ?? 0)) });
      }
      if (url.pathname === '/close') {
        await this.release();
        return json({ ok: true });
      }
      return json({ error: 'unknown channel operation' }, 404);
    } catch {
      console.error('[qq-qr-channel] operation failed');
      return json({ error: 'channel operation failed' }, 502);
    }
  }

  public async alarm(): Promise<void> {
    await this.release();
  }

  private async open(qrcodeId: string, image: string, ttlMs: number): Promise<void> {
    if (!qrcodeId) throw new Error('open requires a qrcodeId');
    if (this.opening) return this.opening;
    if (this.listener) return;
    const ttl = Math.min(Math.max(ttlMs, 0), MAX_TTL_MS);
    this.image = image;
    this.opening = (async () => {
      const listener = createMqttListenOver(this.connect)(qrcodeId, event => this.record(event), ttl);
      this.listener = listener;
      void listener.done.catch(() => this.record({ type: 'loginFailed', payload: null }));
      await this.state.storage.setAlarm(Date.now() + ttl);
      await listener.ready;
    })();
    try {
      await this.opening;
    } catch (error) {
      await this.release();
      throw error;
    } finally {
      this.opening = null;
    }
  }

  private async poll(budgetMs: number): Promise<QrEvent[]> {
    if (!this.listener) return [{ type: 'timeout', payload: null }];
    if (this.events.some(isStateChange)) return [...this.events];
    await this.waitForChange(Math.min(Math.max(budgetMs, 0), MAX_TTL_MS));
    return [...this.events];
  }

  private waitForChange(budgetMs: number): Promise<void> {
    return new Promise<void>(resolve => {
      let settled = false;
      const done = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.waiters = this.waiters.filter(waiter => waiter !== done);
        resolve();
      };
      const timer = setTimeout(done, budgetMs);
      this.waiters.push(done);
    });
  }

  private record(event: QrEvent): void {
    this.events.push(event);
    if (!isStateChange(event)) return;
    for (const waiter of [...this.waiters]) waiter();
  }

  private async release(): Promise<void> {
    this.listener?.close();
    this.listener = null;
    this.image = '';
    for (const waiter of [...this.waiters]) waiter();
    await this.state.storage.deleteAlarm().catch(() => undefined);
  }
}
