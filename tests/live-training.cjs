// Opt-in integration check against the deployed API. Uses one disposable account.
// Run: node tests/live-training.cjs. Remove only its QA-sudoku-* account afterwards.
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const fs=require('node:fs');
const {countSolutions}=require('../app.js');
const endpoint='https://tuxtnlqtakhtvdesbmow.supabase.co/functions/v1/sudoku-training';
(async()=>{
 let token='';const nickname='QA-sudoku-'+Date.now().toString(36),password=crypto.randomBytes(20).toString('hex');
 fs.writeFileSync('/tmp/sudoku-qa-nickname',nickname);
 async function call(action,data={},expected=200,session=token){const r=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',...(session?{'x-sudoku-session':session}:{})},body:JSON.stringify({action,...data})});const body=await r.json();assert.equal(r.status,expected,JSON.stringify(body));return body;}
 await call('me',{},401);
 const account=await call('register',{nickname,password,acceptPublicNickname:true});token=account.token;
 assert.deepEqual(account.profile.unlocked,['easy']);
 await call('login',{nickname,password:'invalid-password'},401);
 await call('start',{level:'medium'},403);
 const result=await call('start',{level:'easy'});let game=result.game;
 assert.equal(game.solution,undefined);const solution=countSolutions(game.puzzle).solution;
 const index=game.puzzle.indexOf(0),wrong=solution[index]%9+1;
 const move={gameId:game.id,index,value:wrong,revision:game.revision};
 game=(await call('move',move)).game;assert.equal(game.errors,1);
 const retried=await call('move',move);assert.equal(retried.game.errors,1);assert.equal(retried.stale,true);
 game=(await call('hint',{gameId:game.id,index,revision:game.revision})).game;assert.equal(game.hints,1);
 await call('move',{gameId:game.id,index:game.puzzle.findIndex(Boolean),value:0,revision:game.revision},400);
 for(let i=0;i<81;i++)if(!game.puzzle[i]&&game.entries[i]!==solution[i])game=(await call('move',{gameId:game.id,index:i,value:solution[i],revision:game.revision})).game;
 assert.equal(game.status,'completed');assert.equal(game.points,65);
 let me=await call('me');assert.equal(me.profile.totalPoints,65);assert.equal(me.profile.counts.easy,1);
 await call('move',{gameId:game.id,index,value:solution[index],revision:game.revision});
 assert.equal((await call('me')).profile.totalPoints,65);
 const board=(await call('ranking')).ranking.find(p=>p.nickname===nickname);assert.equal(board.points,65);
 await call('logout');await call('me',{},401);
 token=(await call('login',{nickname,password})).token;
 assert.equal((await call('me')).profile.totalPoints,65);await call('logout');
 console.log('PASS: registration, login, progression lock, moves, penalties, retries, completion, ranking, logout and restored results');
})().catch(error=>{console.error(error);process.exitCode=1;});
