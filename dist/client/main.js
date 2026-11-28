import {createRun,evaluateRun} from './legacy/game-core/index.js';
import {makeChart,rulesFor,bufferedKickTime,nextFoot,DURATIONS,DIFFICULTIES} from './lib/chart.js';
import {LiveCoach} from './lib/coach-live.js';
import {FOOT_VIDEO} from './lib/foot-camera.js';
import {mountFeetPanel} from './lib/feet-panel.js';
import {HandCamera} from './lib/camera.js';
import {Groove} from './lib/music.js';
import {learnBends,validateExtension,learnSingleMove,captureCalibrationPose,rebaseRest} from './lib/fingers.js';
import {ballFlight} from './lib/ball-flight.js';
import {TRACKS,DEFAULT_TRACK} from './lib/tracks.js';
import {COURTS,BALLS,readEquipment,bestScoreKey} from './lib/equipment.js';
import {ReadyGate} from './lib/readiness.js';
import {learnPunchRest} from './lib/punches.js';
import {initCustomizeUI} from './lib/customize-ui.js';
import {idlePoseAt} from './lib/idle.js';
import {RallyMatch} from './lib/rally.js';
import {initRallyUI} from './lib/rally-ui.js';
import {initLeaderboard} from './lib/leaderboard.js';
import {initProgress} from './lib/progress.js';
import {initOnboarding} from './lib/onboarding.js';

const $=id=>document.getElementById(id);
const leaderboard=initLeaderboard(),progress=initProgress();
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
let track=DEFAULT_TRACK,previewAudio=null;
let savedEquipment=null;try{savedEquipment=JSON.parse(localStorage.getItem('sepak-clay-equipment'));}catch{}
let {court:chosenCourt,ball:chosenBall}=readEquipment(savedEquipment);if(!progress.isUnlocked(chosenCourt.id))chosenCourt=COURTS[0];
let durationSeconds=30,autoFoot=true,preferAutoFoot=true,gesture='fingers';
try{const duration=Number(localStorage.getItem('sepak-clay-duration'));if(DURATIONS.includes(duration))durationSeconds=duration;preferAutoFoot=localStorage.getItem('sepak-clay-auto-foot')!=='false';gesture=localStorage.getItem('sepak-clay-gesture')==='punches'?'punches':'fingers';autoFoot=gesture==='fingers'&&preferAutoFoot;}catch{}
let mode='easy',source='keyboard',phase='home',music=null,run=null,events=[],result=null;
let sequence=0,noteEls=[],seenJudgements=new Map(),pose=0,poseUntil=0,feedbackUntil=0;
let lastKick=[-Infinity,-Infinity],roundId=0,muted=false,needRecalibration=false,pausedPhase='playing',practiceHits=[0,0];
let calibration=-1,calibrationSamples=[],calibrationStarted=0,cameraState='off',canStartCamera=false;
let collectingRest=false,selectedFoot=0,impactUntil=0,learnedPoses=[],pendingKick=null,viewWasUnclear=false;
let restOnlyCalibration=false,restCalibrationBackup=null,restCenterBackup=.5;
const readyGate=new ReadyGate();let waitingIntent='new',resumeCountdownAt=null;
let lastDisplayedScore=-1,lastDisplayedCombo=-1,lastDisplayedSecond=-1;
let gameType='keepups',rally=null,rallyEvent=0,moveAxis=0,lastMoveTime=null,cameraCenterRest=.5;const rallyUI=initRallyUI();
let homeSince=performance.now();
let rallyAtlasReady=false;const rallyAtlas=new Image();rallyAtlas.onload=()=>{rallyAtlasReady=true;if(rally&&gameType==='rally')setPose(pose,Math.max(0,poseUntil-performance.now()));};function loadRallyAtlas(){if(!rallyAtlas.src)rallyAtlas.src='./assets/clay-rally-player-atlas.png';}
let idleAtlasReady=false;const idleAtlas=new Image();idleAtlas.onload=()=>{idleAtlasReady=true;};idleAtlas.src='./assets/clay-idle-atlas.png';
const strafe=document.createElement('div');strafe.id='strafe-controls';strafe.hidden=true;strafe.innerHTML='<button type="button" aria-label="Move left">← Move</button><small>Move to the ball · aim your return</small><button type="button" aria-label="Move right">Move →</button>';$('playing-controls').insertBefore(strafe,$('last-result'));
for(const [i,button] of [...strafe.querySelectorAll('button')].entries()){button.addEventListener('pointerdown',e=>{moveAxis=i===0?-1:1;button.setPointerCapture(e.pointerId);});for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,()=>moveAxis=0);}
document.addEventListener('keyup',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key))moveAxis=0;});window.addEventListener('blur',()=>moveAxis=0);
const camera=new HandCamera($('camera-video'),$('camera-overlay'),cameraStatus,onHandMove,onCameraFrame);

const feetDialog=$('feet-dialog'),feetStart=$('feet-start');
let lastFeetFrame=0, resumeFeetRound=false, feetAim=0;
let arcadeVoice=null, voiceStartQueued=false, preparedMusic=null;
const voiceButton=$('feet-voice'), voiceStatus=$('feet-voice-status');
function closeArcadeVoice(){
  arcadeVoice?.close();arcadeVoice=null;voiceStartQueued=false;
  voiceButton.disabled=false;
}
const feet=mountFeetPanel($('feet-setup-dock'),{
 autoCalibrate:true,
 onLift(side,timestamp) {
   if (source==='feet' && phase==='playing' && !feetDialog.open) kick(side,timestamp);
 },
 onFrame(state) {
   if (state.tracking) lastFeetFrame=performance.now();
   if (feetDialog.open) {
     feetStart.disabled=!(state.tracking && state.readySides.every(Boolean));
     if(voiceStartQueued && !feetStart.disabled) void startFeetRound();
   }
   if (source==='feet' && phase==='playing' && rally && state.tracking) {
     feetAim=state.lateralPosition;
     rally.setPlayerX(feetAim);
   }
 },
 onStatus(state){
   if(state==='off')feet.panel.querySelector('[data-enable]').textContent='Camera only';
   if(state==='off'||state==='error'){
     closeArcadeVoice();voiceStatus.textContent='';
   }
 },
 onError(message){feetStart.disabled=true;if(source==='feet'&&phase==='playing')void pauseGame(message);},
});
voiceButton.onclick=()=>{
  closeArcadeVoice();
  let heardWords='';
  const signal=freq=>{
    const audio=preparedMusic??music;
    if(audio && !muted)audio.tone(audio.ctx.currentTime,freq,.12,.12);
  };
  const session=new LiveCoach({
    arcade:true,
    getMicrophone:async()=>{
      const combined=await navigator.mediaDevices.getUserMedia({video:FOOT_VIDEO,audio:{echoCancellation:true,noiseSuppression:true}});
      if(session.closed){combined.getTracks().forEach(track=>track.stop());throw Error('Setup closed.');}
      const microphone=new MediaStream(combined.getAudioTracks());
      const video=new MediaStream(combined.getVideoTracks());
      void feet.camera.start(()=>Promise.resolve(video));
      return microphone;
    },
    onReady(){
      if(arcadeVoice!==session || !feetDialog.open)return;
      session.setWindow(1);signal(525);
      voiceStatus.textContent='Listening · Say “start round” or “start match”.';
    },
    onWords(delta){
      if(arcadeVoice!==session || voiceStartQueued)return;
      heardWords=(heardWords+delta).slice(-90);
      voiceStatus.textContent='Heard “'+heardWords.trim()+'”';
    },
    onAction(){
      if(arcadeVoice!==session || !feetDialog.open)return {status:'ignored'};
      voiceStartQueued=true;signal(780);
      voiceStatus.textContent='Start heard. Stand still with both shoes in view.';
      // Let the tool return its acknowledgement before closing the voice session.
      if(!feetStart.disabled)setTimeout(()=>{if(voiceStartQueued)void startFeetRound();},0);
      return {status:'accepted'};
    },
    onFailure(message){
      if(arcadeVoice!==session)return;
      closeArcadeVoice();
      voiceStatus.textContent=message+' You can also start with the button.';
    },
  });
  arcadeVoice=session;voiceButton.disabled=true;
  voiceStatus.textContent='Connecting camera and microphone…';
  if(!resumeFeetRound && !preparedMusic)preparedMusic=new Groove(track);
  void preparedMusic?.resume().catch(()=>{});
  void session.connect();
};
function resetFeet(){
 closeArcadeVoice();voiceStatus.textContent='';
 if(preparedMusic){void preparedMusic.close();preparedMusic=null;}
 feet.stop();feet.move($('feet-setup-dock'));feetStart.disabled=true;lastFeetFrame=0;feetAim=0;
 document.body.classList.remove('feet-playing');
}
function showFeetSetup(resume=false){
 stopTrackPreview();camera.stop();resetFeet();resumeFeetRound=resume===true;
 feet.camera.input.allowSideSteps=rallyUI.getMode()==='rally';
 feetStart.textContent=resumeFeetRound?'Resume game':feet.camera.input.allowSideSteps?'Start match':'Start round';
 voiceStatus.textContent='GPT Live listens during setup. Say “start round” or “start match” when you’re in position.';
 feetDialog.showModal();
}
function closeFeetSetup(){
 feetDialog.close();resetFeet();
 if(phase!=='home')void goHome();
}
$('play-feet').onclick=showFeetSetup;
$('feet-close').onclick=closeFeetSetup;
feetDialog.addEventListener('cancel',e=>{e.preventDefault();closeFeetSetup();});
$('feet-backup').onclick=async()=>{feetDialog.close();await goHome();$('backup-controls').open=true;$('backup-controls').querySelector('summary').focus();};
feetStart.onclick=startFeetRound;
async function startFeetRound(){
 if(!feet.camera.calibrated||performance.now()-lastFeetFrame>500)return;
 if(feetStart.disabled||!feetDialog.open)return;
 closeArcadeVoice();
 feet.camera.disarm();lastFeetFrame=performance.now();feetAim=0;
 feet.move($('arcade-feet-dock'));document.body.classList.add('feet-playing');
 feetDialog.close();
 if (feet.camera.video.srcObject) void feet.camera.video.play().catch(()=>{});
 if(resumeFeetRound && music && Number.isFinite(music.origin)){
   resumeFeetRound=false;await music.resume();phase='playing';return;
 }
 const unlocked=preparedMusic;preparedMusic=null;
 await startRound('feet',false,unlocked);
}
const poseOffsets=[[0,-23],[0,-23],[0,-23],[0,-3],[0,-3],[0,-3],[0,-27],[0,-27],[0,-26],[0,-6],[0,-6],[0,-6]];
function positionPlayer(bob=0){$('player-shadow').style.left=rally&&gameType==='rally'&&phase!=='home'?rallyUI.project({x:rally.snapshot().player.x,z:.12,height:0}).x+'px':'50%';$('player').style.left=rally&&gameType==='rally'&&phase!=='home'?rallyUI.project({x:rally.snapshot().player.x,z:.12,height:0}).x+'px':'50%';const scale=$('player').clientWidth/512,[x,y]=poseOffsets[pose]??[0,-23];$('player').style.transform=`translateX(-50%) translate(${x*scale}px,${y*scale+bob}px)`;}
function setPose(next,duration=450){pose=next;poseUntil=performance.now()+duration;const cell=next>=6?next-6:next,atlas=next>=6?'clay-idle-atlas':gameType==='rally'&&rally&&rallyAtlasReady&&phase!=='home'?'clay-rally-player-atlas':'clay-player-atlas';$('player').style.backgroundImage=`url('./assets/${atlas}.png')`;$('player').style.backgroundPosition=`${(cell%3)*50}% ${Math.floor(cell/3)*100}%`;positionPlayer();}
function flash(text,detail='',miss=false){$('feedback').replaceChildren(document.createTextNode(text));if(detail){const small=document.createElement('small');small.textContent=detail;$('feedback').append(small);}$('feedback').className=`feedback show${miss?' miss':''}`;feedbackUntil=performance.now()+850;}
function setCameraMessage(text){$('camera-message').textContent=text;}
function updateCalibration(){
  for(let i=0;i<3;i++){const step=$('step-'+i);step.className=i===calibration?'current':learnedPoses[i]?'done':'';step.hidden=(autoFoot&&i===2)||((restOnlyCalibration||gesture==='punches')&&i>0);step.disabled=!camera.ready||(i>0&&!learnedPoses[i-1]);step.setAttribute('aria-current',i===calibration?'step':'false');}
  $('step-0').textContent=gesture==='punches'?'1. Rest both hands':'1. Curled rest';
  $('step-1').textContent=autoFoot?'2. Extend':'2. Extend index';$('calibration-nav').hidden=!camera.ready;$('calibration-back').disabled=calibration<=0||restOnlyCalibration||gesture==='punches';$('calibration-rest').hidden=!learnedPoses[0]||restOnlyCalibration;
}
function setCalibrationStep(step){
  if(!camera.ready||step<0||step>(gesture==='punches'?0:autoFoot?1:2)||(step>0&&!learnedPoses[step-1]))return;
  collectingRest=false;calibrationSamples=[];calibrationStarted=0;calibration=step;canStartCamera=false;camera.triggers.reset();camera.calibration=restOnlyCalibration&&gesture!=='punches'?restCalibrationBackup:null;
  $('camera-action').disabled=false;$('camera-action').textContent=step===0?(restOnlyCalibration?'Set new resting position →':gesture==='punches'?'Set both resting hands →':'Set resting position →'):step===1&&autoFoot?'Set this extension →':step===1?'Set index extension →':'Set middle extension →';
  setCameraMessage(gesture==='punches'?'Click Set, then bring both relaxed fists into the lower half of the preview. Hold still for a moment.':step===0?(restOnlyCalibration?'Rest your elbow and relax your fingers. Hold this new resting position, then set it.':'Hold your comfortable curled rest, then set it. Changing rest also resets the extension steps.'):step===1&&autoFoot?'Extend either finger comfortably. They may move together.':step===1?'Extend only index, keeping middle at rest.':'Return index to rest and extend middle.');updateCalibration();
}
function configureSetupCopy(){
  $('setup-dialog').classList.toggle('auto-foot-setup',autoFoot);$('setup-dialog').querySelector('h2').textContent=restOnlyCalibration?'Reset your rest.':gesture==='punches'?'Small punches. Big kicks.':autoFoot?'One move. One kick.':'Curled to extended.';
  $('posture-copy').textContent=gesture==='punches'?'Stay seated, elbows low. A short upward punch kicks that side. Lower your hand to reset. Click first, then bring both hands back.':restOnlyCalibration?'Set a new comfortable rest. Your learned movement size stays the same.':autoFoot?'Rest your elbow. Start with comfortably curled fingers, then extend either one. You time the kick; Auto foot chooses the leg.':'Rest your elbow, palm toward the camera. Keep both fingers comfortably curled and slightly apart. Extend one at a time to kick.';
  $('setup-meter-0').previousElementSibling.textContent=gesture==='punches'?'LEFT HAND':autoFoot?'FINGER MOVEMENT':'INDEX · LEFT';
  $('setup-meter-1').previousElementSibling.textContent=gesture==='punches'?'RIGHT HAND':'MIDDLE · RIGHT';
  $('camera-placeholder').querySelector('span').textContent=gesture==='punches'?'Show both hands':'Show index and middle fingers';
  for(const id of ['sensitivity-setup','sensitivity-play'])$(id).setAttribute('aria-label',gesture==='punches'?'Upward movement needed to kick':'Finger extension needed to kick');
}
function finishCalibration(learned){camera.calibration=learned;camera.triggers.reset();calibration=3;canStartCamera=true;$('camera-action').textContent=needRecalibration?(pausedPhase==='practice'?'Back to practice →':'Resume round →'):'Practice →';setCameraMessage(gesture==='punches'?'Ready. Short upward punches kick the matching foot. Lower each hand between kicks.':autoFoot?'Ready. Extend to kick; curl back to reset. The game chooses the foot.':'Ready. Extend index for left, middle for right. Curl both back between kicks.');}
function cameraStatus(status,message){
  cameraState=status;$('tracking-status').textContent=status==='loading'?'STARTING CAMERA':status==='ready'?(gesture==='punches'?'SHOW BOTH HANDS':'SHOW ONE HAND'):'CAMERA OFF';
  $('camera-placeholder').hidden=status==='ready'||(status==='loading'&&!!camera.video.srcObject);setCameraMessage(message);
  if(status==='loading'){$('camera-action').disabled=true;$('camera-action').textContent='Loading hand tracker…';}
  if(status==='ready')setCalibrationStep(0);
  if(status==='error'){updateCalibration();canStartCamera=false;$('camera-action').disabled=false;$('camera-action').textContent='Try camera again ↗';if(['playing','practice','waiting'].includes(phase))pauseGame('Camera disconnected. Reconnect to keep playing.',true);}
}
function handCenter(hand){return hand?.centers?hand.centers.reduce((sum,c)=>sum+c.x,0)/hand.centers.length:hand?.points?1-[0,5,9,13,17].reduce((sum,i)=>sum+hand.points[i].x,0)/5:null;}
function onCameraFrame(progress,hand,side){
  selectedFoot=side;const unclear=hand?.viewIssue;const center=handCenter(hand);if(rally&&phase==='playing'&&source==='camera'&&!unclear&&center!==null){const wanted=Math.max(-.75,Math.min(.75,(center-cameraCenterRest)*6.5));rally.setPlayerX(rally.snapshot().player.x+(wanted-rally.snapshot().player.x)*.25);}
  $('tracking-status').textContent=unclear?'ADJUST POSITION':hand?(gesture==='punches'?'BOTH HANDS READY':'HAND DETECTED'):(gesture==='punches'?'SHOW BOTH HANDS':'SHOW YOUR HAND');
  if($('setup-dialog').open){
    for(let i=0;i<2;i++){const delta=hand&&learnedPoses[0]?hand.values[i]-learnedPoses[0][i]:0;$('setup-meter-'+i).style.setProperty('--movement',Math.min(1,Math.max(0,delta/25)));$('setup-finger-'+i).textContent=unclear?'unclear':!hand?'not visible':!learnedPoses[0]?'set rest first':delta>8?(gesture==='punches'?'moving up':'extending'):delta < -8?(gesture==='punches'?'lowering':'curling more'):'rest';}
    if(unclear)setCameraMessage(unclear+(gesture==='punches'?'. Keep each hand on its own side.':'. Turn your palm a little toward the camera.'));
    else if(viewWasUnclear)setCameraMessage(gesture==='punches'?'Keep both relaxed hands low and apart. Click Set, then hold them still.':['Keep both fingers comfortably curled, then set this rest.',autoFoot?'Extend either finger comfortably, hold it, then set it.':'Straighten only the INDEX a little, hold it, then set it.','Keep index curled. Straighten only the MIDDLE a little, hold it, then set it.','Ready. Extend one finger at a time; curl it back to reset.'][Math.max(0,calibration)]);
    if(autoFoot){const amount=hand&&learnedPoses[0]?Math.max(...hand.values.map((v,i)=>v-learnedPoses[0][i])):0;$('setup-meter-0').style.setProperty('--movement',Math.min(1,Math.max(0,amount/(camera.calibration?.range??25))));$('setup-finger-0').textContent=unclear?'unclear':!hand?'not visible':!learnedPoses[0]?'set rest first':amount>8?'extension seen':'rest';}
    viewWasUnclear=!!unclear;
  }
  const ready=camera.triggers.armed;
  $('finger-state').textContent=unclear?(gesture==='punches'?'Keep hands apart':'Separate fingertips'):!hand?'Hand out of view':!camera.calibration?'Learning your rest':ready?(gesture==='punches'?'Ready to punch':'Ready to extend'):(gesture==='punches'?'Lower hands to reset':'Curl fingers to reset');
  for(let i=0;i<2;i++){
    const movement=Math.min(1,Math.max(0,progress[i]??0));
    $('input-meter-'+i).style.setProperty('--movement',movement);
    const meter=$('live-finger-'+i);meter.style.setProperty('--movement',movement);meter.classList.toggle('lifted',movement>=camera.sensitivity/100&&(gesture==='punches'||i===side));meter.querySelector('small').textContent=unclear?'unclear':!hand?'out of view':movement>=camera.sensitivity/100&&(gesture==='punches'||i===side)?(gesture==='punches'?'UP':'EXTENDED'):ready?'ready':'relax';
    $(i===0?'left-kick':'right-kick').classList.toggle('selected-foot',source==='camera'&&!autoFoot&&(gesture==='punches'||i===side)&&movement>=camera.sensitivity/100);
  }
  if(autoFoot)$('input-meter-0').style.setProperty('--movement',Math.min(1,Math.max(0,...progress.map(p=>p??0))));
  if(!$('setup-dialog').open||!collectingRest)return;
  if(!hand||unclear){calibrationSamples=[];calibrationStarted=0;if(!hand)setCameraMessage(gesture==='punches'?'Bring both hands into view, then hold them at rest.':'Bring your hand into view, then hold the position.');return;}
  if(!calibrationStarted)calibrationStarted=performance.now();calibrationSamples.push(hand.values);
  const first=calibrationSamples[0];
  if(hand.values.some((v,i)=>Math.abs(v-first[i])>8)){calibrationSamples=[hand.values];calibrationStarted=performance.now();}
  if(performance.now()-calibrationStarted<450||calibrationSamples.length<5){setCameraMessage('Hold that small movement for a moment…');return;}
  const captured=[0,1].map(i=>calibrationSamples.reduce((sum,p)=>sum+p[i],0)/calibrationSamples.length);
  if(calibration===0&&center!==null)cameraCenterRest=center;
  const previousPoses=learnedPoses;learnedPoses=captureCalibrationPose(learnedPoses,calibration,captured);
  collectingRest=false;calibrationSamples=[];calibrationStarted=0;$('camera-action').disabled=false;
  if(gesture==='punches'){const learned=learnPunchRest(hand,captured);if(learned.error){learnedPoses=previousPoses;$('camera-action').textContent='Retry resting hands →';setCameraMessage(learned.error);return;}finishCalibration(learned);}
  else if(restOnlyCalibration){const learned=rebaseRest(restCalibrationBackup,captured,camera.sensitivity/100);if(learned.error){learnedPoses=previousPoses;$('camera-action').textContent='Retry resting position →';setCameraMessage(learned.error);return;}finishCalibration(learned);}
  else if(calibration===0){calibration=1;$('camera-action').textContent=autoFoot?'Set this extension →':'Set index extension →';setCameraMessage(autoFoot?'Extend either finger a little. Both may move together. Hold, then set this extension.':'Straighten only your INDEX a little. Keep the middle curled. Hold, then set this extension.');}
  else if(calibration===1&&autoFoot){const learned=learnSingleMove(learnedPoses[0],learnedPoses[1]);if(learned.error){learnedPoses=previousPoses;$('camera-action').textContent='Retry this position →';setCameraMessage(learned.error);updateCalibration();return;}finishCalibration(learned);}
  else if(calibration===1){
    const error=validateExtension(learnedPoses[0],learnedPoses[1],0);if(error){learnedPoses=previousPoses;$('camera-action').textContent='Retry index extension →';setCameraMessage(error);updateCalibration();return;}
    calibration=2;$('camera-action').textContent='Set middle extension →';setCameraMessage('Curl the index back to rest. Straighten only your MIDDLE a little, hold, then set this extension.');
  }else if(calibration===2){
    const learned=learnBends(...learnedPoses);
    if(learned.error){learnedPoses=previousPoses;$('camera-action').textContent='Retry this position →';setCameraMessage(learned.error);updateCalibration();return;}
    finishCalibration(learned);
  }
  updateCalibration();
}
function onHandMove(foot,capturedAt){
  if($('setup-dialog').open)return;
  if((phase==='playing'||phase==='practice')&&source==='camera'){
    if(autoFoot){foot=phase==='practice'?(practiceHits[0]+practiceHits[1])%2:gameType==='rally'?(rally?.snapshot().target?.foot??0):nextFoot(run.map.notes,evaluateRun(run,events,Math.max(0,music.timeAt(capturedAt))).judgements);if(foot===null)return;}
    kick(foot,capturedAt);
  }
}
function openCameraSetup(resuming=false,resetRest=false){
  stopTrackPreview();needRecalibration=resuming;canStartCamera=false;collectingRest=false;calibration=-1;learnedPoses=[];
  restOnlyCalibration=resetRest&&camera.ready&&!!camera.calibration;restCalibrationBackup=restOnlyCalibration?camera.calibration:null;restCenterBackup=cameraCenterRest;
  if(!restOnlyCalibration){camera.stop();cameraState='off';}
  camera.gesture=gesture;camera.autoFoot=autoFoot;viewWasUnclear=false;configureSetupCopy();updateCalibration();
  for(let i=0;i<2;i++){$('setup-meter-'+i).style.setProperty('--movement',0);$('setup-finger-'+i).textContent='set rest first';}
  $('setup-camera-dock').append($('camera-box'));$('camera-placeholder').hidden=restOnlyCalibration;$('tracking-status').textContent=restOnlyCalibration?'SHOW YOUR HAND':'CAMERA OFF';
  $('camera-action').disabled=false;$('camera-action').textContent='Enable camera ↗';setCameraMessage('Your camera stays on your device. Nothing is recorded or uploaded.');
  if(restOnlyCalibration)setCalibrationStep(0);
  $('setup-dialog').showModal();
}
function closeSetup(){
  $('setup-dialog').close();
  if(restOnlyCalibration&&restCalibrationBackup&&camera.ready){camera.calibration=restCalibrationBackup;cameraCenterRest=restCenterBackup;camera.triggers.reset();needRecalibration=false;$('court-camera-dock').append($('camera-box'));$('pause-dialog').showModal();$('resume').textContent='Resume →';return;}
  camera.stop();cameraState='off';
  if(needRecalibration){needRecalibration=false;$('pause-dialog').showModal();$('resume').textContent='Reconnect camera →';}
}
async function startRound(nextSource=source,practice=false,unlockedMusic=null){
  if(phase==='starting')return;readyGate.reset();resumeCountdownAt=null;waitingIntent='new';
  stopTrackPreview();const thisRound=++roundId;
  // Unlock audio from the Start click; the later hand-ready gate only schedules it.
  const nextMusic=practice?null:(unlockedMusic??new Groove(track));nextMusic?.mute(muted);const audioReady=nextMusic?.resume();
  phase='starting';
  if(music){const previousMusic=music;music=null;await previousMusic.close();}
  if(thisRound!==roundId){nextMusic?.close();return;}
  music=nextMusic;await audioReady;
  if(thisRound!==roundId)return;
  source=nextSource;if(source!=='feet')resetFeet();gameType=rallyUI.getMode();rally=null;rallyEvent=0;moveAxis=0;lastMoveTime=null;rallyUI.setActive(false);$('strafe-controls').hidden=true;$('ball').style.opacity=1;$('ball-shadow').style.opacity=1;
  pausedPhase=practice?'practice':'playing';
  if(source!=='camera'){camera.stop();cameraState='off';$('setup-camera-dock').append($('camera-box'));}
  else $('court-camera-dock').append($('camera-box'));
  for(const d of document.querySelectorAll('dialog[open]'))d.close();
  document.body.classList.add('playing');$('home-controls').hidden=true;$('playing-controls').hidden=false;
  $('hud').hidden=false;$('idle-lane').hidden=!practice;$('active-lane').hidden=practice;$('ball').hidden=practice;$('ball-shadow').hidden=practice;
  $('play-heading').textContent=practice?'Practice.':'Keep it up.';
  $('court-camera-dock').classList.toggle('two-hands',gesture==='punches');
  $('court-state').textContent=practice?'FREE PRACTICE':source==='camera'?(gesture==='punches'?'TWO-HAND MODE':autoFoot?'AUTO FOOT':'FINGER MODE'):'KEYBOARD MODE';
  $('input-live').classList.toggle('auto-foot-input',autoFoot);$('input-live').querySelector('b').textContent=gesture==='punches'?'LEFT HAND':autoFoot?'EXTEND TO KICK':'INDEX · LEFT';$('input-live').querySelector('.right b').textContent=gesture==='punches'?'RIGHT HAND':'MIDDLE · RIGHT';
  if(source==='feet')$('court-state').textContent='FEET';
  $('practice-start').textContent='Start '+durationSeconds+'-second round →';
  $('practice-start').hidden=!practice;$('pause').hidden=practice;$('recalibrate').hidden=source!=='camera';$('reset-rest').hidden=source!=='camera';
  $('score-label').textContent=practice?'MOVES DETECTED':'SCORE';$('time-label').textContent=practice?'NO TIMER':'TIME LEFT';
  $('play-instructions').textContent=source==='camera'&&gesture==='punches'?'Short upward punch = kick that side. Lower your hand to reset.':source==='camera'&&autoFoot?'Extend either finger to kick. Curl back to reset. Auto foot chooses the leg.':practice?'Extend index for left, middle for right. Curl back to reset.':source==='camera'?'Index = left. Middle = right. Extend on “KICK NOW”.':'Press A or L on “KICK NOW”.';
  if(source==='feet')$('play-instructions').textContent='Lift the foot shown when the cue lights up. Set it down to reset.';
  $('play-sensitivity').hidden=source!=='camera';$('input-live').hidden=source!=='camera';$('last-result').textContent=practice?(gesture==='punches'?'Each upward punch = one kick':'Each finger extension = one kick'):'Waiting for your first kick';$('last-result').className='last-result';$('impact').hidden=true;$('ball-cue').hidden=false;
  for(let i=0;i<2;i++){$('target-'+i).hidden=false;$('target-'+i).querySelector('span').textContent=source!=='keyboard'?(i===0?'L':'R'):i===0?'A':'L';$('live-finger-'+i).hidden=source!=='camera'||autoFoot;}
  $('left-key').textContent=source!=='keyboard'?'L':'A';$('right-key').textContent=source!=='keyboard'?'R':'L';
  $('left-kick').disabled=source!=='keyboard';$('right-kick').disabled=source!=='keyboard';
  $('left-kick').setAttribute('aria-label',source!=='keyboard'?'Selected left foot':'Kick left foot (A)');$('right-kick').setAttribute('aria-label',source!=='keyboard'?'Selected right foot':'Kick right foot (L)');
  $('mode-label').textContent=track.title+' · '+track.bpm+' BPM · '+DIFFICULTIES.find(d=>d.id===mode).name+' · '+chosenBall.name+' · '+durationSeconds+'s'+(source==='camera'?(gesture==='punches'?' · Two hands':autoFoot?' · Auto foot':' · Fingers'):'');
  events=[];sequence=0;seenJudgements=new Map();lastKick=[-Infinity,-Infinity];feedbackUntil=0;
  $('feedback').replaceChildren();$('feedback').classList.remove('show');
  lastDisplayedScore=-1;lastDisplayedCombo=-1;lastDisplayedSecond=-1;
  run=createRun(crypto.randomUUID(),makeChart(mode,track,durationSeconds),rulesFor(source==='feet'?'camera':source,chosenBall,mode));result=evaluateRun(run,[],0);
  $('lane').style.setProperty('--hit-window',(run.rules.greatMs/3000*86)+'%');
  $('notes').replaceChildren();noteEls=run.map.notes.map(note=>{const el=document.createElement('div');el.className='note'+(note.action==='RIGHT_SOLE'?' right':'');el.textContent=note.action==='LEFT_SOLE'?(source!=='keyboard'?'L':'A'):(source!=='keyboard'?'R':'L');$('notes').append(el);return el;});
  $('score').textContent='0';$('combo').textContent='0';$('time').textContent=durationSeconds;
  setPose(0,0);pendingKick=null;camera.triggers.reset();needRecalibration=false;
  if(gameType==='rally')$('practice-start').textContent='Start match →';
  if(practice){music=null;phase='practice';practiceHits=[0,0];$('score').textContent='0';$('combo').textContent='0';$('time').textContent='∞';$('ball-cue').hidden=true;$('count-in').hidden=true;$('idle-lane').children[1].textContent=gesture==='punches'?'PUNCH UP → KICK · LOWER → RESET':autoFoot?'EXTEND → KICK · CURL → RESET':'INDEX = LEFT · MIDDLE = RIGHT';$('idle-lane').children[2].textContent='PRACTICE';setPose(0,0);return;}
  if(gameType==='rally'){loadRallyAtlas();rally=new RallyMatch({difficulty:mode,ball:chosenBall,winningScore:5,seed:1});rallyUI.setActive(true);setPose(0,0);$('strafe-controls').hidden=false;$('hud').hidden=true;$('active-lane').hidden=true;$('idle-lane').hidden=false;$('idle-lane').children[1].textContent='RETURN OVER THE NET';$('idle-lane').children[2].textContent='FIRST TO 5';$('play-heading').textContent='Win the rally.';$('play-instructions').textContent=source==='camera'?(gesture==='punches'?'Shift both hands sideways to move. Punch on “KICK NOW” to return.':autoFoot?'Shift your hand sideways to move. Extend on “KICK NOW”; Auto foot chooses the leg.':'Shift your hand sideways to move. Extend the matching finger on “KICK NOW”.'):'← / → to move. A / L or tap to kick on “KICK NOW”. Hold a direction to aim.';$('mode-label').textContent='VS COMPUTER · FIRST TO 5 · '+chosenBall.name;}
  if(gameType==='rally' && source==='feet'){
    $('strafe-controls').hidden=true;
    $('play-instructions').textContent='Step a little left or right to reach the virtual ball. Lift the indicated foot on “KICK NOW” to return it.';
  }
  if(source==='camera'){phase='waiting';$('pause').hidden=true;return;}
  await beginTimedRound(thisRound);
}
async function beginTimedRound(thisRound){
  phase='starting';
  try{await music.start(gameType==='rally'?180000:run.map.durationMs,gameType==='rally');if(thisRound!==roundId)return;phase='playing';$('pause').hidden=false;updatePlayingBadge();if(document.hidden)await pauseGame('The tab was hidden, so the game is paused.',source==='camera');$('court-shell')?.scrollIntoView({block:'nearest'});}
  catch{if(thisRound!==roundId)return;phase='paused';$('pause-title').textContent='Track unavailable.';$('pause-copy').textContent='Resume to retry, or exit and choose another track.';$('pause-dialog').showModal();}
}
function updatePlayingBadge(){$('court-state').textContent=gameType==='rally'?'VS COMPUTER':source==='keyboard'?'KEYBOARD MODE':source==='feet'?'FOOT CONTROLS':gesture==='punches'?'TWO-HAND MODE':autoFoot?'AUTO FOOT':'FINGER MODE';}
function kick(finger,capturedAt=performance.now(),bufferedTime=null){
  if(phase!=='practice'&&(phase!=='playing'||!music))return;
  const now=performance.now();if(bufferedTime===null&&now-lastKick[finger]<180)return;lastKick[finger]=now;
  const time=phase==='playing'?(bufferedTime??music.timeAt(capturedAt)):0;
  if(phase==='playing'&&gameType==='rally'){
    if(time<0)return;setPose(finger===0?2:1,370);const response=rally.kick(finger,time,source==='feet'?feetAim:moveAxis);
    const pad=$(finger===0?'left-kick':'right-kick');pad.classList.add('pressed');setTimeout(()=>pad.classList.remove('pressed'),120);
    if(!response.accepted){const message=response.reason==='out-of-reach'?'Move toward the ball!':response.reason==='wrong-foot'?'Other foot!':response.reason==='too-early'?'A little early':'Wait for the return';$('last-result').textContent=message;$('last-result').className='last-result miss';flash('Kick detected',message,true);}
    renderRally(Math.max(0,music.now()));return;
  }
  if(phase==='playing'&&source!=='keyboard'&&mode==='easy'&&bufferedTime===null){const due=bufferedKickTime(run.map.notes,result.judgements,finger,time,run.rules);if(due!==null){pendingKick={finger,capturedAt,due};$('last-result').textContent='Early move caught · kick queued';return;}}
  setPose(finger===0?2:1,370);
  const pad=$(finger===0?'left-kick':'right-kick');pad.classList.add('pressed');setTimeout(()=>pad.classList.remove('pressed'),120);
  if(phase==='practice'){practiceHits[finger]++;$('score').textContent=practiceHits[0]+practiceHits[1];flash(finger===0?'Left kick!':'Right kick!',gesture==='punches'?'PUNCH DETECTED':'EXTENSION DETECTED');$('last-result').textContent=(finger===0?'Left':'Right')+' kick detected · '+(practiceHits[0]+practiceHits[1])+' total';return;}
  if(time<0 || time>=run.map.durationMs)return;
  events.push({event:{schemaVersion:1,sessionId:run.sessionId,sequence:sequence++,action:finger===0?'LEFT_SOLE':'RIGHT_SOLE',eventTime:capturedAt,confidence:1,source:source!=='keyboard'?'cv':'manual'},gameTimeMs:time});
  // Scoring always comes from the original deterministic engine.
  reconcile(music.now());
  if(!result.judgements.some(j=>j.sequence===sequence-1)){flash('Kick detected','WAIT FOR THE BALL',true);$('last-result').textContent='Kick detected · outside the timing window';$('last-result').className='last-result miss';}
}
function reconcile(time){
  result=evaluateRun(run,events,time);
  for(const judgement of result.judgements){
    const signature=judgement.judgement+':'+judgement.sequence;
    if(seenJudgements.get(judgement.noteId)===signature)continue;seenJudgements.set(judgement.noteId,signature);
    if(judgement.judgement==='MISS'){
      const detail=judgement.reason==='wrong-action'?'WRONG FOOT':judgement.reason==='timeout'?'NO KICK IN TIME':judgement.deltaMs<0?'TOO EARLY':'TOO LATE';
      flash('Missed',detail,true);$('last-result').textContent='MISS · '+detail.toLowerCase()+' · new ball coming';$('last-result').className='last-result miss';music.miss();setPose(5,420);
    }else{
      flash(judgement.judgement==='PERFECT'?'Perfect hit!':'Ball hit!',judgement.judgement==='PERFECT'?'+1,000 · RIGHT ON TIME':'+600 · '+(judgement.deltaMs<0?'A LITTLE EARLY':'A LITTLE LATE'));$('last-result').textContent=judgement.judgement+' · BALL HIT · +'+(judgement.judgement==='PERFECT'?'1,000':'600');$('last-result').className='last-result hit';music.hit(judgement.judgement==='PERFECT',chosenBall);$('ball').classList.add('good-kick');setTimeout(()=>$('ball').classList.remove('good-kick'),220);
      if(result.combo>0 && result.combo%10===0){setPose(3,550);flash('On a roll!',`${result.combo} KICKS IN A ROW`);}
    }
    const note=run.map.notes.find(n=>n.id===judgement.noteId),side=note.action==='LEFT_SOLE'?0:1;
    $('impact').style.left=($('court').clientWidth/2+(side===0?-1:1)*$('player').clientWidth*.19)+'px';$('impact').dataset.kind=judgement.judgement==='MISS'?'miss':'hit';$('impact').hidden=false;impactUntil=performance.now()+450;
  }
  if(result.score!==lastDisplayedScore){$('score').textContent=result.score.toLocaleString();lastDisplayedScore=result.score;}
  if(result.combo!==lastDisplayedCombo){$('combo').textContent=result.combo;lastDisplayedCombo=result.combo;}
}
async function pauseGame(message='Your score and the music are paused.',reconnect=false){
  if(!['playing','practice','waiting'].includes(phase))return;pausedPhase=phase==='practice'?'practice':'playing';phase='paused';moveAxis=0;lastMoveTime=null;if(source==='feet')feet.camera.disarm();await music?.pause();
  $('count-in').hidden=true;$('pause-title').textContent=reconnect?'Let’s find your hand.':'Paused.';$('pause-copy').textContent=message;
  needRecalibration=reconnect;$('resume').textContent=reconnect?'Reconnect camera →':'Resume →';
  $('pause-dialog').showModal();
}
async function resumeGame(){
  if(source==='feet'){
    if(!feet.camera.ready||!feet.camera.calibrated||performance.now()-lastFeetFrame>650){
      $('pause-dialog').close();showFeetSetup(true);return;
    }
    $('pause-dialog').close();feet.camera.disarm();lastFeetFrame=performance.now();feetAim=0;
    if(!music||!Number.isFinite(music.origin)){await startRound('feet');return;}
    await music.resume();phase='playing';return;
  }
  if(source==='camera' && (!camera.ready || needRecalibration)){$('pause-dialog').close();openCameraSetup(true);return;}
  if(pausedPhase==='practice'){camera.triggers.reset();$('pause-dialog').close();phase='practice';return;}
  if(!music || !Number.isFinite(music.origin)){await startRound(source);return;}
  camera.triggers.reset();$('pause-dialog').close();
  if(source==='camera'){waitingIntent='resume';resumeCountdownAt=null;readyGate.reset();phase='waiting';$('pause').hidden=true;return;}
  await music.resume();phase='playing';
}
async function endRound(){
  if(phase!=='playing')return;phase='results';if(source==='feet')resetFeet();result=evaluateRun(run,events,run.map.durationMs);await music.close();camera.stop();cameraState='off';
  $('count-in').hidden=true;$('feedback').classList.remove('show');$('court-state').textContent='FULL-TIME';$('time').textContent='0';
  $('final-score').nextElementSibling.textContent='POINTS';$('final-perfect').nextElementSibling.textContent='PERFECT';$('final-combo').nextElementSibling.textContent='BEST STREAK';$('final-accuracy').nextElementSibling.textContent='HIT RATE';
  $('final-score').textContent=result.score.toLocaleString();$('final-perfect').textContent=result.counts.PERFECT;$('final-combo').textContent=result.maxCombo;
  const hits=result.counts.PERFECT+result.counts.GREAT,accuracy=Math.round(100*hits/run.map.notes.length);$('final-accuracy').textContent=accuracy+'%';
  $('result-title').textContent='Round complete';
  const reward=progress.recordSong(track.id,100*hits/run.map.notes.length);applyEquipment();
  $('result-subtitle').textContent=reward.earned?'Unlocked '+COURTS.find(c=>c.id===reward.unlockedCourtId).name+'!':hits?hits+' of '+run.map.notes.length+' kicks on time.':'Lift as the cue lights up. Try Easy for more time to react.';
  const key=bestScoreKey(track.id,source==='camera'?(gesture==='punches'?'camera-punches':autoFoot?'camera-auto':'camera'):source,mode,chosenBall.id,durationSeconds);let previous=0,saved=true;
  leaderboard.recordRun({key,label:[track.title,source==='camera'?(gesture==='punches'?'Two hands':autoFoot?'Auto foot':'Fingers'):source==='feet'?'Feet':'Keyboard',mode,chosenBall.name,durationSeconds+'s'].join(' · '),score:result.score,combo:result.maxCombo,accuracy});
  try{previous=Number(localStorage.getItem(key))||0;localStorage.setItem(key,String(Math.max(previous,result.score)));}catch{saved=false;}
  $('personal-best').textContent=saved?(result.score>previous?'✳ NEW PERSONAL BEST · ': 'PERSONAL BEST · ')+Math.max(previous,result.score).toLocaleString()+` · ${source==='camera'?'HANDS':source==='feet'?'FEET':'KEYBOARD'} / ${mode.toUpperCase()} / ${chosenBall.name.toUpperCase()} / ${durationSeconds}s${source==='camera'?(gesture==='punches'?' / TWO HANDS':autoFoot?' / AUTO FOOT':' / FINGERS'):''}`:'Personal best could not be saved in this browser.';
  setPose(hits?3:5,600000);$('result-dialog').showModal();
}
async function goHome(){
  roundId++;phase='home';resetFeet();rallyUI.setActive(false);rally=null;moveAxis=0;lastMoveTime=null;$('strafe-controls').hidden=true;homeSince=performance.now();camera.stop();cameraState='off';if(music)await music.close();music=null;
  for(const d of document.querySelectorAll('dialog[open]'))d.close();document.body.classList.remove('playing');
  $('setup-camera-dock').append($('camera-box'));$('home-controls').hidden=false;$('playing-controls').hidden=true;$('hud').hidden=true;
  $('idle-lane').hidden=false;$('active-lane').hidden=true;$('count-in').hidden=true;$('feedback').classList.remove('show');
  $('feedback').replaceChildren();$('ball').hidden=false;$('ball-shadow').hidden=false;$('ball').style.opacity=1;$('ball-shadow').style.opacity=1;$('ball-shadow').style.top='';$('ball-shadow').style.bottom='';$('ball').classList.remove('missed-ball');$('practice-start').hidden=true;$('idle-lane').children[1].textContent=track.title;$('idle-lane').children[2].textContent=track.bpm+' BPM';
  $('court-state').textContent='READY';needRecalibration=false;setPose(0,0);
  for(const id of ['ball-cue','target-0','target-1','live-finger-0','live-finger-1','input-live','impact'])$(id).hidden=true;
}
function render(now){
  if(pose>0&&pose<6&&now>poseUntil)setPose(0,0);
  if(now>impactUntil)$('impact').hidden=true;
  if(now>feedbackUntil)$('feedback').classList.remove('show');
  $('count-in').classList.toggle('waiting',phase==='waiting'&&resumeCountdownAt===null);
  const hideRound=phase==='waiting'||phase==='starting'||phase==='practice';
  $('ball').hidden=hideRound;$('ball-shadow').hidden=hideRound;$('notes').hidden=hideRound;
  if(hideRound)$('ball-cue').hidden=true;
  if(phase==='waiting'){
    const ready=readyGate.update(now,camera.ready&&now-camera.lastSeen<500,gesture==='punches'?camera.triggers.armed:camera.triggers.atRest);
    $('court-state').textContent='GET READY';$('count-in').hidden=false;$('count-in').replaceChildren(document.createTextNode(gesture==='punches'?'Both hands ready?':'Hand ready?'));
    const hint=document.createElement('small');hint.textContent=gesture==='punches'?'REST BOTH HANDS IN VIEW':'RETURN YOUR HAND TO REST';$('count-in').append(hint);
    if(!ready)resumeCountdownAt=null;
    else if(waitingIntent==='new')beginTimedRound(roundId);
    else{resumeCountdownAt??=now;const left=3-Math.floor((now-resumeCountdownAt)/1000);$('count-in').replaceChildren(document.createTextNode(String(Math.max(1,left))));if(left<=0){phase='starting';const currentRound=roundId;music.resume().then(()=>{if(currentRound===roundId&&phase==='starting'){phase='playing';$('pause').hidden=false;updatePlayingBadge();}});}}
  }else if(phase==='playing' && music){
    const time=music.now();
    if(source==='feet' && time>0 && (now-lastFeetFrame>1200 || !feet.camera.ready)){
      void pauseGame('Step back until both feet are in view, then resume.');requestAnimationFrame(render);return;
    }
    if(gameType==='rally'){
      $('count-in').hidden=time>=0;if(time<0)$('count-in').innerHTML=`${Math.min(4,Math.ceil(-time/(60000/track.bpm)))}<small>GET READY</small>`;
      renderRally(Math.max(0,time));
      if(source==='camera'&&time>0&&now-camera.lastSeen>1400)pauseGame(gesture==='punches'?'Bring both hands back into view, then resume.':'Bring your hand back into view, then resume.');
      requestAnimationFrame(render);return;
    }if(pendingKick&&time>=pendingKick.due){const queued=pendingKick;pendingKick=null;kick(queued.finger,queued.capturedAt,queued.due);}reconcile(Math.max(0,time));
    const second=Math.max(0,Math.ceil((run.map.durationMs-Math.max(0,time))/1000));if(second!==lastDisplayedSecond){$('time').textContent=second;lastDisplayedSecond=second;}
    $('count-in').hidden=time>=0;
    if(time<0){const count=Math.min(4,Math.ceil(-time/(60000/track.bpm)));$('count-in').innerHTML=`${count}<small>GET READY</small>`;}
    for(let i=0;i<noteEls.length;i++){const note=run.map.notes[i],x=14+(note.timeMs-time)/3000*86;noteEls[i].style.left=x+'%';noteEls[i].hidden=x<-8||x>108||seenJudgements.has(note.id);}
    if(source==='camera' && time>0 && now-camera.lastSeen>1400)pauseGame(gesture==='punches'?'Bring both hands back into view, then press Resume.':'Tracking is unclear. Keep your hand visible, then resume.');
    if(time>=run.map.durationMs)endRound();
    drawBall(time);
  }else if(phase==='practice'){
    positionPlayer();const spread=$('player').clientWidth*.19;for(let i=0;i<2;i++){const target=$('target-'+i);target.style.left=($('court').clientWidth/2+(i===0?-spread:spread))+'px';target.classList.toggle('up-next',pose===(i===0?2:1));target.classList.remove('kick-now');}
  }else if(phase==='home' || phase==='starting'){
    const idlePose=reducedMotion||!idleAtlasReady||phase!=='home'?0:idlePoseAt(now-homeSince);
    if(pose!==idlePose)setPose(idlePose,0);
    positionPlayer();const breath=reducedMotion?1:1+Math.sin(now/1100)*.003,lean=reducedMotion?0:Math.sin(now/2700)*.28;$('player').style.transform+=` scaleY(${breath}) rotate(${lean}deg)`;
    const court=$('court'),x=court.clientWidth/2+$('player').clientWidth*.38;
    $('ball').style.left=(x-$('ball').clientWidth/2)+'px';$('ball').style.top=(court.clientHeight-57-$('ball').clientWidth)+'px';$('ball').style.transform='rotate(12deg)';
    $('ball-shadow').style.left=(x-30)+'px';$('ball-shadow').style.transform=`scale(${chosenBall.size/72})`;
  }
  requestAnimationFrame(render);
}
function renderRally(time){
  const dt=lastMoveTime===null?0:Math.min(80,Math.max(0,time-lastMoveTime));lastMoveTime=time;if(source!=='feet'&&moveAxis)rally.setPlayerX(rally.snapshot().player.x+moveAxis*dt/1000*1.35);
  const snapshot=rally.update(time);rallyUI.render(snapshot);positionPlayer();
  const ball=$('ball'),point=rallyUI.project(snapshot.ball),size=ball.clientWidth;
  ball.style.left=(point.x-size/2)+'px';ball.style.top=(point.y-size)+'px';ball.style.transform=`scale(${point.scale}) rotate(${time/10*chosenBall.spin}deg)`;ball.style.opacity=snapshot.phase==='finished'?0:1;ball.classList.toggle('missed-ball',snapshot.phase.endsWith('miss'));
  $('ball-shadow').style.left=(point.x-30)+'px';$('ball-shadow').style.top=(point.groundY-5)+'px';$('ball-shadow').style.bottom='auto';$('ball-shadow').style.transform=`scale(${point.scale*.7})`;
  const cue=$('ball-cue'),target=snapshot.target;cue.hidden=!target;cue.textContent=target&&!target.inReach?(target.x<snapshot.player.x?'← MOVE LEFT':'MOVE RIGHT →'):target?.canHit?'KICK NOW!':target?.foot===0?'← LEFT FOOT':'RIGHT FOOT →';cue.style.left=point.x+'px';cue.style.top=Math.max(150,point.y-size-28)+'px';cue.classList.toggle('teal',target?.foot===1);
  for(let i=0;i<2;i++){const p=rallyUI.project({x:snapshot.player.x+(i===0?-.32:.32),z:.12,height:0}),el=$('target-'+i);el.style.left=p.x+'px';el.classList.toggle('up-next',target?.foot===i);el.classList.toggle('kick-now',target?.foot===i&&target.canHit);}
  if(snapshot.lastEvent&&snapshot.lastEvent.serial!==rallyEvent){const e=snapshot.lastEvent;rallyEvent=e.serial;
    if(e.type==='hit'&&e.side===0){flash('Returned!',e.quality==='perfect'?'CLEAN CONTACT':'OVER THE NET');$('last-result').textContent='BALL HIT · returned over the net';$('last-result').className='last-result hit';music.hit(e.quality==='perfect',chosenBall);}
    else if(e.type==='hit'){music.hit(false,chosenBall);$('last-result').textContent='Computer returned · get ready';}
    else if(e.type==='miss'){flash(e.side===0?'Missed':'Your point!',e.side===0?'COMPUTER POINT':'COMPUTER MISSED',e.side===0);$('last-result').textContent=snapshot.message;$('last-result').className='last-result '+(e.side===0?'miss':'hit');music.miss();}
  }
  if(snapshot.winner!==null&&phase==='playing')finishRally(snapshot);
}
async function finishRally(snapshot){
  phase='results';if(source==='feet')resetFeet();await music.close();camera.stop();cameraState='off';$('count-in').hidden=true;$('court-state').textContent='FULL-TIME';$('result-title').textContent=snapshot.winner===0?'You won!':'Rematch?';$('result-subtitle').textContent=`You ${snapshot.score[0]} — ${snapshot.score[1]} Computer`;$('final-score').textContent=snapshot.score[0];$('final-score').nextElementSibling.textContent='YOUR POINTS';$('final-perfect').textContent=snapshot.score[1];$('final-perfect').nextElementSibling.textContent='COMPUTER';$('final-combo').textContent=snapshot.longestRally;$('final-combo').nextElementSibling.textContent='BEST RALLY';$('final-accuracy').textContent=snapshot.winner===0?'WIN':'LOSS';$('final-accuracy').nextElementSibling.textContent='RESULT';$('personal-best').textContent='ARCADE FOOTBALL TENNIS · FIRST TO 5';setPose(snapshot.winner===0?3:5,600000);$('result-dialog').showModal();
}
function drawBall(time){
  positionPlayer();
  const flight=ballFlight(run.map.notes,result.judgements,time,run.rules.missMs,chosenBall);
  const court=$('court'),w=court.clientWidth,h=court.clientHeight,ball=$('ball'),size=ball.clientWidth,spread=$('player').clientWidth*.19;
  const safeTop=parseFloat(getComputedStyle(court).getPropertyValue('--stage-safe-top'))||150;
  const floorY=h-37-size,heightScale=Math.min(h,Math.max(20,floorY-safeTop-34)/.75);
  const footX=i=>w/2+(i===0?-spread:spread),x=footX(0)+spread*2*flight.x-size/2,y=Math.max(safeTop+34,floorY-flight.height*heightScale);
  ball.style.left=x+'px';ball.style.top=y+'px';ball.style.opacity=flight.opacity;ball.style.transform=`rotate(${time/9*chosenBall.spin}deg)`;
  ball.classList.toggle('teal-ball',flight.side===1);ball.classList.toggle('missed-ball',flight.state==='miss');
  $('ball-shadow').style.left=(x+size/2-30)+'px';$('ball-shadow').style.transform=`scale(${Math.max(.2,.9-flight.height)*chosenBall.size/58})`;$('ball-shadow').style.opacity=flight.opacity;
  const cue=$('ball-cue'),until=flight.target?flight.target.timeMs-time:Infinity,near=Math.abs(until)<=run.rules.greatMs;
  cue.hidden=flight.state==='finished';cue.style.left=(x+size/2)+'px';cue.style.top=Math.min(h-70,y-29)+'px';cue.classList.toggle('teal',flight.side===1);cue.classList.toggle('cue-miss',flight.state==='miss');
  cue.textContent=flight.state==='miss'?'MISSED ↓':near?'KICK NOW!':flight.state==='feed'&&flight.height>.35?'NEW BALL ↓':(flight.side===0?'← LEFT FOOT':'RIGHT FOOT →');
  for(let i=0;i<2;i++){const target=$('target-'+i);target.style.left=footX(i)+'px';target.classList.toggle('up-next',!!flight.target&&i===flight.side);target.classList.toggle('kick-now',i===flight.side&&near);}
}

for(const button of document.querySelectorAll('[data-mode]'))button.addEventListener('click',()=>{mode=button.dataset.mode;$('difficulty-hint').textContent=DIFFICULTIES.find(d=>d.id===mode).hint;for(const b of document.querySelectorAll('[data-mode]')){const active=b===button;b.classList.toggle('selected',active);b.setAttribute('aria-pressed',String(active));}});
$('webcam').addEventListener('click',()=>openCameraSetup());$('keyboard').addEventListener('click',()=>startRound('keyboard'));
$('camera-action').addEventListener('click',async()=>{
  if(canStartCamera){
    $('setup-dialog').close();
    if(needRecalibration){needRecalibration=false;$('court-camera-dock').append($('camera-box'));await resumeGame();}
    else await startRound('camera',true);
  }else if(camera.ready && calibration>=0 && calibration<3){
    collectingRest=true;calibrationStarted=0;calibrationSamples=[];$('camera-action').disabled=true;$('camera-action').textContent='Learning this position…';
  }else await camera.start();
});
$('practice-start').addEventListener('click',()=>startRound('camera'));
$('reset-rest').addEventListener('click',async()=>{await pauseGame('Reset your resting position.',true);$('pause-dialog').close();openCameraSetup(true,true);});
for(let i=0;i<3;i++)$('step-'+i).addEventListener('click',()=>setCalibrationStep(i));
$('calibration-back').addEventListener('click',()=>setCalibrationStep(calibration===3?(autoFoot?1:2):calibration-1));
$('calibration-rest').addEventListener('click',()=>setCalibrationStep(0));
$('calibration-reset').addEventListener('click',()=>{restOnlyCalibration=false;restCalibrationBackup=null;learnedPoses=[];configureSetupCopy();setCalibrationStep(0);});
$('recalibrate').addEventListener('click',async()=>{await pauseGame('Reset your comfortable hand position.',true);$('pause-dialog').close();openCameraSetup(true);});
for(const id of ['sensitivity-setup','sensitivity-play'])$(id).addEventListener('input',e=>{camera.sensitivity=Number(e.target.value);camera.triggers.reset();$('sensitivity-setup').value=e.target.value;$('sensitivity-play').value=e.target.value;});
$('setup-keyboard').addEventListener('click',()=>startRound('keyboard'));
$('close-setup').addEventListener('click',closeSetup);$('setup-dialog').addEventListener('cancel',e=>{e.preventDefault();closeSetup();});
$('left-kick').addEventListener('pointerdown',()=>{if(source==='keyboard')kick(0);});$('right-kick').addEventListener('pointerdown',()=>{if(source==='keyboard')kick(1);});
// Native keyboard button activation remains available for switch/assistive input.
for(const [id,finger] of [['left-kick',0],['right-kick',1]])$(id).addEventListener('click',e=>{if(e.detail===0 && source==='keyboard')kick(finger);});
document.addEventListener('keydown',e=>{
  if(e.repeat)return;if((phase==='playing'||phase==='practice') && !document.querySelector('dialog[open]')){
    const key=e.key.toLowerCase();if(gameType==='rally'&&phase==='playing'&&['arrowleft','arrowright'].includes(key)){e.preventDefault();moveAxis=key==='arrowleft'?-1:1;return;}if(source==='keyboard' && ['a','l','arrowleft','arrowright'].includes(key)){e.preventDefault();kick(['a','arrowleft'].includes(key)?0:1);}
    else if(key==='escape'||key==='p'){e.preventDefault();pauseGame();}
  }
});
$('pause').addEventListener('click',()=>pauseGame());$('resume').addEventListener('click',resumeGame);
$('pause-dialog').addEventListener('cancel',e=>e.preventDefault());$('result-dialog').addEventListener('cancel',e=>{e.preventDefault();goHome();});
for(const id of ['leave','pause-exit','result-exit'])$(id).addEventListener('click',goHome);
$('replay').addEventListener('click',()=>{if(source==='camera'){$('result-dialog').close();openCameraSetup();}else if(source==='feet'){$('result-dialog').close();showFeetSetup();}else startRound('keyboard');});
$('help').addEventListener('click',async()=>{if(['playing','practice','waiting'].includes(phase)){await pauseGame();$('pause-dialog').close();}$('help-dialog').showModal();});
function closeHelp(){$('help-dialog').close();if(phase==='paused')$('pause-dialog').showModal();}
$('close-help').addEventListener('click',closeHelp);$('help-done').addEventListener('click',closeHelp);$('help-dialog').addEventListener('cancel',e=>{e.preventDefault();closeHelp();});
$('sound').addEventListener('click',()=>{muted=!muted;music?.mute(muted);if(previewAudio)previewAudio.muted=muted;$('sound').textContent=muted?'♪̸':'♫';$('sound').setAttribute('aria-label',muted?'Enable sound':'Mute sound');$('sound').title=muted?'Enable sound':'Mute sound';});
$('fullscreen').hidden=!document.fullscreenEnabled;
$('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{$('fullscreen').hidden=true;}});
document.addEventListener('fullscreenchange',()=>$('fullscreen').setAttribute('aria-label',document.fullscreenElement?'Exit fullscreen':'Enter fullscreen'));
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)return;stopTrackPreview();
  if(['playing','practice','waiting'].includes(phase))pauseGame('The tab was hidden, so the game is paused.',source==='camera');
  if(camera.stream){camera.stop();cameraState='off';if($('setup-dialog').open){canStartCamera=false;cameraStatus('error','Camera paused while the tab was hidden. Enable it again to continue.');}}
});
window.addEventListener('pagehide',()=>{stopTrackPreview();camera.stop();music?.close();});
requestAnimationFrame(render);

function stopTrackPreview(){previewAudio?.pause();previewAudio=null;$('preview-track').textContent='▶ Preview';}
for(const item of TRACKS){
  const button=document.createElement('button');button.className='track-option';button.dataset.track=item.id;button.setAttribute('aria-pressed',String(item===track));
  const name=document.createElement('span');name.textContent=item.title;const bpm=document.createElement('b');bpm.textContent=item.bpm+' BPM';button.append(name,bpm);
  button.addEventListener('click',()=>{stopTrackPreview();track=item;for(const row of $('track-list').children)row.setAttribute('aria-pressed',String(row===button));$('idle-lane').children[1].textContent=track.title;$('idle-lane').children[2].textContent=track.bpm+' BPM';});$('track-list').append(button);
  const li=document.createElement('li'),link=document.createElement('a');link.href=item.source;link.target='_blank';link.rel='noopener';link.textContent=item.title;li.append(link,document.createTextNode(' — Kevin MacLeod · '+item.bpm+' BPM'));$('credit-tracks').append(li);
}
$('idle-lane').children[1].textContent=track.title;$('idle-lane').children[2].textContent=track.bpm+' BPM';
$('preview-track').addEventListener('click',async()=>{if(previewAudio){stopTrackPreview();return;}const audio=new Audio(track.url);previewAudio=audio;audio.volume=.5;audio.muted=muted;audio.ontimeupdate=()=>{if(audio.currentTime>=10)stopTrackPreview();};$('preview-track').textContent='■ Stop';try{await audio.play();}catch{if(previewAudio===audio){stopTrackPreview();$('preview-track').textContent='Preview unavailable';}}});
$('music-credits').addEventListener('click',async()=>{stopTrackPreview();if(['playing','practice','waiting'].includes(phase)){await pauseGame();$('pause-dialog').close();}$('credits-dialog').showModal();});
function closeCredits(){$('credits-dialog').close();if(phase==='paused')$('pause-dialog').showModal();}
$('close-credits').addEventListener('click',closeCredits);$('credits-dialog').addEventListener('cancel',e=>{e.preventDefault();closeCredits();});

function applyEquipment(){
  $('court').style.backgroundImage=`url("${chosenCourt.image}")`;$('court').dataset.court=chosenCourt.id;$('court-label').textContent=chosenCourt.place;
  $('ball').src=chosenBall.image;$('ball').alt=chosenBall.name;$('ball').style.setProperty('--ball-size',chosenBall.size+'px');
  $('equipment-ball').src=chosenBall.image;$('equipment-summary').textContent=chosenCourt.name+' · '+chosenBall.name;
  $('ball-description').textContent=chosenBall.description;
  $('equipment-preview-court').style.backgroundImage=`url("${chosenCourt.image}")`;$('equipment-preview-ball').src=chosenBall.image;$('equipment-preview-ball').alt=chosenBall.name;
  for(const button of $('court-options').children){const unlocked=progress.isUnlocked(button.dataset.court);button.disabled=!unlocked;button.setAttribute('aria-pressed',String(button.dataset.court===chosenCourt.id));button.title=unlocked?'Play here':'Complete a song with 50% hits to unlock Esplanade';button.querySelector('b').textContent=COURTS.find(c=>c.id===button.dataset.court).name+(unlocked?'':' · Locked');}
  for(const button of $('ball-options').children)button.setAttribute('aria-pressed',String(button.dataset.ball===chosenBall.id));
}
function saveEquipment(){try{localStorage.setItem('sepak-clay-equipment',JSON.stringify({court:chosenCourt.id,ball:chosenBall.id}));}catch{}}
for(const court of COURTS){
  const button=document.createElement('button');button.className='court-option';button.dataset.court=court.id;
  const image=document.createElement('img');image.loading='lazy';image.decoding='async';image.src=court.image;image.alt='';const label=document.createElement('b');label.textContent=court.name;button.append(image,label);
  button.addEventListener('click',()=>{if(!progress.isUnlocked(court.id))return;chosenCourt=court;applyEquipment();saveEquipment();});$('court-options').append(button);
}
for(const ball of BALLS){
  const button=document.createElement('button');button.className='ball-option';button.dataset.ball=ball.id;
  const image=document.createElement('img');image.src=ball.image;image.alt='';const label=document.createElement('b');label.textContent=ball.name;const tag=document.createElement('small');tag.textContent=ball.tag;button.append(image,label,tag);
  button.addEventListener('click',()=>{chosenBall=ball;applyEquipment();saveEquipment();});$('ball-options').append(button);
}
$('equipment').addEventListener('click',()=>{if(phase!=='home')return;stopTrackPreview();$('equipment-dialog').showModal();});
for(const id of ['close-equipment','equipment-done'])$(id).addEventListener('click',()=>$('equipment-dialog').close());
applyEquipment();

function updateDuration(){const label=durationSeconds+' seconds';$('round-duration').value=String(DURATIONS.indexOf(durationSeconds));$('round-duration').setAttribute('aria-valuetext',label);$('duration-label').textContent=durationSeconds+'s';$('intro-duration').textContent=label+'.';$('time').textContent=durationSeconds;}
$('round-duration').addEventListener('input',e=>{durationSeconds=DURATIONS[Number(e.target.value)];updateDuration();try{localStorage.setItem('sepak-clay-duration',String(durationSeconds));}catch{}});
$('auto-foot').checked=preferAutoFoot;
$('auto-foot').addEventListener('change',e=>{preferAutoFoot=e.target.checked;autoFoot=gesture==='fingers'&&preferAutoFoot;try{localStorage.setItem('sepak-clay-auto-foot',String(preferAutoFoot));}catch{}});
function updateGesture(){autoFoot=gesture==='fingers'&&preferAutoFoot;$('gesture-mode').value=gesture;$('auto-foot-choice').hidden=gesture==='punches';$('gesture-hint').textContent=gesture==='punches'?'Seated, short upward punches. Click Start first; return both hands for the countdown.':'Small finger extensions. Keep your other hand free for the trackpad.';}
$('gesture-mode').addEventListener('change',e=>{gesture=e.target.value;updateGesture();try{localStorage.setItem('sepak-clay-gesture',gesture);}catch{}});
updateGesture();initCustomizeUI();
updateDuration();

document.addEventListener('rallymodechange',()=>{const match=rallyUI.getMode()==='rally';if(match)loadRallyAtlas();document.querySelector('.duration-control').hidden=match;$('intro-duration').parentElement.firstChild.textContent=match?'Step sideways and lift a foot to return the virtual ball. First to 5. ':'Lift a foot to kick. Keep the ball in the air for ';$('intro-duration').textContent=match?'':durationSeconds+' seconds.';$('difficulty-hint').textContent=match?'Forgiving contact · first to 5 points':DIFFICULTIES.find(d=>d.id===mode).hint;});

const unlockHint=document.createElement('p');unlockHint.className='ball-description';unlockHint.textContent='50% hits on any song unlocks Esplanade.';$('equipment-panel-venue').append(unlockHint);

initOnboarding({onStart:({gesture:chosenGesture})=>{rallyUI.setMode('keepups');durationSeconds=15;mode='easy';chosenBall=BALLS.find(b=>b.id==='takraw');applyEquipment();updateDuration();document.querySelector('[data-mode=easy]').click();if(chosenGesture==='feet')showFeetSetup();else if(chosenGesture==='keyboard')startRound('keyboard');else{gesture=chosenGesture;preferAutoFoot=true;$('auto-foot').checked=true;updateGesture();openCameraSetup();}}});
