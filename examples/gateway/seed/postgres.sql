-- Seed for the gateway example and integration tests (docker compose up).
create table sales (
  month date not null,
  region text not null,
  revenue numeric(12, 2) not null,
  orders integer not null
);

insert into sales (month, region, revenue, orders)
select (date '2025-01-01' + (m || ' month')::interval)::date,
       r,
       round((20000 + m * 900 + (case r when 'North' then 8000 when 'South' then 2000 else 0 end) + (m * 37 % 11) * 400)::numeric, 2),
       150 + m * 4 + (case r when 'North' then 30 else 0 end)
  from generate_series(0, 23) as m, unnest(array['North', 'South', 'West']) as r;

-- The gateway connects as a role that can only read.
create role tauler_reader login password 'reader';
grant select on all tables in schema public to tauler_reader;
