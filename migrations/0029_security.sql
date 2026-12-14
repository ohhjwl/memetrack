-- Security hardening (2026-12-07).
--
-- 1. Better Auth rate limits in the database, so sign-in / sign-up / 2FA limits hold across
--    serverless instances (rateLimit.storage = "database" in src/lib/auth/server.ts).
-- 2. Optional two-factor sign-in (Better Auth twoFactor plugin): "user"."twoFactorEnabled" and
--    the "twoFactor" table (TOTP secret, encrypted with BETTER_AUTH_SECRET; hashed backup codes;
--    failed-attempt lockout). Columns are camelCase and double-quoted like 0001_auth.sql.
-- 3. auth_attempts: sign-in attempts per email address from any IP (credential stuffing).

create table if not exists "rateLimit" (
  "id" text not null primary key,
  "key" text not null unique,
  "count" integer not null,
  "lastRequest" bigint not null
);
create index if not exists "rateLimit_lastRequest_idx" on "rateLimit" ("lastRequest");

alter table "user" add column if not exists "twoFactorEnabled" boolean default false;

create table if not exists "twoFactor" (
  "id" text not null primary key,
  "secret" text not null,
  "backupCodes" text not null,
  "userId" text not null references "user" ("id") on delete cascade,
  "verified" boolean default true,
  "failedVerificationCount" integer default 0,
  "lockedUntil" timestamptz
);
create index if not exists "twoFactor_userId_idx" on "twoFactor" ("userId");
create index if not exists "twoFactor_secret_idx" on "twoFactor" ("secret");

create table if not exists auth_attempts (
  key text primary key,
  count integer not null default 0,
  window_start timestamptz not null default now()
);
create index if not exists auth_attempts_window_idx on auth_attempts (window_start);
