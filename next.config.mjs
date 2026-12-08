/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    formats: ['image/avif', 'image/webp'],
  },
  // Reading the text of a pdf on the server (lib/pdf-tekst.ts). The library
  // asks to be left out of the bundle on Vercel, together with the drawing
  // library it loads; its own files then have to travel with the functions
  // that read documents.
  serverExternalPackages: ['pdf-parse', '@napi-rs/canvas'],
  outputFileTracingIncludes: {
    '/api/admin/extract-termsheet': [
      './node_modules/pdf-parse/dist/pdf-parse/cjs/**',
      './node_modules/pdf-parse/dist/worker/cjs/**',
    ],
  },
}

export default nextConfig
