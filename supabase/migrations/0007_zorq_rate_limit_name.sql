-- Product renamed to Zorq: same shared rate limiter as 0006, under the new name.

create or replace function zorq_rate_limit_hit(p_key text, p_window_seconds integer, p_limit integer)
returns boolean
language plpgsql
set search_path = public
as $$
declare
  v_count integer;
begin
  insert into rate_limit_counters as c (key, window_start, count)
  values (p_key, now(), 1)
  on conflict (key) do update set
    count = case
      when c.window_start < now() - make_interval(secs => p_window_seconds) then 1
      else c.count + 1
    end,
    window_start = case
      when c.window_start < now() - make_interval(secs => p_window_seconds) then now()
      else c.window_start
    end
  returning count into v_count;

  if random() < 0.01 then
    delete from rate_limit_counters where window_start < now() - interval '1 day';
  end if;

  return v_count <= p_limit;
end;
$$;

revoke all on function zorq_rate_limit_hit(text, integer, integer) from public, anon, authenticated;
grant execute on function zorq_rate_limit_hit(text, integer, integer) to service_role;

drop function if exists klyro_rate_limit_hit(text, integer, integer);
