import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        // Videos de fondo de los eventos (pesan varios MB): el navegador los conserva un día y revalida en segundo plano
        source: '/events/:path*.(mp4|webm)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }],
      },
    ]
  },
};

export default nextConfig;
