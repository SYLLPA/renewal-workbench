import type { NextConfig } from 'next';
import { PHASE_PRODUCTION_BUILD } from 'next/constants';

export default function config(phase: string): NextConfig {
  // NEXT_PUBLIC_* values are inlined at build time: a production build without the API URL would silently
  // point at localhost. Fail the build instead.
  if (phase === PHASE_PRODUCTION_BUILD && !process.env.NEXT_PUBLIC_API_URL?.trim()) {
    throw new Error('NEXT_PUBLIC_API_URL is required for a production build (the public URL of the API, no trailing slash).');
  }
  return {};
}
