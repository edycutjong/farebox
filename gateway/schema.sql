-- One row per spent ticket. The primary key decides a double spend; no time is kept here.
create table if not exists spent (ticket_hash bytea primary key, epoch int not null);

-- Everything the node can see about a request.
create table if not exists log (
  id bigserial primary key, ref text not null, t_ms bigint not null,
  src_ip text, is_exit boolean, country text, as_number int, ja4 text, headers jsonb, body_bytes int,
  chain int, method text, calls jsonb,
  auth text, api_key text, ticket_epoch int, ticket_serial bytea, ticket_sig bytea,
  status int, upstream_ms int
);
create index if not exists log_serial on log (ticket_serial);
create index if not exists log_time on log (t_ms);

-- One row per book this gateway has tried to issue.
create table if not exists issues (book_id bigint primary key, claimed_ms bigint not null, tx text, bad boolean not null default false);

create table if not exists counters (name text, hour timestamptz, n int not null, primary key (name, hour));
