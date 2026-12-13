import handleRequest, { type QqQrRelay, type QrEvent, type ServerlessEnv } from '@yakult-green-tea/qq-music-api/serverless';

/** Cloudflare host adapter for the QQ Music API's serverless runtime. */
export type QqServerlessEnv = ServerlessEnv & {
  QQ_QR_CHANNEL?: DurableObjectNamespaceLike;
};

type DurableObjectNamespaceLike = {
  idFromName(name: string): DurableObjectIdLike;
  get(id: DurableObjectIdLike): { fetch(request: Request): Promise<Response> };
};
type DurableObjectIdLike = { toString(): string };

const channelName = async (qrcodeId: string, secret: string): Promise<string> => {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`qr:${qrcodeId}`));
  return [...new Uint8Array(mac)].map(byte => byte.toString(16).padStart(2, '0')).join('');
};

const createDurableObjectRelay = (namespace: DurableObjectNamespaceLike, secret: string): QqQrRelay => {
  const call = async (qrcodeId: string, operation: string, body?: unknown): Promise<Response> => {
    const stub = namespace.get(namespace.idFromName(await channelName(qrcodeId, secret)));
    return stub.fetch(
      new Request(`https://qq-qr-channel${operation}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body ?? {}),
      }),
    );
  };
  const expectOk = async (response: Response, what: string): Promise<Record<string, unknown>> => {
    if (!response.ok) throw new Error(`QQ QR channel ${what} failed: HTTP ${response.status}`);
    return (await response.json()) as Record<string, unknown>;
  };
  return {
    open: async (qrcodeId, image, ttlMs) => {
      await expectOk(await call(qrcodeId, '/open', { qrcodeId, image, ttlMs }), 'open');
    },
    image: async qrcodeId => String((await expectOk(await call(qrcodeId, '/image'), 'image')).image ?? ''),
    poll: async (qrcodeId, budgetMs) => {
      const body = await expectOk(await call(qrcodeId, '/poll', { budgetMs }), 'poll');
      return Array.isArray(body.events) ? (body.events as QrEvent[]) : [];
    },
    close: async qrcodeId => {
      await expectOk(await call(qrcodeId, '/close'), 'close');
    },
  };
};

const relayFor = (env: QqServerlessEnv): QqQrRelay | undefined =>
  env.QQ_QR_CHANNEL && env.QQ_SESSION_SECRET
    ? createDurableObjectRelay(env.QQ_QR_CHANNEL, env.QQ_SESSION_SECRET)
    : undefined;

/**
 * This worker serves the same root-level API paths as the existing Vercel deployment:
 * /login/channels, /search, /getMusicPlay/:songmid, etc.
 */
export async function handleQqServerlessRequest(
  request: Request,
  pathname: string,
  search: string,
  env: QqServerlessEnv,
): Promise<Response> {
  const origin = new URL(request.url).origin;
  const target = new URL(`${pathname.startsWith('/') ? pathname : `/${pathname}`}${search}`, origin);
  return handleRequest(
    new Request(target, request),
    {
      QQ_SESSION_SECRET: env.QQ_SESSION_SECRET,
      QQ_SESSION_SECRET_PREVIOUS: env.QQ_SESSION_SECRET_PREVIOUS,
      QQ_PLAYBACK_HINTS_ENABLED: env.QQ_PLAYBACK_HINTS_ENABLED,
      QQ_PLAYBACK_FALLBACK_ENABLED: env.QQ_PLAYBACK_FALLBACK_ENABLED,
      QQ_PTLOGIN_HTTP_ENABLED: env.QQ_PTLOGIN_HTTP_ENABLED,
      QQ_UNVERIFIED_WRITES_ENABLED: env.QQ_UNVERIFIED_WRITES_ENABLED,
    },
    { qqRelay: relayFor(env) },
  );
}
