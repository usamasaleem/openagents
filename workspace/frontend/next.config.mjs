/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // Muzmesh: `muzmesh ship` already ran an incremental typecheck; skip Next's slower full one.
  ...(process.env.MUZMESH_TYPECHECKED === '1' && { typescript: { ignoreBuildErrors: true } }),
  // Muzmesh: pin the project root for deploy builds (a stray lockfile higher up nests the standalone server).
  // No persistent build cache (turbopackFileSystemCacheForBuild): on 2026-12-19 a stale cache shipped CSS
  // without muzmesh/theme, so live lost the brand look. A clean build costs about 13s more.
  ...(process.env.MUZMESH_BUILD_ROOT && { outputFileTracingRoot: process.env.MUZMESH_BUILD_ROOT, turbopack: { root: process.env.MUZMESH_BUILD_ROOT } }),
  ...(process.env.NEXT_DEV_ALLOWED_ORIGIN && {
    allowedDevOrigins: [process.env.NEXT_DEV_ALLOWED_ORIGIN],
  }),
  // The only `next/image` sources are small static logos. Routing them
  // through `/_next/image` adds nothing but a failure point: when the
  // optimiser errors or runs out of quota the sidebar logo breaks and its
  // alt text spills into the brand block. Serve the files as-is.
  images: { unoptimized: true },
  async redirects() {
    return [
      // NOTE: `/` on workspace.openagents.org used to redirect to the marketing
      // site. As of v1.0 `/` is the enforced-login Membership Home (workspace
      // picker), so that redirect is intentionally removed.
      {
        source: '/install.sh',
        destination: 'https://raw.githubusercontent.com/openagents-org/openagents/develop/scripts/install.sh',
        permanent: false,
      },
      {
        source: '/install.ps1',
        destination: 'https://raw.githubusercontent.com/openagents-org/openagents/develop/scripts/install.ps1',
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/wsapi/:path*',
        destination: `${process.env.WORKSPACE_DEV_API_TARGET || 'https://workspace-endpoint.openagents.org'}/:path*`,
      },
    ];
  },
};

export default nextConfig;
