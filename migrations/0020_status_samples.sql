-- Public status page history (src/lib/status.server.ts). One row per component per 5-minute
-- bucket, keeping the worst result seen in that bucket. Written by /api/alerts/run (every
-- minute or two) and by status page loads; rows older than 8 days are deleted on write.
-- Service health only, no user data.

create table if not exists status_samples (
  bucket timestamptz not null,
  component text not null,
  health text not null,
  ms integer,
  primary key (bucket, component)
);

create index if not exists status_samples_bucket on status_samples (bucket);
