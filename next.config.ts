import type { NextConfig } from 'next';

// Development only: allow extra dev origins (for example the Cloud preview host)
// without hard-coding a hostname in this file. Comma-separated env value.
const allowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  allowedDevOrigins,
  // Keep the dev overlay out of the way during demos and screenshots.
  devIndicators: false,
  // Do not generate an AGENTS.md rules file on `next dev`. (Next may still
  // write upgrade reminders there; AGENTS.md is in .gitignore.)
  agentRules: false,
  // Keep the Postgres drivers as normal server packages so the WASM files
  // used by the local PGlite fallback are not bundled by the compiler.
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
};

export default nextConfig;
