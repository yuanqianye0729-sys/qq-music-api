import handleRequest from '../src/serverless/index';

export const config = { runtime: 'edge', regions: ['hkg1'] };

// 允许网页跨域调用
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

export default async function handler(request: Request): Promise<Response> {
  // 浏览器跨域前的预检请求：直接放行
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const params = new URLSearchParams(url.search);
  const path = params.get('path') ?? '';
  params.delete('path');

  const normalized = path.startsWith('/') ? path : `/${path}`;
  const search = params.toString();
  const target = new URL(
    `${normalized}${search ? `?${search}` : ''}`,
    url.origin
  );

  try {
    const response = await handleRequest(new Request(target, request), {
      QQ_SESSION_SECRET: process.env.QQ_SESSION_SECRET,
      QQ_SESSION_SECRET_PREVIOUS: process.env.QQ_SESSION_SECRET_PREVIOUS,
    });
    return withCors(response);
  } catch (error) {
    return withCors(
      new Response(
        JSON.stringify({ code: 500, message: error instanceof Error ? error.message : 'internal error' }),
        { status: 500, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
      )
    );
  }
}
