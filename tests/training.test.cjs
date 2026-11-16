const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {trainingPoints}=require('../training.js');
test('punktacja uwzględnia poziom, błędy, podpowiedzi i dolny limit',()=>{
 for(const [level,base] of Object.entries({easy:100,medium:200,hard:350,expert:500})){
  assert.equal(trainingPoints(level,0,0),base);
  assert.equal(trainingPoints(level,1,0),base-Math.floor(base*.1));
  assert.equal(trainingPoints(level,1,1),base-Math.floor(base*.35));
  assert.equal(trainingPoints(level,1000,1000),base/10);
 }
 assert.equal(trainingPoints('hard',0,1),263);
});
test('serwer i generator korzystają z identycznego zestawu plansz i walidacji',()=>{
 const browser=fs.readFileSync(require.resolve('../app.js'),'utf8');
 const server=fs.readFileSync(require.resolve('../supabase/functions/sudoku-training/core.mjs'),'utf8');
 assert.equal(server.split('\nexport {generateFour};')[0],browser.slice(0,browser.indexOf('const GAME_STORAGE_KEY=')));
});
test('każdy poziom tworzy jednoznaczne sudoku w swoim zakresie',()=>{
 const {generateFour,countSolutions,CLUE_RANGES}=require('../app.js');
 for(const level of ['easy','medium','hard','expert'])for(const board of generateFour(level)){
  assert.equal(countSolutions(board.puzzle).count,1);
  assert.ok(board.clues>=CLUE_RANGES[level][0]&&board.clues<=CLUE_RANGES[level][1]);
 }
});
