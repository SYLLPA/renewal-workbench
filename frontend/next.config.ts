import type { NextConfig } from 'next';

// Static export: `next build` writes plain files to frontend/out, which the API server serves.
const nextConfig: NextConfig = {
  output: 'export',
  images: { unoptimized: true },
};
export default nextConfig;
