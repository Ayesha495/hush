-- Real Instagram DMs. The access token lives in ig_links, which only the server (service role) can read.
alter table owners add column ig_username text;
alter table threads add column ig_sender text;
create unique index threads_ig_sender on threads (owner_id, ig_sender) where ig_sender is not null;
alter table messages add column ig_mid text;
create unique index messages_ig_mid on messages (ig_mid) where ig_mid is not null; -- Meta retries webhooks

create table ig_links (
  owner_id uuid primary key references owners on delete cascade,
  ig_user_id text not null unique,
  token text not null,
  expires_at timestamptz not null,
  updated_at timestamptz not null default now()
);
alter table ig_links enable row level security; -- no policies: apps can never read it
revoke all on ig_links from anon, authenticated;
grant select, insert, update, delete on ig_links to service_role;
