-- A reference answer is a shortcut, not a requirement for scoring.
-- The helper checks rows, columns and boxes, then searches for one completion.
create function public.sudoku_find_completion(p_grid text)
returns text language plpgsql immutable strict security invoker set search_path=public as $$
declare
 rows integer[]:=array_fill(0,array[9]); cols integer[]:=array_fill(0,array[9]); boxes integer[]:=array_fill(0,array[9]);
 i integer; r integer; c integer; b integer; v integer; flags integer; mask integer; bits integer; choices integer;
 best integer:=0; best_mask integer:=0; fewest integer:=10; solved text;
begin
 if length(p_grid)<>81 or p_grid !~ '^[0-9]{81}$' then return null; end if;
 for i in 1..81 loop
  v:=substr(p_grid,i,1)::integer;
  if v=0 then continue; end if;
  r:=(i-1)/9+1; c:=(i-1)%9+1; b:=(r-1)/3*3+(c-1)/3+1;
  flags:=1<<(v-1);
  if ((rows[r]|cols[c]|boxes[b])&flags)<>0 then return null; end if;
  rows[r]:=rows[r]|flags; cols[c]:=cols[c]|flags; boxes[b]:=boxes[b]|flags;
 end loop;
 for i in 1..81 loop
  if substr(p_grid,i,1)<>'0' then continue; end if;
  r:=(i-1)/9+1; c:=(i-1)%9+1; b:=(r-1)/3*3+(c-1)/3+1;
  mask:=511 # (rows[r]|cols[c]|boxes[b]); bits:=mask; choices:=0;
  if bits=0 then return null; end if;
  while bits<>0 loop bits:=bits&(bits-1); choices:=choices+1; end loop;
  if choices<fewest then best:=i; best_mask:=mask; fewest:=choices; end if;
 end loop;
 if best=0 then return p_grid; end if;
 for v in 1..9 loop
  if (best_mask & (1<<(v-1)))=0 then continue; end if;
  solved:=public.sudoku_find_completion(overlay(p_grid placing v::text from best for 1));
  if solved is not null then return solved; end if;
 end loop;
 return null;
end $$;

revoke all on function public.sudoku_find_completion(text) from public,anon,authenticated;
grant execute on function public.sudoku_find_completion(text) to service_role;

create or replace function public.sudoku_move(p_player uuid,p_game uuid,p_index integer,p_value integer,p_revision integer,p_hint boolean default false)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare g public.sudoku_games; base integer; old_best integer; complete boolean; i integer; v integer;
 answer text; candidate text:=''; wrong boolean:=false;
begin
 perform 1 from public.sudoku_players where id=p_player for update;
 select * into g from public.sudoku_games where id=p_game and player_id=p_player for update;
 if not found then raise exception 'Nie znaleziono gry'; end if;
 if g.status<>'active' or g.revision<>p_revision then return jsonb_build_object('game',to_jsonb(g),'stale',true,'wrong',false); end if;
 if p_index is null or p_index<0 or p_index>80 or substr(g.puzzle,p_index+1,1)<>'0' then raise exception 'Nieprawidłowe pole'; end if;
 if p_hint then
  for i in 0..80 loop
   candidate:=candidate || case when i=p_index then '0' when substr(g.puzzle,i+1,1)<>'0' then substr(g.puzzle,i+1,1) else coalesce(g.entries->>i,'0') end;
  end loop;
  answer:=public.sudoku_find_completion(candidate);
  if answer is null then raise exception 'Najpierw popraw wpisy, których nie da się uzupełnić do prawidłowej planszy.'; end if;
  v:=substr(answer,p_index+1,1)::integer;
  if coalesce((g.entries->>p_index)::integer,0)=v then raise exception 'Pole jest już poprawne'; end if;
  g.hints:=g.hints+1;
 else
  if p_value is null or p_value<0 or p_value>9 then raise exception 'Nieprawidłowa cyfra'; end if;
  v:=p_value;
  if v=coalesce((g.entries->>p_index)::integer,0) then return jsonb_build_object('game',to_jsonb(g),'wrong',false); end if;
  if v<>0 and v<>substr(g.solution,p_index+1,1)::integer then
   -- Judge the digit against the given clues, not other potentially wrong entries.
   wrong:=public.sudoku_find_completion(overlay(g.puzzle placing v::text from p_index+1 for 1)) is null;
   if wrong then g.errors:=g.errors+1; end if;
  end if;
 end if;
 g.entries:=jsonb_set(g.entries,array[p_index::text],to_jsonb(v)); g.revision:=g.revision+1;
 candidate:='';
 for i in 0..80 loop
  candidate:=candidate || case when substr(g.puzzle,i+1,1)<>'0' then substr(g.puzzle,i+1,1) else coalesce(g.entries->>i,'0') end;
 end loop;
 complete:=false;
 if position('0' in candidate)=0 then complete:=public.sudoku_find_completion(candidate) is not null; end if;
 if complete then
  base:=case g.level when 'easy' then 100 when 'medium' then 200 when 'hard' then 350 else 500 end;
  g.points:=greatest(base/10,base-floor(g.errors*base*0.10+g.hints*base*0.25)::integer);
  select max(points) into old_best from public.sudoku_games where player_id=p_player and level=g.level and status='completed';
  g.status:='completed'; g.completed_at:=now();
 end if;
 update public.sudoku_games set entries=g.entries,errors=g.errors,hints=g.hints,revision=g.revision,points=g.points,status=g.status,completed_at=g.completed_at where id=g.id;
 return jsonb_build_object('game',to_jsonb(g),'wrong',wrong,'newRecord',complete and (old_best is null or g.points>old_best));
end $$;
