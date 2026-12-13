
import handleRequest from '../src/serverless/index';

export const config = { runtime: 'edge' };

export default async function handler(request: Request): Promise<Response> {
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

  return handleRequest(new Request(target, request), {
    QQ_SESSION_SECRET: process.env.QQ_SESSION_SECRET,
    QQ_SESSION_SECRET_PREVIOUS: process.env.QQ_SESSION_SECRET_PREVIOUS,
  });
}
