import {FootCamera} from './foot-camera.js';
export function mountFeetPanel(host,{onLift=()=>{},onFrame=()=>{},onError=()=>{},onStatus=()=>{},autoCalibrate=false,startHidden=false}={}){
  const panel=document.createElement('section');
  panel.className='feet-panel';panel.hidden=startHidden;
  panel.setAttribute('aria-label','Foot camera');
  panel.innerHTML=`<div class="feet-view"><video autoplay muted playsinline aria-label="Live camera preview"></video><canvas width="640" height="480" aria-hidden="true"></canvas><span class="feet-tag">Your camera</span></div>
    <p class="feet-status" role="status">Step back until your whole body, including both feet, is in view.</p>
    <div class="feet-actions"><button type="button" data-enable>Enable camera</button><button type="button" data-rest disabled>Set standing position</button><button type="button" data-off hidden>Turn camera off</button></div>`;
  host.append(panel);
  const pick=s=>panel.querySelector(s), view=pick('.feet-view'), status=pick('.feet-status'), enable=pick('[data-enable]'), rest=pick('[data-rest]'), off=pick('[data-off]');
  let state='off';
  const say=(t)=>{if(status.textContent!==t)status.textContent=t;};
  const camera=new FootCamera(pick('video'),pick('canvas'),(next,message)=>{
    state=next;view.dataset.state=next;
    enable.hidden=next==='ready';enable.disabled=next==='loading';enable.textContent=next==='loading'?'Starting camera…':next==='error'?'Retry camera':'Enable camera';rest.disabled=next!=='ready';off.hidden=!['ready','loading'].includes(next);
    say(next==='ready'?'Step back until your whole body is in view, then set your standing position.':message);
    onStatus(next,message);
    if(next==='ready' && autoCalibrate)camera.captureRest();
    if(next==='error')onError(message);
  },onLift,result=>{
    if(result.capturing) say(result.issue || 'Stand still with both feet flat.');
    else if(result.issue) say(result.issue);
    else if(result.calibration) say(result.visible.every(Boolean)?'Feet in view. Lift one foot slightly, then set it down.':'Step back so both feet are visible.');
    onFrame(result);
  });
  const stop=()=>{
    camera.stop();state='off';view.dataset.state='off';
    enable.hidden=false;enable.disabled=false;enable.textContent='Enable camera';rest.disabled=true;off.hidden=true;
    say('Camera off. Enable it to mirror your foot lifts.');
    onStatus('off');
    onFrame(camera.state);
  };
  enable.onclick=()=>void camera.start();
  rest.onclick=()=>{camera.captureRest();say('Stand still with both feet flat.');};
  off.onclick=()=>{stop();onError('Camera turned off. Enable it again or switch controls.');};
  const detach=()=>{if(state!=='off')stop();};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)detach();});
  window.addEventListener('pagehide',detach);
  return {panel,camera,stop,say,move:parent=>parent.append(panel)};
}
