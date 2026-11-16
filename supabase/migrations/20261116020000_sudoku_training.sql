-- Sudoku data is isolated from the other applications in this project.
-- Only the authenticated Edge Function service can access these tables/RPCs.
create table public.sudoku_players (
 id uuid primary key default gen_random_uuid(),
 nickname text not null check (char_length(nickname) between 2 and 24),
 nickname_key text unique not null,
 password_hash text not null,
 salt text not null,
 created_at timestamptz not null default now()
);
create table public.sudoku_sessions (
 token_hash text primary key,
 player_id uuid not null references public.sudoku_players(id) on delete cascade,
 expires_at timestamptz not null
);
create index sudoku_sessions_player on public.sudoku_sessions(player_id);
create table public.sudoku_games (
 id uuid primary key default gen_random_uuid(),
 player_id uuid not null references public.sudoku_players(id) on delete cascade,
 level text not null check (level in ('easy','medium','hard','expert')),
 puzzle text not null check (puzzle ~ '^[0-9]{81}$'),
 solution text not null check (solution ~ '^[1-9]{81}$'),
 entries jsonb not null default ('[' || repeat('0,',80) || '0]')::jsonb,
 errors integer not null default 0,
 hints integer not null default 0,
 points integer,
 status text not null default 'active' check(status in ('active','completed','abandoned')),
 revision integer not null default 0,
 started_at timestamptz not null default now(),
 completed_at timestamptz,
 unique(player_id,puzzle)
);
create index sudoku_games_history on public.sudoku_games(player_id,completed_at desc);
create unique index sudoku_one_active on public.sudoku_games(player_id) where status='active';
create table public.sudoku_rate_limits (
 key text primary key, window_start timestamptz not null default now(), attempts integer not null default 1
);
alter table public.sudoku_players enable row level security;
alter table public.sudoku_sessions enable row level security;
alter table public.sudoku_games enable row level security;
alter table public.sudoku_rate_limits enable row level security;
revoke all on public.sudoku_players,public.sudoku_sessions,public.sudoku_games,public.sudoku_rate_limits from public,anon,authenticated;
grant all on public.sudoku_players,public.sudoku_sessions,public.sudoku_games,public.sudoku_rate_limits to service_role;

create function public.sudoku_rate(p_key text,p_limit integer,p_seconds integer)
returns boolean language plpgsql security invoker set search_path=public as $$
declare n integer;
begin
 insert into public.sudoku_rate_limits(key) values(p_key)
 on conflict(key) do update set
 attempts=case when sudoku_rate_limits.window_start < now()-make_interval(secs=>p_seconds) then 1 else sudoku_rate_limits.attempts+1 end,
 window_start=case when sudoku_rate_limits.window_start < now()-make_interval(secs=>p_seconds) then now() else sudoku_rate_limits.window_start end
 returning attempts into n;
 return n<=p_limit;
end $$;

create function public.sudoku_start(p_player uuid,p_level text,p_puzzle text,p_solution text,p_replace boolean default false)
returns public.sudoku_games language plpgsql security invoker set search_path=public as $$
declare g public.sudoku_games; required_level text; completed integer;
begin
 perform 1 from public.sudoku_players where id=p_player for update;
 if not found then raise exception 'Brak gracza'; end if;
 if p_level not in ('easy','medium','hard','expert') then raise exception 'Nieprawidłowy poziom'; end if;
 required_level=case p_level when 'medium' then 'easy' when 'hard' then 'medium' when 'expert' then 'hard' else null end;
 if required_level is not null then
  select count(*) into completed from public.sudoku_games where player_id=p_player and level=required_level and status='completed';
  if completed<8 then raise exception 'Rozwiąż 8 sudoku na poprzednim poziomie'; end if;
 end if;
 select * into g from public.sudoku_games where player_id=p_player and status='active';
 if found and not p_replace then return g; end if;
 if p_replace then update public.sudoku_games set status='abandoned' where player_id=p_player and status='active'; end if;
 insert into public.sudoku_games(player_id,level,puzzle,solution) values(p_player,p_level,p_puzzle,p_solution) returning * into g;
 return g;
end $$;

-- Row locking + revision make retries and simultaneous devices safe. Points are
-- computed here, never accepted from the browser; completed rows are immutable.
create function public.sudoku_move(p_player uuid,p_game uuid,p_index integer,p_value integer,p_revision integer,p_hint boolean default false)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare g public.sudoku_games; base integer; old_best integer; complete boolean; i integer; v integer;
begin
 perform 1 from public.sudoku_players where id=p_player for update;
 select * into g from public.sudoku_games where id=p_game and player_id=p_player for update;
 if not found then raise exception 'Nie znaleziono gry'; end if;
 if g.status<>'active' or g.revision<>p_revision then return jsonb_build_object('game',to_jsonb(g),'stale',true); end if;
 if p_index is null or p_index<0 or p_index>80 or substr(g.puzzle,p_index+1,1)<>'0' then raise exception 'Nieprawidłowe pole'; end if;
 if p_hint then
  if coalesce((g.entries->>p_index)::integer,0)=substr(g.solution,p_index+1,1)::integer then raise exception 'Pole jest już poprawne'; end if;
  v=substr(g.solution,p_index+1,1)::integer;g.hints=g.hints+1;
 else
  if p_value is null or p_value<0 or p_value>9 then raise exception 'Nieprawidłowa cyfra'; end if;
  v=p_value;
  if v=coalesce((g.entries->>p_index)::integer,0) then return jsonb_build_object('game',to_jsonb(g)); end if;
  if v<>0 and v<>substr(g.solution,p_index+1,1)::integer then g.errors=g.errors+1; end if;
 end if;
 g.entries=jsonb_set(g.entries,array[p_index::text],to_jsonb(v)); g.revision=g.revision+1;
 complete=true;
 for i in 0..80 loop
  if substr(g.puzzle,i+1,1)='0' and coalesce((g.entries->>i)::integer,0)<>substr(g.solution,i+1,1)::integer then complete=false;exit;end if;
 end loop;
 if complete then
  base=case g.level when 'easy' then 100 when 'medium' then 200 when 'hard' then 350 else 500 end;
  g.points=greatest(base/10,base-floor(g.errors*base*0.10+g.hints*base*0.25)::integer);
  select max(points) into old_best from public.sudoku_games where player_id=p_player and level=g.level and status='completed';
  g.status='completed';g.completed_at=now();
 end if;
 update public.sudoku_games set entries=g.entries,errors=g.errors,hints=g.hints,revision=g.revision,points=g.points,status=g.status,completed_at=g.completed_at where id=g.id;
 return jsonb_build_object('game',to_jsonb(g),'newRecord',complete and (old_best is null or g.points>old_best));
end $$;

create function public.sudoku_leaderboard(p_level text default null,p_week boolean default false)
returns table(nickname text,points bigint,solved bigint,best integer) language sql stable security invoker set search_path=public as $$
 select p.nickname,sum(g.points)::bigint,count(*)::bigint,max(g.points)
 from public.sudoku_games g join public.sudoku_players p on p.id=g.player_id
 where g.status='completed' and (p_level is null or g.level=p_level)
 and (not p_week or g.completed_at>=date_trunc('week',now() at time zone 'Europe/Warsaw') at time zone 'Europe/Warsaw')
 group by p.id,p.nickname order by sum(g.points) desc,count(*) desc,p.nickname asc limit 50;
$$;
revoke all on function public.sudoku_rate(text,integer,integer),public.sudoku_start(uuid,text,text,text,boolean),public.sudoku_move(uuid,uuid,integer,integer,integer,boolean),public.sudoku_leaderboard(text,boolean) from public,anon,authenticated;
grant execute on function public.sudoku_rate(text,integer,integer),public.sudoku_start(uuid,text,text,text,boolean),public.sudoku_move(uuid,uuid,integer,integer,integer,boolean),public.sudoku_leaderboard(text,boolean) to service_role;
