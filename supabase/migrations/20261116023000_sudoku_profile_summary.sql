create function public.sudoku_profile(p_player uuid)
returns jsonb language sql stable security invoker set search_path=public as $$
 with completed as (select * from public.sudoku_games where player_id=p_player and status='completed'),
 levels as (select unnest(array['easy','medium','hard','expert']) as level),
 totals as (select l.level,count(c.id) as solved,coalesce(max(c.points),0) as best from levels l left join completed c on c.level=l.level group by l.level)
 select jsonb_build_object(
 'counts',(select jsonb_object_agg(level,solved) from totals),
 'best',(select jsonb_object_agg(level,best) from totals),
 'totalPoints',(select coalesce(sum(points),0) from completed),
 'solved',(select count(*) from completed),
 'history',(select coalesce(jsonb_agg(to_jsonb(h)),'[]'::jsonb) from (select id,level,points,errors,hints,started_at,completed_at from completed order by completed_at desc limit 20) h)
 );
$$;
revoke all on function public.sudoku_profile(uuid) from public,anon,authenticated;
grant execute on function public.sudoku_profile(uuid) to service_role;
