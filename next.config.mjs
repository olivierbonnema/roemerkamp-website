// The files of the pdf library that have to travel with every function that
// reads documents (lib/pdf-tekst.ts).
const PDF_BESTANDEN = [
  './node_modules/pdf-parse/dist/pdf-parse/cjs/**',
  './node_modules/pdf-parse/dist/worker/cjs/**',
]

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
    '/api/admin/extract-termsheet': PDF_BESTANDEN,
    '/api/admin/trigger-analysis': PDF_BESTANDEN,
  },
}

export default nextConfig
