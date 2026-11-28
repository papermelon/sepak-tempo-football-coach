const STORAGE='sepak-clay-leaderboard-v1';
const validNumber=value=>Number.isFinite(value)&&value>=0;
const validRun=run=>run&&Number.isInteger(run.score)&&validNumber(run.score)&&Number.isInteger(run.combo)&&validNumber(run.combo)&&validNumber(run.accuracy)&&run.accuracy<=100&&typeof run.date==='string'&&Number.isFinite(Date.parse(run.date));
const rank=runs=>runs.sort((a,b)=>b.score-a.score||b.combo-a.combo||b.accuracy-a.accuracy||Date.parse(b.date)-Date.parse(a.date)).slice(0,10);
export function readBoardData(raw){
  try{
    const data=JSON.parse(raw);if(data?.version!==1||!Array.isArray(data.boards))return [];
    const seen=new Set();return data.boards.slice(0,512).filter(board=>board&&typeof board.key==='string'&&board.key.length>0&&board.key.length<=300&&typeof board.label==='string'&&Array.isArray(board.runs)&&!seen.has(board.key)&&seen.add(board.key)).map(board=>({key:board.key,label:board.label.slice(0,200),runs:rank(board.runs.filter(validRun).map(run=>({score:run.score,combo:run.combo,accuracy:run.accuracy,date:run.date})))})).filter(board=>board.runs.length);
  }catch{return [];}
}
export function addBoardRun(boards,{key,label,score,combo,accuracy},date=new Date().toISOString()){
  if(typeof key!=='string'||!key||key.length>300||typeof label!=='string'||!validRun({score,combo,accuracy,date}))return boards;
  const existing=boards.find(board=>board.key===key),next={key,label:label.slice(0,200),runs:rank([...(existing?.runs??[]),{score,combo,accuracy,date}])};
  return [next,...boards.filter(board=>board.key!==key)].slice(0,512);
}

let mounted;
export function initLeaderboard(){
  if(mounted)return mounted;
  let boards=[],saved=true;
  try{boards=readBoardData(localStorage.getItem(STORAGE));}catch{saved=false;}
  const create=(tag,className,text)=>{const el=document.createElement(tag);if(className)el.className=className;if(text!==undefined)el.textContent=text;return el;};
  const style=create('style');style.textContent='.leaderboard-modal{width:min(600px,calc(100vw - 24px));padding:30px}.leaderboard-modal h2{padding-right:25px;font-size:38px}.leaderboard-copy{font-size:12px;line-height:1.5;color:#596d69}.leaderboard-select{width:100%;padding:10px;border:1px solid #c9c3b4;border-radius:5px;background:#fff8e9;color:#173341;margin:12px 0;font-size:12px}.leaderboard-table{width:100%;border-collapse:collapse;font-size:12px;text-align:left}.leaderboard-table th{font-size:9px;letter-spacing:.7px;text-transform:uppercase}.leaderboard-table th,.leaderboard-table td{padding:11px 5px;border-bottom:1px solid #d8cdbc}.leaderboard-table td:nth-child(2){font-weight:bold;color:#b94826}.leaderboard-empty{padding:25px 0;font-size:13px;line-height:1.6}.leaderboard-note{font-size:10px;color:#596d69;margin-top:18px}.playing #leaderboard-button{display:none}footer #leaderboard-button{margin-left:20px}@media(max-width:450px){.leaderboard-modal{padding:25px 16px}.leaderboard-modal h2{font-size:31px}.leaderboard-table{font-size:10px}.leaderboard-table th,.leaderboard-table td{padding:9px 3px}}';document.head.append(style);
  const dialog=create('dialog','modal leaderboard-modal');dialog.id='leaderboard-dialog';dialog.setAttribute('aria-labelledby','leaderboard-title');
  const close=create('button','close-button','×');close.type='button';close.setAttribute('aria-label','Close leaderboard');close.addEventListener('click',()=>dialog.close());
  const title=create('h2',null,'Best runs on this device');title.id='leaderboard-title';
  const copy=create('p','leaderboard-copy','Your top 10 keep-up runs for each setup.');
  const label=create('label',null,'Game setup');label.htmlFor='leaderboard-scope';
  const select=create('select','leaderboard-select');select.id='leaderboard-scope';
  const table=create('table','leaderboard-table'),thead=create('thead'),head=create('tr');for(const name of ['Rank','Score','Streak','Hit rate','Date'])head.append(create('th',null,name));thead.append(head);const body=create('tbody');table.append(thead,body);
  const empty=create('p','leaderboard-empty','No runs yet. Finish a keep-up round to set your first score.');
  const note=create('p','leaderboard-note');dialog.append(close,title,copy,label,select,table,empty,note);document.body.append(dialog);
  const button=create('button','text-button','Leaderboard');button.id='leaderboard-button';button.type='button';button.setAttribute('aria-haspopup','dialog');document.querySelector('footer')?.append(button);
  function renderRows(){
    const board=boards.find(item=>item.key===select.value);body.replaceChildren();table.hidden=!board;empty.hidden=!!board;label.hidden=select.hidden=!boards.length;
    for(const [index,run] of (board?.runs??[]).entries()){
      const row=create('tr');for(const value of [String(index+1),run.score.toLocaleString(),String(run.combo),Math.round(run.accuracy)+'%',new Date(run.date).toLocaleDateString(undefined,{month:'short',day:'numeric'})])row.append(create('td',null,value));body.append(row);
    }
    note.textContent=saved?'Saved in this browser. Clearing browser data removes these runs.':'Browser storage is unavailable. Runs are kept for this visit only.';
  }
  function refresh(key){const selected=key??select.value;select.replaceChildren();for(const board of boards){const option=create('option',null,board.label);option.value=board.key;select.append(option);}if(boards.some(board=>board.key===selected))select.value=selected;renderRows();}
  function open(key){refresh(key);if(!dialog.open)dialog.showModal();}
  function recordRun(run){
    const next=addBoardRun(boards,run);if(next===boards)return false;boards=next;
    try{localStorage.setItem(STORAGE,JSON.stringify({version:1,boards}));saved=true;}catch{saved=false;}
    if(dialog.open)refresh(run.key);return saved;
  }
  select.addEventListener('change',renderRows);button.addEventListener('click',()=>open());
  mounted={recordRun,open};return mounted;
}
