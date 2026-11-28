let mounted;

export function initRallyUI(){
  if(mounted)return mounted;
  const court=document.getElementById('court'),home=document.getElementById('home-controls');
  if(!court||!home)throw new Error('Rally UI needs the game court and home controls.');
  const stylesheet=document.createElement('link');stylesheet.rel='stylesheet';stylesheet.href=new URL('../rally.css',import.meta.url).href;document.head.append(stylesheet);
  const selector=document.createElement('div');selector.className='rally-mode-selector';selector.id='rally-mode-selector';
  selector.innerHTML='<div class="rally-mode-options" role="group" aria-label="Choose game mode"><button type="button" data-rally-mode="keepups" aria-pressed="true">Keep-ups</button><button type="button" data-rally-mode="rally" aria-pressed="false">Vs computer</button></div><p class="rally-mode-hint" hidden>A net. A rival. First to 5.</p>';
  home.before(selector);
  const layer=document.createElement('div');layer.className='rally-layer';layer.id='rally-layer';layer.hidden=true;
  layer.innerHTML='<div class="rally-scoreboard" role="group" aria-label="Match score"><div class="rally-score human"><span>You</span><strong id="rally-human-score">0</strong></div><span class="rally-score-rule">FIRST TO 5</span><div class="rally-score computer"><span>Computer</span><strong id="rally-ai-score">0</strong></div><button type="button" class="rally-pause" aria-label="Pause match">Ⅱ</button></div><div class="rally-opponent" role="img" aria-label="Computer opponent"><span>COMPUTER</span><div class="rally-opponent-shadow"></div><div class="rally-opponent-sprite"></div></div><div class="rally-net" aria-hidden="true"><div class="rally-net-mesh"></div><i></i><i></i></div><div class="rally-status" role="status" aria-live="polite">First to 5</div>';
  court.append(layer);
  const scoreNodes=[layer.querySelector('#rally-human-score'),layer.querySelector('#rally-ai-score')],scoreboard=layer.querySelector('.rally-scoreboard'),opponent=layer.querySelector('.rally-opponent'),sprite=layer.querySelector('.rally-opponent-sprite'),net=layer.querySelector('.rally-net'),status=layer.querySelector('.rally-status');
  let mode='keepups',active=false,lastContactSerial=-1,kickUntil=0,kickFoot=0,opponentTarget={x:0,foot:null},lastScore='',lastStatus='';
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
  function geometry(){
    const width=court.clientWidth,height=court.clientHeight,input=document.getElementById('input-live');
    const safe=Math.max(parseFloat(getComputedStyle(court).getPropertyValue('--stage-safe-top'))||150,input&&!input.hidden?input.offsetTop+input.offsetHeight+10:0);
    const available=Math.max(110,height-safe-40),opponentSize=clamp(available*.31,62,118),nearFloor=height-40,farFloor=Math.min(nearFloor-38,safe+opponentSize+14),lift=Math.max(30,(nearFloor-farFloor)*.95);
    return {width,height,safe,opponentSize,nearFloor,farFloor,lift};
  }
  function project(point){
    const g=geometry(),z=clamp(Number(point.z)||0,0,1),depth=(z-.12)/(.86-.12),scale=(1-z*.42)/(1-.12*.42),groundY=g.nearFloor+(g.farFloor-g.nearFloor)*depth;
    return {x:g.width/2+(Number(point.x)||0)*(document.getElementById('player').clientWidth*.19/.32)*scale,y:Math.max(g.safe+28,groundY-(Number(point.height)||0)*g.lift),groundY,scale};
  }
  function layout(){
    const g=geometry(),far=project({x:opponentTarget.x,z:.86,height:0}),mesh=project({x:0,z:.5,height:.30}),floor=project({x:0,z:.5,height:0});
    const footOffset=opponentTarget.foot===0?-g.opponentSize*.19:opponentTarget.foot===1?g.opponentSize*.19:0;opponent.style.left=(far.x-footOffset)+'px';opponent.style.top=(far.y-g.opponentSize)+'px';opponent.style.width=g.opponentSize+'px';opponent.style.height=g.opponentSize+'px';
    net.style.top=mesh.y+'px';net.style.height=Math.max(16,floor.y-mesh.y)+'px';
  }
  function setMode(next){
    mode=next==='rally'?'rally':'keepups';
    for(const button of selector.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.rallyMode===mode));
    selector.querySelector('.rally-mode-hint').hidden=mode!=='rally';
    selector.dispatchEvent(new CustomEvent('rallymodechange',{bubbles:true,detail:{mode}}));
  }
  layer.querySelector('.rally-pause').addEventListener('click',()=>document.getElementById('pause')?.click());
  selector.querySelectorAll('button').forEach(button=>button.addEventListener('click',()=>setMode(button.dataset.rallyMode)));
  function reset(){lastContactSerial=-1;kickUntil=0;kickFoot=0;opponentTarget={x:0,foot:null};lastScore='';lastStatus='';sprite.style.backgroundPosition='0% 0%';status.textContent='First to 5';scoreNodes.forEach(node=>node.textContent='0');scoreboard.setAttribute('aria-label','Match score: You 0, Computer 0. First to 5.');layout();}
  function setActive(value){active=!!value;layer.hidden=!active;selector.hidden=active;court.classList.toggle('rally-active',active);if(active){reset();layout();}}
  function render(snapshot){
    if(!active||!snapshot)return;
    const score=snapshot.score||[0,0],scoreKey=score.join(':');
    if(scoreKey!==lastScore){lastScore=scoreKey;scoreNodes.forEach((node,i)=>node.textContent=String(score[i]||0));scoreboard.setAttribute('aria-label',`Match score: You ${score[0]||0}, Computer ${score[1]||0}. First to 5.`);}
    if(snapshot.opponent&&Number.isFinite(snapshot.opponent.x))opponentTarget={x:snapshot.opponent.x,foot:snapshot.opponent.foot};
    const contact=snapshot.lastContact;
    if(contact&&contact.side===1&&contact.serial!==lastContactSerial){lastContactSerial=contact.serial;kickUntil=performance.now()+360;kickFoot=contact.foot===0?2:1;}
    const pose=performance.now()<kickUntil?kickFoot:0;sprite.style.backgroundPosition=`${pose*50}% 0%`;
    let message=snapshot.message||'Keep the rally going';
    if(snapshot.winner!==null&&snapshot.winner!==undefined)message=snapshot.winner===0?'You win!':'Computer wins';
    else if(snapshot.serve)message=`Computer serves · ${Math.max(1,Math.ceil(snapshot.serve.inMs/1000))}`;
    else if(snapshot.target)message=snapshot.target.canHit?`KICK NOW · ${snapshot.target.foot===0?'LEFT':'RIGHT'}`:`Get ready · ${snapshot.target.foot===0?'left':'right'} foot`;
    if(message!==lastStatus){lastStatus=message;status.textContent=message;}
    status.classList.toggle('rally-contact-now',!!snapshot.target?.canHit);layout();
  }
  const observer=new ResizeObserver(()=>{if(active)layout();});observer.observe(court);
  mounted={getMode:()=>mode,setMode,setActive,render,reset,project};return mounted;
}
