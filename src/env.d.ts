/// <reference path="../.astro/types.d.ts" />
/// <reference types="astro/client" />

interface ImportMetaEnv {
  readonly RESEND_API_KEY: string;
  readonly RESEND_FROM_EMAIL?: string;
  readonly RESEND_INSECURE_TLS?: string;
   readonly SSO_BASE_URL: string;
  readonly SSO_APPLICATION: string;
  readonly SSO_JWT_ISSUER: string;
  readonly SSO_CLIENT_ID: string;
  readonly SSO_CLIENT_SECRET: string;
  readonly SSO_TIMEOUT_MS: string;
  readonly SESSION_SECRET: string;
  readonly SESSION_COOKIE_NAME: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare namespace App {
  interface Locals {
    user: import('./auth/domain/entities/User').User | null;
  }
}
