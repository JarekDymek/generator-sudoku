import {generateFour} from './core.mjs';

const enc=new TextEncoder();
const url=Deno.env.get('SUPABASE_URL')!;
const secret=JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default||Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const levels=['easy','medium','hard','expert'];
class HttpError extends Error { constructor(message:string,public status=400){super(message);} }
const hex=(bytes:ArrayBuffer|Uint8Array)=>Array.from(new Uint8Array(bytes)).map(b=>b.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const digest=async(s:string)=>hex(await crypto.subtle.digest('SHA-256',enc.encode(s)));
async function hashPassword(password:string,salt:string){
 const key=await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:210000,hash:'SHA-256'},key,256));
}
function equal(a:string,b:string){let difference=a.length^b.length;for(let i=0;i<a.length;i++)difference|=a.charCodeAt(i)^(b.charCodeAt(i)||0);return difference===0;}
async function db(path:string,body?:unknown,method='POST'){
 const response=await fetch(`${url}/rest/v1/${path}`,{method,headers:{apikey:secret,Authorization:`Bearer ${secret}`,'Content-Type':'application/json',Prefer:'return=representation'},body:body===undefined?undefined:JSON.stringify(body)});
 const data=await response.json();
 if(!response.ok){
  if(data.code==='23505')throw new HttpError('Ten nick jest już zajęty. Wybierz inny lub zaloguj się.',409);
  if(data.code==='P0001')throw new HttpError(data.message);
  console.error('Sudoku database error',data.code);throw new HttpError('Nie udało się zapisać danych. Spróbuj ponownie.',503);
 }
 return data;
}
const rpc=(name:string,body:unknown)=>db(`rpc/${name}`,body);
function publicGame(g:any){
 if(!g)return null;
 return {id:g.id,level:g.level,puzzle:g.puzzle.split('').map(Number),entries:g.entries,errors:g.errors,hints:g.hints,points:g.points,status:g.status,revision:g.revision,startedAt:g.started_at,completedAt:g.completed_at};
}
async function profile(player:any){
 const summary=await rpc('sudoku_profile',{p_player:player.id});
 const unlocked=levels.filter((_,i)=>!i||summary.counts[levels[i-1]]>=8);
 return {nickname:player.nickname,...summary,unlocked};
}
async function session(req:Request){
 const token=req.headers.get('x-sudoku-session')||'';
 if(!/^[a-f0-9]{64}$/.test(token))throw new HttpError('Zaloguj się, aby zapisać wynik.',401);
 const rows=await db(`sudoku_sessions?token_hash=eq.${await digest(token)}&expires_at=gt.${encodeURIComponent(new Date().toISOString())}&select=player_id`,undefined,'GET');
 if(!rows.length)throw new HttpError('Sesja wygasła. Zaloguj się ponownie.',401);
 const players=await db(`sudoku_players?id=eq.${rows[0].player_id}&select=id,nickname`,undefined,'GET');
 if(!players.length)throw new HttpError('Zaloguj się ponownie.',401);
 return players[0];
}

Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin')||'';
 const allowed=origin==='https://jarekdymek.github.io'||/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':allowed?origin:'https://jarekdymek.github.io','Access-Control-Allow-Headers':'content-type,x-sudoku-session,apikey','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'};
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers});
 if(origin&&!allowed)return reply({error:'Niedozwolone źródło.'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'Wymagane żądanie POST.'},405);
 try{
  const raw=await req.text();if(raw.length>4096)throw new HttpError('Zbyt duże żądanie.',413);
  let input:any;try{input=JSON.parse(raw);}catch{throw new HttpError('Nieprawidłowe dane.');}
  const action=input.action;
  if(action==='ranking'){
   if(input.level&&!levels.includes(input.level))throw new HttpError('Nieprawidłowy poziom.');
   return reply({ranking:await rpc('sudoku_leaderboard',{p_level:input.level||null,p_week:input.week===true})});
  }
  if(action==='register'||action==='login'){
   const nickname=String(input.nickname||'').normalize('NFKC').trim();
   if(!/^[\p{L}\p{N} _-]{2,24}$/u.test(nickname))throw new HttpError('Nick: 2–24 znaki, litery, cyfry, spacje, _ lub -.');
   const password=input.password;
   if(typeof password!=='string'||password.length<8||password.length>128)throw new HttpError('Hasło musi mieć od 8 do 128 znaków.');
   const ip=req.headers.get('x-forwarded-for')?.split(',')[0].trim()||'unknown';
   const ipKey=await digest(`${secret}:sudoku:${action}:${ip}`);
   if(!await rpc('sudoku_rate',{p_key:ipKey,p_limit:action==='register'?10:40,p_seconds:action==='register'?3600:900}))throw new HttpError('Za dużo prób. Spróbuj później.',429);
   const nicknameKey=nickname.toLocaleLowerCase('pl');
   if(action==='login'&&!await rpc('sudoku_rate',{p_key:await digest(`nickname:${nicknameKey}`),p_limit:15,p_seconds:900}))throw new HttpError('Za dużo prób logowania. Spróbuj za 15 minut.',429);
   let player:any;
   if(action==='register'){
    if(input.acceptPublicNickname!==true)throw new HttpError('Potwierdź widoczność nicku w rankingu.');
    const salt=random(),passwordHash=await hashPassword(password,salt);
    [player]=await db('sudoku_players',{nickname,nickname_key:nicknameKey,password_hash:passwordHash,salt});
   }else{
    const rows=await db(`sudoku_players?nickname_key=eq.${encodeURIComponent(nicknameKey)}&select=id,nickname,password_hash,salt`,undefined,'GET');
    player=rows[0];const candidate=await hashPassword(password,player?.salt||'invalid-account-salt');
    if(!player||!equal(candidate,player.password_hash))throw new HttpError('Nieprawidłowy nick lub hasło.',401);
   }
   const token=random();
   await db('sudoku_sessions',{token_hash:await digest(token),player_id:player.id,expires_at:new Date(Date.now()+30*86400000).toISOString()});
   return reply({token,profile:await profile(player)});
  }
  const player=await session(req);
  if(action==='logout'){
   await db(`sudoku_sessions?token_hash=eq.${await digest(req.headers.get('x-sudoku-session')!)}`,undefined,'DELETE');return reply({ok:true});
  }
  if(action==='me'){
   const games=await db(`sudoku_games?player_id=eq.${player.id}&status=eq.active&select=*&limit=1`,undefined,'GET');
   return reply({profile:await profile(player),game:publicGame(games[0])});
  }
  if(action==='start'){
   const level=input.level;
   if(!levels.includes(level))throw new HttpError('Nieprawidłowy poziom.');
   const current=await profile(player);
   if(!current.unlocked.includes(level))throw new HttpError('Rozwiąż 8 sudoku na poprzednim poziomie.',403);
   if(!await rpc('sudoku_rate',{p_key:`start:${player.id}`,p_limit:120,p_seconds:3600}))throw new HttpError('Limit nowych plansz. Spróbuj później.',429);
   const board=generateFour(level)[0];
   const game=await rpc('sudoku_start',{p_player:player.id,p_level:level,p_puzzle:board.puzzle.join(''),p_solution:board.solution.join(''),p_replace:input.replace===true});
   return reply({game:publicGame(game),profile:current});
  }
  if(action==='move'||action==='hint'){
   if(!/^[a-f0-9-]{36}$/.test(input.gameId)||!Number.isInteger(input.index)||input.index<0||input.index>80||!Number.isInteger(input.revision))throw new HttpError('Nieprawidłowy ruch.');
   if(action==='move'&&(!Number.isInteger(input.value)||input.value<0||input.value>9))throw new HttpError('Nieprawidłowa cyfra.');
   const result=await rpc('sudoku_move',{p_player:player.id,p_game:input.gameId,p_index:input.index,p_value:action==='hint'?0:input.value,p_revision:input.revision,p_hint:action==='hint'});
   const wrong=result.game.puzzle[input.index]==='0'&&result.game.entries[input.index]!==0&&result.game.entries[input.index]!==Number(result.game.solution[input.index]);
   return reply({game:publicGame(result.game),wrong,stale:result.stale===true,newRecord:result.newRecord===true,profile:result.game.status==='completed'?await profile(player):undefined});
  }
  throw new HttpError('Nieznana operacja.');
 }catch(error){
  if(error instanceof HttpError)return reply({error:error.message},error.status);
  console.error('Sudoku request failed',error instanceof Error?error.name:'unknown');
  return reply({error:'Nie udało się połączyć z bazą wyników. Spróbuj ponownie.'},503);
 }
});
