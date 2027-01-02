import type { NextConfig } from 'next';
import { vendorRoot } from './lib/prepare-file/vendor';
import { examUpdateRedirects } from './src/lib/exam-update-redirects';

const staticToolCacheControl =
  'public, max-age=0, s-maxage=86400, stale-while-revalidate=604800, stale-if-error=604800';

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingIncludes: {
    '/': ['./content/affiliates/**/*'],
    '/jobs': ['./content/affiliates/**/*'],
    '/jobs/**': ['./content/affiliates/**/*'],
    '/exam-updates': ['./content/affiliates/**/*'],
    '/exam-updates/**': ['./content/affiliates/**/*'],
    '/papers/**': ['./content/affiliates/**/*'],
  },
  devIndicators: process.env.APTUS_LOCAL_REVIEW === '1' ? false : undefined,
  distDir:
    process.env.APTUS_LOCAL_REVIEW === '1' ? '.next-design-review' : '.next',
  typescript: {
    tsconfigPath: 'tsconfig.next.json',
  },
  async headers() {
    return [
      {
        // Course pages are the same for everyone; ticks load separately from
        // the API. Only the CDN keeps them, so browsers always ask it.
        source: '/prepare/government/:path*',
        headers: [
          {
            key: 'CDN-Cache-Control',
            value: 'public, s-maxage=3600, stale-while-revalidate=86400',
          },
        ],
      },
      {
        source: '/auth.md',
        headers: [
          { key: 'Content-Type', value: 'text/markdown; charset=utf-8' },
          { key: 'X-Robots-Tag', value: 'noindex' },
        ],
      },
      {
        source: '/',
        headers: [
          {
            key: 'Link',
            value:
              '</.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json", </api/openapi.json>; rel="service-desc", </llms.txt>; rel="service-doc", </llms.txt>; rel="describedby"; type="text/plain"',
          },
        ],
      },
      {
        source: '/:policy(privacy|terms)',
        headers: [
          {
            key: 'CDN-Cache-Control',
            value: 'public, s-maxage=86400',
          },
        ],
      },
      {
        source: `${vendorRoot}/:path*`,
        headers: [
          {
            key: 'Cache-Control',
            value: 'public, max-age=31536000, immutable',
          },
        ],
      },
      {
        source: '/tools/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: staticToolCacheControl,
          },
        ],
      },
      {
        source: '/typing',
        headers: [
          {
            key: 'Cache-Control',
            value: staticToolCacheControl,
          },
        ],
      },
      {
        source: '/typing/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: staticToolCacheControl,
          },
        ],
      },
      {
        source: '/admin/:path*',
        headers: [
          {
            key: 'Cache-Control',
            value: 'private, no-store, no-cache, must-revalidate, max-age=0',
          },
          {
            key: 'Pragma',
            value: 'no-cache',
          },
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow',
          },
        ],
      },
      {
        source: '/profile',
        headers: [
          {
            key: 'Cache-Control',
            value: 'private, no-store, no-cache, must-revalidate, max-age=0',
          },
          {
            key: 'Pragma',
            value: 'no-cache',
          },
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow',
          },
        ],
      },
      {
        source: '/results',
        headers: [
          {
            key: 'Cache-Control',
            value: 'private, no-store, no-cache, must-revalidate, max-age=0',
          },
          {
            key: 'Pragma',
            value: 'no-cache',
          },
          {
            key: 'X-Robots-Tag',
            value: 'noindex, nofollow',
          },
        ],
      },
    ];
  },
  async redirects() {
    return Object.entries(examUpdateRedirects).map(([alias, keep]) => ({
      source: `/exam-updates/${alias}`,
      destination: `/exam-updates/${keep}`,
      permanent: true,
    }));
  },
  async rewrites() {
    const backendUrl =
      process.env.BACKEND_INTERNAL_URL || 'http://127.0.0.1:8081';
    return [
      {
        source: '/api/:path*',
        destination: `${backendUrl}/api/:path*`,
      },
    ];
  },
  // NodeNext imports keep the .js suffix. Webpack must map those specifiers
  // back to the TypeScript sources. https://webpack.js.org/configuration/resolve/#resolveextensionalias
  webpack(config) {
    config.resolve.extensionAlias = {
      ...config.resolve.extensionAlias,
      '.js': ['.js', '.ts', '.tsx'],
    };
    return config;
  },
};

export default nextConfig;
