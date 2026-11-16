-- Integration check; every fixture is rolled back, including on failure.
begin;
do $$
declare player uuid; other_player uuid; g public.sudoku_games; response jsonb; summary jsonb;
 solution text='534678912672195348198342567859761423426853791713924856961537284287419635345286179';
 puzzle text; current_level text; next_level text; level_index integer; n integer; i integer; rejected boolean;
begin
 insert into public.sudoku_players(nickname,nickname_key,password_hash,salt)
 values('SQL fixture',gen_random_uuid()::text,'test-only','test-only') returning id into player;
 insert into public.sudoku_players(nickname,nickname_key,password_hash,salt)
 values('Other fixture',gen_random_uuid()::text,'test-only','test-only') returning id into other_player;
 for level_index in 1..4 loop
  current_level=(array['easy','medium','hard','expert'])[level_index];
  next_level=(array['easy','medium','hard','expert'])[level_index+1];
  for n in 1..8 loop
   -- Different masks make every fixture unique for this player.
   puzzle=repeat('0',(level_index-1)*8+n)||substr(solution,(level_index-1)*8+n+1);
   select * into g from public.sudoku_start(player,current_level,puzzle,solution,false);
   rejected=false;
   begin perform public.sudoku_move(other_player,g.id,0,5,0,false);exception when raise_exception then rejected=true;end;
   if not rejected then raise exception 'Ownership check failed';end if;
   for i in 0..(level_index-1)*8+n-1 loop
    response=public.sudoku_move(player,g.id,i,substr(solution,i+1,1)::integer,i,false);
   end loop;
   if response->'game'->>'status'<>'completed' then raise exception 'Completion failed';end if;
   if (response->'game'->>'points')::integer<>(array[100,200,350,500])[level_index] then raise exception 'Wrong score';end if;
   if (response->>'newRecord')::boolean<>(n=1) then raise exception 'Record/tie check failed';end if;
   -- Replayed completion cannot award another result.
   perform public.sudoku_move(player,g.id,0,5,0,false);
   summary=public.sudoku_profile(player);
   if (summary->'counts'->>current_level)::integer<>n then raise exception 'Duplicate result';end if;
   if n=7 and next_level is not null then
    rejected=false;
    begin perform public.sudoku_start(player,next_level,puzzle,solution,false);exception when raise_exception then rejected=true;end;
    if not rejected then raise exception 'Level opened after only 7 games';end if;
   end if;
  end loop;
 end loop;
 if (public.sudoku_profile(player)->>'solved')::integer<>32 then raise exception 'Wrong game count';end if;
 if (public.sudoku_profile(player)->>'totalPoints')::integer<>9200 then raise exception 'Wrong total points';end if;
end $$;
rollback;
select 'PASS: 8-game progression on all levels, ownership, record ties, replay protection, totals' as result;
