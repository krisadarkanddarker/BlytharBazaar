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
}

module.exports = nextConfig
