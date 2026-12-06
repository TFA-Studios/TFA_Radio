/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  // pdfkit (used by lib/briefPdf.js and lib/proofPdf.js for every PDF in the
  // app) loads its built-in Helvetica/Courier font data from disk at runtime,
  // with a dynamic require that Vercel's file tracing cannot see. Since
  // pdfkit 0.20 that data lives in js/standard-fonts/*.cjs (older versions used
  // data/*.afm). When those files are missing from the deployed function the
  // PDF routes answer 500 ("Cannot find module .../standard-fonts/Helvetica.cjs"),
  // which works fine locally and in `next dev`. So both PDF routes explicitly
  // ship the whole pdfkit js folder (fonts + the sRGB profile) next to them.
  // Test it with `output: 'standalone'`: run .next/standalone/server.js and
  // fetch a PDF; that only has the traced files, like Vercel.
  experimental: {
    serverComponentsExternalPackages: ['pdfkit'],
    outputFileTracingIncludes: {
      '/api/dashboard/briefs/[id]/pdf': ['./node_modules/pdfkit/js/**/*', './public/agency-logos/**'],
      '/api/dashboard/briefs/[id]/snapshots/[snapId]/pdf': ['./node_modules/pdfkit/js/**/*'],
    },
  },
};

// Conservative security headers for every response. Deliberately no
// Content-Security-Policy: Clerk, Google Fonts and Vercel Blob load from several
// origins, and a wrong CSP breaks sign-in; add one only with a staging test.
nextConfig.headers = async () => [
  {
    source: '/:path*',
    headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ],
  },
];

module.exports = nextConfig;
