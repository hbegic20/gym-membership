import { NextResponse, type NextRequest } from 'next/server';
import { hasSessionCookie } from './features/auth/session-cookie';
import { serverEnv } from './lib/server-env';

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith('/api/')) {
    return NextResponse.rewrite(new URL(`${pathname}${search}`, serverEnv().apiUrl));
  }
  if (!hasSessionCookie(request.cookies.getAll().map((cookie) => cookie.name))) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/api/:path*', '/admin/:path*', '/reception/:path*', '/app/:path*'],
};
