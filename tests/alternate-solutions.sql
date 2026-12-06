-- Run inside a rolled-back transaction. Fixture exercises the real DB scoring.
do $$
declare
 player uuid; active_id uuid; result jsonb; rev integer:=0; i integer;
 a text:='534678912672195348198342567859761423426853791713924856961537284287419635345286179';
 puzzle text; b text; g public.sudoku_games;
begin
 puzzle:=translate(a,'12','00'); b:=translate(a,'12','21');
 if public.sudoku_find_completion(a) is distinct from a or public.sudoku_find_completion(b) is distinct from b then raise exception 'Both complete grids must pass';end if;
 if public.sudoku_find_completion(overlay(b placing '5' from 8 for 1)) is not null then raise exception 'Repeated digit was accepted';end if;
 insert into public.sudoku_players(nickname,nickname_key,password_hash,salt)
 values('Test Sudoku',gen_random_uuid()::text,'test','test') returning id into player;
 g:=public.sudoku_start(player,'easy',a,a,false); active_id:=g.id;
 g:=public.sudoku_start(player,'easy',puzzle,a,false);
 if g.id<>active_id then raise exception 'Explicit resume did not keep the old game';end if;
 g:=public.sudoku_start(player,'easy',puzzle,a,true);
 if g.id=active_id or exists(select from public.sudoku_games where id=active_id and status<>'abandoned') then raise exception 'New game did not replace the old game';end if;
 for i in 0..80 loop
  if substr(puzzle,i+1,1)<>'0' then continue; end if;
  result:=public.sudoku_move(player,g.id,i,substr(b,i+1,1)::integer,rev,false);
  if (result->>'wrong')::boolean is distinct from false then raise exception 'Valid alternative digit marked wrong: %',i;end if;
  rev:=rev+1;
 end loop;
 if result->'game'->>'status' is distinct from 'completed' or (result->'game'->>'points')::integer is distinct from 100 then raise exception 'Alternate solution did not earn full points';end if;
end $$;
