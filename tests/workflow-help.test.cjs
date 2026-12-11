'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {trainingWorkflowHint}=require('../training.js');

test('offline always suggests generator instead of starting training',()=>{
 for(const signedIn of [false,true]) for(const active of [false,true])
  assert.match(trainingWorkflowHint(false,signedIn,active),/Brak internetu.*Generator/);
});
test('online guidance distinguishes account, a saved game, and a fresh start',()=>{
 assert.match(trainingWorkflowHint(true,false,false),/utwórz konto/);
 assert.match(trainingWorkflowHint(true,true,true),/Kontynuuj planszę.*potwierdzeniu/);
 assert.match(trainingWorkflowHint(true,true,false),/odblokowany poziom.*Nowa plansza/);
});
test('the help entries are native, independent of printing, and have a live next step',()=>{
 const html=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.equal((html.match(/<details class="workflow-help"/g)||[]).length,3);
 assert.match(html,/<p id="training-workflow-next" role="status">/);
 assert.match(html,/<summary>Pomoc krok po kroku · wydruk i gra offline<\/summary>/);
 const style=fs.readFileSync(path.join(__dirname,'..','training.css'),'utf8');
 assert.match(style,/@media print\{\.workflow-help\{display:none!important\}\}/);
});
