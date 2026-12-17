/** @type {import('next').NextConfig} */
const nextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'api.darkerdb.com',
      },
      {
        protocol: 'https',
        hostname: 'cdn.darkerdb.com',
      },
    ],
  },
  async headers() {
    return [
      {
        // Font files are also loaded cross-origin by the Rooms worker pages.
        source: '/fonts/:path*',
        headers: [{ key: 'Access-Control-Allow-Origin', value: '*' }],
      },
    ]
  },
}

module.exports = nextConfig
