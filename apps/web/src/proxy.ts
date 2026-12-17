import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import { hasEvalsPassword } from './evals-password.ts';

const REALM = 'Basic realm="evals", charset="UTF-8"';

export function proxy(request: NextRequest): NextResponse {
  if (
    hasEvalsPassword(
      request.headers.get('authorization'),
      process.env['EVALS_PASSWORD'],
    )
  )
    return NextResponse.next();
  return new NextResponse('Нужен пароль эвалов', {
    status: 401,
    headers: { 'www-authenticate': REALM },
  });
}

export const config = {
  matcher: ['/evals', '/evals/:path*'],
};
