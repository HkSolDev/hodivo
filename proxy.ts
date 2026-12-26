import { NextResponse, type NextRequest } from 'next/server';
import { formatRobotsTxt } from './app/robots';
import { findJobHub } from './components/jobs/job-hubs';
import { hasPublicMarkdown, prefersMarkdown } from './lib/markdown-negotiation';

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    pathname === '/robots.txt'
  ) {
    return new NextResponse(formatRobotsTxt(process.env.SITE_URL), {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    });
  }

  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    hasPublicMarkdown(pathname) &&
    prefersMarkdown(request.headers.get('accept'))
  ) {
    const targetPath = pathname === '/' ? '/md' : `/md${pathname}`;
    const rewriteUrl = new URL(`${targetPath}${search}`, request.url);
    return NextResponse.rewrite(rewriteUrl);
  }

  if (
    (request.method === 'GET' || request.method === 'HEAD') &&
    pathname.startsWith('/jobs/')
  ) {
    const slug = pathname.slice('/jobs/'.length);
    if (slug && !slug.includes('/') && findJobHub(slug)) {
      const rewriteUrl = new URL(`/jobs/hub/${slug}${search}`, request.url);
      const response = NextResponse.rewrite(rewriteUrl);
      response.headers.set('Vary', 'Accept');
      return response;
    }
  }

  const response = NextResponse.next();
  response.headers.set('Vary', 'Accept');
  return response;
}

export const config = {
  matcher: ['/((?!api/|_next/static/|_next/image/|md(?:/|$)|favicon\\.ico).*)'],
};
