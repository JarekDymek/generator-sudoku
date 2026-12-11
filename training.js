'use strict';
const TRAINING_API='https://tuxtnlqtakhtvdesbmow.supabase.co/functions/v1/sudoku-training';
const TRAINING_LEVELS=['easy','medium','hard','expert'];
const TRAINING_NAMES={easy:'Łatwy',medium:'Średni',hard:'Wysoki',expert:'PRO'};
const TRAINING_BASE={easy:100,medium:200,hard:350,expert:500};
function trainingPoints(level,errors=0,hints=0){const b=TRAINING_BASE[level];return Math.max(b/10,b-Math.floor((errors*10+hints*25)*b/100));}

function trainingWorkflowHint(online,signedIn,activeGame){
 if(!online)return 'Brak internetu. Wybierz „Generator”, aby grać na tym urządzeniu, albo połącz się, by wrócić do treningu.';
 if(!signedIn)return 'Teraz: utwórz konto albo wybierz „Mam konto — zaloguj”.';
 if(activeGame)return 'Teraz: wybierz „Kontynuuj planszę” lub rozpocznij nową po potwierdzeniu zastąpienia poprzedniej.';
 return 'Teraz: wybierz odblokowany poziom i kliknij „Nowa plansza”.';
}

function initTraining(){
 const $=id=>document.getElementById(id),dialog=$('training-player');
 const store={get(key){try{return localStorage.getItem(key);}catch{return null;}},set(key,value){try{localStorage.setItem(key,value);return true;}catch{return false;}},remove(key){try{localStorage.removeItem(key);}catch{}}};
 let token=store.get('sudoku-training-session')||'',profile=null,game=null,selected=-1,level='easy',busy=false,authBusy=false,audio=null,rankRequest=0,lastWrong=-1;
 $('training-sound').checked=store.get('sudoku-training-sound')!=='off';
 $('training-sound').addEventListener('change',()=>store.set('sudoku-training-sound',$('training-sound').checked?'on':'off'));
 function status(message,error=false){$('training-status').textContent=message;$('training-status').classList.toggle('error',error);}
 function gameStatus(message){$('training-game-status').textContent=message;}
 async function api(action,data={}){
  let response;
  try{response=await fetch(TRAINING_API,{method:'POST',headers:{'Content-Type':'application/json',...(token?{'x-sudoku-session':token}:{})},body:JSON.stringify({action,...data}),signal:AbortSignal.timeout(25000)});}catch{throw new Error('Brak połączenia. Ostatni potwierdzony stan jest zapisany. Spróbuj ponownie po połączeniu z internetem.');}
  let result;try{result=await response.json();}catch{throw new Error('Serwer chwilowo nie odpowiada. Spróbuj ponownie.');}
  if(!response.ok){if(response.status===401&&action!=='login'){token='';store.remove('sudoku-training-session');profile=null;renderProfile();}throw new Error(result.error||'Nie udało się wykonać operacji.');}
  return result;
 }
 function setMode(training){
  $('training-section').hidden=!training;
  $('offline-tag').textContent=training?'Training online':'Generator offline';
  document.querySelectorAll('.config,.preview-section,.howto').forEach(el=>el.hidden=training);
  for(const [id,active] of [['training-tab',training],['print-tab',!training]]){$(id).classList.toggle('active',active);$(id).setAttribute('aria-pressed',String(active));}
 }
 $('training-tab').addEventListener('click',()=>setMode(true));$('print-tab').addEventListener('click',()=>setMode(false));setMode(true);
 function textElement(tag,text,className){const el=document.createElement(tag);el.textContent=text;if(className)el.className=className;return el;}
 function updateWorkflow(){
  $('training-workflow-next').textContent=trainingWorkflowHint(navigator.onLine,!!profile,game?.status==='active');
 }
 function renderProfile(){
  updateWorkflow();
  $('auth-panel').hidden=!!profile;$('member-panel').hidden=!profile;
  if(!profile)return;
  if(!profile.unlocked.includes(level))level='easy';
  $('member-name').textContent=`Gracz: ${profile.nickname}`;$('total-points').textContent=profile.totalPoints.toLocaleString('pl');$('total-solved').textContent=profile.solved;$('total-levels').textContent=`${profile.unlocked.length} / 4`;
  const root=$('training-levels');root.replaceChildren();
  TRAINING_LEVELS.forEach((key,i)=>{
   const unlocked=profile.unlocked.includes(key),button=document.createElement('button');button.type='button';button.className='training-level'+(key===level?' chosen':'')+(!unlocked?' locked':'');button.disabled=!unlocked;button.setAttribute('aria-pressed',String(key===level));
   button.append(textElement('span',unlocked?`0${i+1}`:'🔒','level-number'),textElement('strong',TRAINING_NAMES[key]));
   button.append(textElement('small',unlocked?`${TRAINING_BASE[key]} pkt · rekord ${profile.best[key]}`:`Ukończ ${TRAINING_NAMES[TRAINING_LEVELS[i-1]].toLowerCase()}: ${Math.min(8,profile.counts[TRAINING_LEVELS[i-1]])}/8`));
   const progress=document.createElement('progress');progress.max=8;progress.value=Math.min(8,unlocked?profile.counts[key]:profile.counts[TRAINING_LEVELS[i-1]]);progress.setAttribute('aria-label',`Postęp ${TRAINING_NAMES[key]}`);button.append(progress);
   button.append(textElement('small',unlocked?(i===3?`${profile.counts[key]} ukończonych`:`${Math.min(8,profile.counts[key])}/8 do kolejnego poziomu`):'Poziom zablokowany'));
   button.addEventListener('click',()=>{level=key;renderProfile();});root.append(button);
  });
  $('resume-training').hidden=game?.status!=='active';
  $('resume-training').disabled=busy;
  const history=$('training-history');history.replaceChildren();
  if(!profile.history.length)history.append(textElement('p','Twoja pierwsza ukończona plansza pojawi się tutaj.','empty-state'));
  else profile.history.forEach(g=>{
   const row=document.createElement('div');row.className='history-row';row.append(textElement('strong',TRAINING_NAMES[g.level]),textElement('span',`${g.errors} bł. · ${g.hints} podpow.`, 'history-detail'),textElement('strong',`+${g.points} pkt`),textElement('time',new Date(g.completed_at).toLocaleDateString('pl')));history.append(row);
  });
 }
 async function authenticate(action){
  if(authBusy)return;
  if(!$('training-auth').reportValidity())return;
  if(action==='register'&&!$('training-public').checked){status('Zaznacz zgodę na widoczność nicku i wyników w rankingu.',true);return;}
  authBusy=true;$('register-btn').disabled=true;$('login-btn').disabled=true;status(action==='register'?'Tworzenie konta…':'Logowanie…');
  try{
   const result=await api(action,{nickname:$('training-nickname').value,password:$('training-password').value,acceptPublicNickname:$('training-public').checked});token=result.token;const saved=store.set('sudoku-training-session',token);profile=result.profile;$('training-password').value='';game=null;renderProfile();
   const resumed=await api('me');profile=resumed.profile;game=resumed.game;renderProfile();status(saved?'Konto gotowe. Wybierz poziom i rozpocznij trening.':'Zalogowano. Przeglądarka nie zapisuje sesji — po zamknięciu zaloguj się ponownie.');
  }catch(error){status(error.message,true);}finally{authBusy=false;$('register-btn').disabled=false;$('login-btn').disabled=false;}
 }
 $('training-auth').addEventListener('submit',event=>{event.preventDefault();authenticate('register');});$('login-btn').addEventListener('click',()=>authenticate('login'));
 $('logout-btn').addEventListener('click',async()=>{
  if(busy)return;try{await api('logout');token='';store.remove('sudoku-training-session');profile=null;game=null;renderProfile();status('Wylogowano. Wyniki pozostają zapisane na koncie.');}catch(error){status(error.message,true);}
 });
 async function ranking(){
  const request=++rankRequest,root=$('training-ranking');root.textContent='Wczytywanie rankingu…';
  try{const data=await api('ranking',{level:$('ranking-level').value,week:$('ranking-period').value==='week'});if(request!==rankRequest)return;root.replaceChildren();
   if(!data.ranking.length){root.append(textElement('p','Brak ukończonych gier w tym zestawieniu. Pierwszy wynik może należeć do Ciebie.','empty-state'));return;}
   const table=document.createElement('table');const head=document.createElement('thead'),tr=document.createElement('tr');['Miejsce','Gracz','Punkty','Plansze'].forEach(t=>{const cell=textElement('th',t);cell.scope='col';tr.append(cell);});head.append(tr);table.append(head);const body=document.createElement('tbody');
   data.ranking.forEach((row,i)=>{const line=document.createElement('tr');if(row.nickname===profile?.nickname)line.className='my-ranking';[i+1,row.nickname,Number(row.points).toLocaleString('pl'),row.solved].forEach(value=>line.append(textElement('td',String(value))));body.append(line);});table.append(body);root.append(table);
  }catch(error){if(request===rankRequest)root.textContent=error.message;}
 }
 $('ranking-period').addEventListener('change',ranking);$('ranking-level').addEventListener('change',ranking);$('refresh-ranking').addEventListener('click',ranking);
 function warmAudio(){
  if(!$('training-sound').checked)return;
  try{const Audio=window.AudioContext||window.webkitAudioContext;if(Audio){audio=audio||new Audio();if(audio.state==='suspended')audio.resume().catch(()=>{});}}catch{}
 }
 function fanfare(){
  if(!$('training-sound').checked||!audio||audio.state!=='running')return;
  const melody=[[523.25,0,.12],[659.25,.13,.12],[783.99,.26,.12],[1046.5,.43,.42],[783.99,.9,.13],[1046.5,1.06,.65]];
  melody.forEach(([frequency,offset,duration])=>{
   const oscillator=audio.createOscillator(),gain=audio.createGain(),start=audio.currentTime+offset;oscillator.type='triangle';oscillator.frequency.value=frequency;gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(.1,start+.025);gain.gain.exponentialRampToValueAtTime(.001,start+duration);oscillator.connect(gain);gain.connect(audio.destination);oscillator.start(start);oscillator.stop(start+duration+.03);
  });
 }
 function celebrate(name){
  fanfare();const root=$('name-confetti');root.replaceChildren();
  $('training-result').classList.remove('record-pop');void $('training-result').offsetWidth;$('training-result').classList.add('record-pop');
  if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const colors=['#147e79','#e0a126','#9c54c7','#e35b73','#2776bf'];
  for(let i=0;i<34;i++){
   const piece=textElement('span',name,'name-piece');const side=i%2;piece.style.left=side?'96%':'4%';piece.style.top='75%';piece.style.color=colors[i%colors.length];piece.style.fontSize=`${12+i%5*2}px`;root.append(piece);
   const dx=(side?-1:1)*(window.innerWidth*(.15+Math.random()*.65)),dy=-window.innerHeight*(.3+Math.random()*.5);
   const animation=piece.animate([{transform:'translate(0,0) rotate(0deg)',opacity:0},{offset:.12,opacity:1},{offset:.52,transform:`translate(${dx*.65}px,${dy}px) rotate(${i*19}deg)`,opacity:1},{transform:`translate(${dx}px,${window.innerHeight*.3}px) rotate(${i*31}deg)`,opacity:0}],{duration:2200+Math.random()*1200,delay:i*18,easing:'cubic-bezier(.15,.55,.5,1)'});animation.onfinish=()=>piece.remove();
  }
 }
 // Recompute error markers from the original clues, never from the player's entries.
 // The server remains authoritative for scoring; this cache is only for rendering.
 let validationKey='', validationSolution=null, referenceSolution=null, validAlternatives=new Map();
 function wrongEntry(i,value){
  if(validationSolution)return Number(value)!==validationSolution[i];
  if(!referenceSolution)return i===lastWrong;
  const key=i*10+Number(value);
  if(!validAlternatives.has(key))validAlternatives.set(key,isAllowedEntry(game.puzzle,i,Number(value),referenceSolution));
  return !validAlternatives.get(key);
 }
 function renderGame(){
  if(!game)return;
  dialog.classList.toggle('finished',game.status==='completed');
  $('training-game-level').textContent=`TRAINING / ${TRAINING_NAMES[game.level].toUpperCase()}`;$('training-game-title').textContent=game.status==='completed'?'Sudoku ukończone':'Twoja plansza';
  $('game-errors').textContent=game.errors;$('game-hints').textContent=game.hints;$('game-points').textContent=game.points??trainingPoints(game.level,game.errors,game.hints);
  const key=game.puzzle.join('');
  if(key!==validationKey){
   validationKey=key;
   const checked=typeof countSolutions==='function'?countSolutions(game.puzzle,2):null;
   referenceSolution=checked?.solution||null;
   validationSolution=checked?.count===1?referenceSolution:null;validAlternatives.clear();
  }
  const root=$('training-board');root.replaceChildren();
  game.puzzle.forEach((given,i)=>{
   const cell=document.createElement('button'),value=given||game.entries[i];cell.type='button';cell.className='sudoku-cell play-cell';cell.dataset.index=i;cell.tabIndex=i===selected?0:-1;
   if(i%9===2||i%9===5)cell.classList.add('box-right');if(Math.floor(i/9)===2||Math.floor(i/9)===5)cell.classList.add('box-bottom');
   if(given)cell.classList.add('given');else if(value)cell.classList.add('user-digit');if(i===selected)cell.classList.add('selected');else if(Math.floor(i/9)===Math.floor(selected/9)||i%9===selected%9)cell.classList.add('related');if(!given&&value&&wrongEntry(i,value))cell.classList.add('mistake');
   cell.textContent=value||'';cell.setAttribute('aria-label',`Wiersz ${Math.floor(i/9)+1}, kolumna ${i%9+1}, ${value||'puste pole'}${given?', liczba startowa':''}`);cell.setAttribute('aria-pressed',String(i===selected));
   cell.addEventListener('click',()=>{if(busy)return;selected=i;renderGame();focusCell();});root.append(cell);
  });
  const fixed=selected<0||!!game.puzzle[selected]||game.status!=='active'||busy;
  $('training-pad').querySelectorAll('button').forEach(button=>button.disabled=fixed);$('training-erase').disabled=fixed||!game.entries[selected];$('training-hint').disabled=fixed;
  $('training-result').hidden=game.status!=='completed';$('next-training').disabled=busy;
 }
 function focusCell(){$('training-board').querySelector(`[data-index="${selected}"]`)?.focus({preventScroll:true});}
 function openGame(){
  if(!game)return;selected=game.puzzle.findIndex((v,i)=>!v&&!game.entries[i]);if(selected<0)selected=game.puzzle.indexOf(0);lastWrong=-1;renderGame();
  if(game.status==='completed')showResult(false);else gameStatus('Wybierz pole i wpisz cyfrę.');
  if(!dialog.open)dialog.showModal();document.body.classList.add('playing');focusCell();
 }
 async function start(){
  if(busy||!profile)return;
  busy=true;$('start-training').disabled=true;$('resume-training').disabled=true;$('next-training').disabled=true;status('Przygotowywanie zweryfikowanej planszy…');
  try{const result=await api('start',{level,replace:true});game=result.game;profile=result.profile;renderProfile();openGame();status('Plansza gotowa. Powodzenia w treningu.');}catch(error){status(error.message,true);if(dialog.open)gameStatus(error.message);}finally{busy=false;$('start-training').disabled=false;$('resume-training').disabled=false;renderGame();}
 }
 $('start-training').addEventListener('click',()=>{
  if(busy)return;
  if(game?.status==='active'&&!window.confirm('Nowa plansza zastąpi niedokończoną grę bez zapisywania wyniku. Rozpocząć nową?'))return;
  warmAudio();start();
 });
 $('resume-training').addEventListener('click',()=>{if(busy||game?.status!=='active')return;warmAudio();openGame();});
 $('next-training').addEventListener('click',()=>{warmAudio();start();});
 $('close-training').addEventListener('click',()=>{if(!busy)dialog.close();else gameStatus('Trwa zapisywanie ruchu…');});
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 dialog.addEventListener('close',()=>{document.body.classList.remove('playing');$('name-confetti').replaceChildren();renderProfile();});
 function showResult(record,previousUnlocked=[]){
  $('result-title').textContent=record?'Nowy rekord osobisty!':'Sudoku ukończone!';$('result-points').textContent=`+${game.points} pkt`;
  const unlocked=profile?.unlocked.filter(key=>!previousUnlocked.includes(key)&&key!=='easy')||[];
  $('result-copy').textContent=unlocked.length?`Odblokowano poziom: ${unlocked.map(k=>TRAINING_NAMES[k]).join(', ')}. Wybierz go w panelu treningu.`:`${game.errors} błędów · ${game.hints} podpowiedzi. Wynik zapisany w rankingu.`;
  if(record)celebrate(profile.nickname);
  $('training-result').scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth',block:'center'});
 }
 async function move(value,hint=false){
  if(busy||!game||game.status!=='active'||selected<0||game.puzzle[selected])return;
  warmAudio();const index=selected;if(!hint&&game.entries[index]===value)return;
  if(hint&&!window.confirm('Podpowiedź wpisze poprawną cyfrę i odejmie 25% podstawowej punktacji. Użyć?'))return;
  busy=true;renderGame();gameStatus('Zapisuję ruch…');
  try{
   const result=await api(hint?'hint':'move',{gameId:game.id,index,value,revision:game.revision});const oldUnlocked=profile.unlocked.slice();const record=result.newRecord||(result.game.status==='completed'&&result.game.points>profile.best[result.game.level]);game=result.game;lastWrong=result.wrong?index:-1;
   if(result.profile)profile=result.profile;
   if(game.status==='completed'){renderGame();showResult(record,oldUnlocked);renderProfile();ranking();gameStatus('Poprawne rozwiązanie. Punkty zostały zapisane.');}
   else if(result.stale)gameStatus('Przywrócono nowszy zapis z serwera. Powtórz wybrany ruch.');
   else gameStatus(result.wrong?'Błędna cyfra. Popraw pole — błąd został doliczony.':hint?'Podpowiedź zapisana.':`Ruch zapisany. Pozostało ${game.puzzle.filter((v,i)=>!v&&!game.entries[i]).length} pustych pól.`);
  }catch(error){gameStatus(error.message);}finally{busy=false;renderGame();focusCell();}
 }
 for(let value=1;value<=9;value++){const button=textElement('button',String(value),'number-key');button.type='button';button.setAttribute('aria-label',`Wpisz ${value}`);button.addEventListener('click',()=>move(value));$('training-pad').append(button);}
 $('training-erase').addEventListener('click',()=>move(0));$('training-hint').addEventListener('click',()=>move(0,true));
 document.addEventListener('keydown',event=>{
  if(!dialog.open||busy||event.ctrlKey||event.metaKey||event.altKey)return;
  if(/^[1-9]$/.test(event.key)){event.preventDefault();move(Number(event.key));}
  else if(['Backspace','Delete','0'].includes(event.key)){event.preventDefault();move(0);}
  else if(event.key.startsWith('Arrow')){
   event.preventDefault();const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-9,ArrowDown:9}[event.key];if(delta&&selected+delta>=0&&selected+delta<81)selected+=delta;renderGame();focusCell();
  }
 });
 setInterval(()=>{if(!dialog.open||!game)return;const seconds=Math.max(0,Math.floor(((game.completedAt?Date.parse(game.completedAt):Date.now())-Date.parse(game.startedAt))/1000));$('game-time').textContent=`${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;},1000);
 async function restore(){if(!token)return;status('Przywracanie konta…');try{const data=await api('me');profile=data.profile;game=data.game;renderProfile();status(game?'Masz rozpoczętą planszę. Wybierz „Kontynuuj planszę”.':'Wyniki konta zostały przywrócone.');}catch(error){status(error.message,true);}}
 window.addEventListener('online',()=>{updateWorkflow();restore();ranking();});
 window.addEventListener('offline',updateWorkflow);
 renderProfile();restore();ranking();
}
if(typeof document!=='undefined')document.addEventListener('DOMContentLoaded',initTraining);
if(typeof module!=='undefined'&&module.exports)module.exports={trainingPoints,trainingWorkflowHint};
