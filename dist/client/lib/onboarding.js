const SEEN_KEY='sepak-tempo-tour-v1';

export function initOnboarding({onStart}={}){
  const stylesheet=document.createElement('link');
  stylesheet.rel='stylesheet';
  stylesheet.href=new URL('../onboarding.css',import.meta.url).href;
  document.head.append(stylesheet);
  const dialog=document.createElement('dialog');
  dialog.className='st-tour';
  dialog.setAttribute('aria-labelledby','st-tour-title');
  dialog.innerHTML=`
    <div class="st-tour-top"><span>SEPAK TEMPO · QUICK TOUR</span><button type="button" class="st-tour-close" aria-label="Close quick tour">×</button></div>
    <div class="st-tour-progress" aria-label="Tour progress"><i></i><i></i><i></i><span></span></div>
    <h2 id="st-tour-title" tabindex="-1"></h2><p class="st-tour-description"></p>
    <section data-tour-step="0"><div class="st-tour-scene" role="img" aria-label="A clay footballer on a Singapore court"><div class="st-tour-player"></div><img src="${new URL('../assets/ball-takraw.svg',import.meta.url).href}" alt=""></div><a class="st-coach-link" href="./football-coach.html">Try Coach with a real ball</a></section>
    <section data-tour-step="1" hidden><div class="st-tour-inputs" role="group" aria-label="Choose your controls">
      <button type="button" data-gesture="feet" aria-pressed="true"><span class="st-tour-choice-icon">↟</span><span><b>Feet</b><small>Lift one foot to kick with it.</small></span><span class="st-tour-check" aria-hidden="true">✓</span></button>
      <button type="button" data-gesture="fingers" aria-pressed="false"><span class="st-tour-choice-icon">☝</span><span><b>One-hand fingers</b><small>Extend a finger. Auto foot picks the leg.</small></span><span class="st-tour-check" aria-hidden="true">✓</span></button>
      <button type="button" data-gesture="punches" aria-pressed="false"><span class="st-tour-choice-icon">↟</span><span><b>Two-hand punches</b><small>Small upward punches, seated.</small></span><span class="st-tour-check" aria-hidden="true">✓</span></button>
      <button type="button" data-gesture="keyboard" aria-pressed="false"><span class="st-tour-choice-icon st-tour-keys">A L</span><span><b>Keyboard or touch</b><small>A / L or tap.</small></span><span class="st-tour-check" aria-hidden="true">✓</span></button>
    </div><p class="st-tour-note">Camera starts only when you choose to enable it.</p></section>
    <section data-tour-step="2" hidden><div class="st-tour-scene st-tour-demo" aria-hidden="true"><div class="st-tour-player"></div><div class="st-tour-glow"></div><img src="${new URL('../assets/ball-takraw.svg',import.meta.url).href}" alt=""><span>KICK NOW</span></div><p class="st-tour-chip">Try a 15-second round.</p></section>
    <p class="st-tour-error" role="alert" hidden></p>
    <div class="st-tour-footer"><button type="button" class="st-tour-back">← Back</button><button type="button" class="st-tour-skip">Skip</button><button type="button" class="st-tour-next">Next →</button></div>`;
  document.body.append(dialog);
  let step=0,gesture='feet';
  const titles=['Play with your feet.','Choose your controls','Lift when the cue lights up'];
  const descriptions=['Arcade uses a virtual ball. Lift your left or right foot to kick it on the beat.','Foot controls use your camera. Hands, touch and keyboard are also available.','Lift the foot shown on screen, then put it down before the next kick.'];
  const title=dialog.querySelector('h2');
  const next=dialog.querySelector('.st-tour-next');
  const back=dialog.querySelector('.st-tour-back');
  const error=dialog.querySelector('.st-tour-error');
  function remember(){try{localStorage.setItem(SEEN_KEY,'done');}catch{}}
  function render(focus=true){
    title.textContent=titles[step];
    dialog.querySelector('.st-tour-description').textContent=descriptions[step];
    dialog.querySelectorAll('[data-tour-step]').forEach((panel,i)=>{panel.hidden=i!==step;});
    dialog.querySelectorAll('.st-tour-progress i').forEach((dot,i)=>{dot.classList.toggle('active',i===step);});
    dialog.querySelector('.st-tour-progress span').textContent=`${step+1} / 3`;
    back.hidden=step===0;
    next.textContent=step===2?'Try a round →':'Next →';
    error.hidden=true;
    if(focus)title.focus({preventScroll:true});
  }
  function open(){step=0;render(false);if(!dialog.open)dialog.showModal();title.focus({preventScroll:true});}
  function close(){remember();dialog.close();}
  dialog.querySelector('.st-tour-close').addEventListener('click',close);
  dialog.querySelector('.st-tour-skip').addEventListener('click',close);
  dialog.addEventListener('cancel',()=>remember());
  back.addEventListener('click',()=>{step=Math.max(0,step-1);render();});
  dialog.querySelectorAll('[data-gesture]').forEach(button=>button.addEventListener('click',()=>{
    gesture=button.dataset.gesture;
    dialog.querySelectorAll('[data-gesture]').forEach(choice=>choice.setAttribute('aria-pressed',String(choice===button)));
  }));
  next.addEventListener('click',async()=>{
    if(step<2){step++;render();return;}
    close();
    try{await onStart?.({gesture});}catch{
      dialog.showModal();step=2;render();error.hidden=false;error.textContent='Couldn’t start that round. Try again or choose another control.';
    }
  });
  const help=document.getElementById('help-dialog');
  if(help){
    const reopen=document.createElement('button');
    reopen.type='button';reopen.className='st-tour-reopen';reopen.textContent='Quick tour →';
    reopen.addEventListener('click',()=>{help.close();open();});
    help.insertBefore(reopen,document.getElementById('help-done'));
  }
  let seen=false;
  try{seen=Boolean(localStorage.getItem(SEEN_KEY));}catch{}
  if(!seen)requestAnimationFrame(open);
  return {open,close};
}
