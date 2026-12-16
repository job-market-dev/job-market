import { timingSafeEqual } from 'node:crypto';

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

const REALM = 'Basic realm="evals", charset="UTF-8"';

function sameText(received: string, expected: string): boolean {
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function passwordOf(header: string | null): string | undefined {
  if (header?.startsWith('Basic ') !== true) return undefined;
  const decoded = Buffer.from(header.slice('Basic '.length), 'base64').toString(
    'utf8',
  );
  const colon = decoded.indexOf(':');
  return colon === -1 ? undefined : decoded.slice(colon + 1);
}

export function proxy(request: NextRequest): NextResponse {
  const password = process.env['EVALS_PASSWORD'];
  const received = passwordOf(request.headers.get('authorization'));
  if (
    password === undefined ||
    password === '' ||
    received === undefined ||
    !sameText(received, password)
  )
    return new NextResponse('Нужен пароль', {
      status: 401,
      headers: { 'www-authenticate': REALM },
    });
  return NextResponse.next();
}

export const config = {
  matcher: ['/evals', '/evals/:path*'],
};
