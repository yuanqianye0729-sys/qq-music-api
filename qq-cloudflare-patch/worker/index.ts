import { handleQqServerlessRequest, type QqServerlessEnv } from './qq';
export { QqQrChannel } from './qqQrChannel';

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-QQ-Session, Authorization',
  'Access-Control-Expose-Headers': 'X-QQ-Session',
  'Access-Control-Max-Age': '86400',
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) headers.set(key, value);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: QqServerlessEnv): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
    try {
      const url = new URL(request.url);
      const response = await handleQqServerlessRequest(request, url.pathname, url.search, env);
      return withCors(response);
    } catch {
      return withCors(
        new Response(JSON.stringify({ code: 502, message: 'QQ serverless route failed' }), {
          status: 502,
          headers: { 'content-type': 'application/json; charset=utf-8' },
        }),
      );
    }
  },
};
