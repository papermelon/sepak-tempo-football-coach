import {mountCoachDevices} from './coach-devices.js';
import {mountCoachDemo} from './coach-demo.js';
import {mountCoachMirror} from './coach-mirror.js';
import {PACES, adjacentPace, practicePlan, GuidedSession} from './guided-session.js';
import {GuidedPacer} from './guided-pacer.js';
import {LiveCoach} from './coach-live.js';
import {RoundFeedback} from './round-feedback.js';

const $ = id => document.getElementById(id);
const court = $('pitch').closest('.pitch-card');
const pacer = new GuidedPacer();
let startWhenFramed = false, devices, outputGain;
const mirror = mountCoachMirror(() => {
  if (startWhenFramed && phase === 'armed') startRound();
}, () => devices?.update());
const coachDemo = mountCoachDemo({onWatch() {
  if (voice || phase !== 'ready') stop('Training setup closed. Watch Coach, then start training when ready.');
  else mirror.stop();
  delete court.dataset.view;
}});
const clips = new Map();
const cueText = {
  steady:'Nice and steady. One short touch at a time.',
  mirrored:'Your player mirrored both sides. Nice and steady.',
  easier: 'Use the inside of your foot and keep each touch short. Let’s try that at an easier pace.',
  faster60: 'Up to sixty cues a minute. Let’s go again.',
  faster80: 'Up to eighty cues a minute. Let’s go again.',
  ceiling: 'You’re already at the fastest pace. Let’s go again at eighty.',
  floor: 'Use the inside of your foot and keep each touch short. You’re already at the slowest pace. Let’s try again here.',
  repeat: 'Let’s repeat at the same pace.',
  stop: 'Practice stopped.',
};
let selected = PACES[1], phase = 'ready', round = 0, generation = 0;
let voice, clock, session, frame, idleTimer, beatTimer, resolveBeat, cancelClip;
let roundFeedback, feedbackLine = '';
let lastCount = 0, countTone, transcript = '', voiceIssue = '';

devices = mountCoachDevices({
  getLive:() => voice, getPhase:() => phase, mirror, narration:coachDemo.narration,
  setCameraMode(enabled) {
    court.dataset.view = enabled ? 'camera' : 'voice';
    if (!enabled && startWhenFramed && phase === 'armed') startRound();
    render();
  },
  async getAudio() { await unlock(); return {context:clock,gain:outputGain}; },
});

function sayStatus(title, message) {
  $('voice-state').textContent = title;
  $('message').textContent = message;
}

function render() {
  devices.update();
  const between = phase === 'between', ready = phase === 'ready' || phase === 'stopped';
  const connecting = phase === 'connecting';

  const active = ['count-in','practice','cue','gap','orient','checkin'].includes(phase);
  const names = {armed:'Ready to start', paused:'Paused', ready:'Ready', stopped:'Stopped', connecting:'Connecting', orient:'Coach speaking', checkin:'Coach speaking', 'count-in':'Count-in', practice:'In play', between:'Round complete', cue:'Coach speaking', gap:'Get ready'};
  $('phase').textContent = names[phase];
  $('pitch').dataset.phase = phase;
  $('between-voice').hidden = !(between && voice?.ready);
  $('round-label').textContent = round ? 'Round ' + round + ' · Inside touches' : 'Inside-touch drill';
  $('pace-readout').textContent = selected.label + ' · ' + selected.bpm;
  $('prompt').hidden = !['count-in','practice','gap'].includes(phase);
  $('paces').disabled = !(ready || between);
  for (const button of $('presets').children) button.setAttribute('aria-pressed', String(button.value === selected.id));
  $('mic').hidden = !(ready || between && !voice);
  $('mic').textContent = between ? 'Reconnect training' : 'Start training';
  $('start-options').hidden = !ready && !connecting && !(between && !voice);
  $('start-round').hidden = !['armed','paused'].includes(phase);
  $('start-round').textContent = phase === 'paused' ? 'Resume' : 'Start round';
  $('pause-round').hidden = !['count-in','practice'].includes(phase);
  const hints = {
    armed:'Step back until both shoes and the ball fit. Say “start” when ready.',
    paused:'Practice paused. Say “resume” or “stop”.',
    'count-in':'Coach is listening. Say “pause” or “stop”.',
    practice:'Coach is listening. Say “pause” or “stop”.',
    between:'Tell Coach how it felt, or say “repeat”, “slower”, “faster”, or “stop”.',
  };
  const feedback = {
    connecting:'Allow device access, then step back with the ball.',
    orient:'Coach is explaining how to start.',
    checkin:'Coach is speaking. Get ready to reply.',
    cue:$('message').textContent,
  };
  const hint = voice?.userMuted ? 'Microphone muted. Unmute in Camera and audio settings to speak.' : (phase === 'practice' && feedbackLine) || feedback[phase] || voiceIssue || (voice?.ready && hints[phase]);
  $('voice-hint').hidden = !hint;
  $('voice-hint').textContent = hint || '';
  if (phase === 'armed' || phase === 'paused') {
    $('between-voice').hidden = false;
    $('between-voice').firstElementChild.textContent = phase === 'armed' ? (startWhenFramed ? 'Step back into view' : 'Say “start”') : 'Paused';
    $('between-voice').lastElementChild.textContent = phase === 'armed' ? (startWhenFramed ? 'Show your head and both shoes. Your count-in will start automatically.' : 'Get into position with the ball.') : voice?.ready ? 'Say “resume” to continue.' : 'Select Resume when ready.';
  } else {
    $('between-voice').firstElementChild.textContent = 'Coach is listening';
    $('between-voice').lastElementChild.textContent = 'Say “repeat”, “slower”, “faster”, or “stop”.';
  }
  if (voice?.userMuted && !$('between-voice').hidden) {
    $('between-voice').firstElementChild.textContent = 'Microphone muted';
    $('between-voice').lastElementChild.textContent = 'Unmute the microphone or use the buttons.';
  }
  $('manual').hidden = !ready && !connecting;
  $('repeat').hidden = !between;
  $('slower').hidden = !between;
  $('slower').disabled = selected === PACES[0];
  $('faster').hidden = !between;
  $('faster').disabled = selected === PACES.at(-1);
  $('stop').hidden = !(active || connecting || between || phase === 'armed' || phase === 'paused');
  $('heard').hidden = !transcript;
  $('heard').textContent = transcript ? 'You: “' + transcript.trim() + '”' : '';
  if (ready || connecting) {
    $('timer-label').textContent = 'Round length'; $('timer').textContent = '15 s';
    $('progress').firstElementChild.style.width = '0%';
  }
}

function unlock() {
  if (!clock || clock.state === 'closed') {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) throw new Error('Web Audio is unavailable in this browser.');
    clock = new Context();
    outputGain = clock.createGain();
    outputGain.connect(clock.destination);
    pacer.output = outputGain;
    devices.bindAudio(clock, outputGain);
    clock.onstatechange = () => {
      if (clock?.state !== 'running' && ['armed','paused','count-in','practice','cue','gap','orient','checkin','between','connecting'].includes(phase))
        stop('Audio was interrupted. Start again when you’re ready.');
    };
  }
  for (const [side, name] of [['Left','leftBeat'], ['Right','rightBeat']]) {
    if (!pacer.spoken.has(side)) bufferFor(name).then(clip => pacer.spoken.set(side, clip)).catch(() => {});
  }
  for (const name of ['steady','mirrored']) void bufferFor(name).catch(() => {});
  return clock.resume();
}

function cancelSounds() {
  cancelAnimationFrame(frame);
  pacer.stop();
  session?.pause();
  session = null;
  cancelClip?.();
  if (countTone) { try { countTone.stop(); } catch {} countTone = null; }
  clearTimeout(beatTimer);
  resolveBeat?.();
  resolveBeat = null;
  clearTimeout(idleTimer);
}

function stop(message = 'Practice stopped. Start again when you’re ready.', retainVoice = false) {
  startWhenFramed = false;
  mirror.stop();
  generation++;
  cancelSounds();
  const previous = voice;
  voice = null;
  previous?.setWindow(null);
  if (!retainVoice) previous?.close();
  phase = 'stopped';
  devices.reset();
  transcript = '';
  voiceIssue = '';
  sayStatus('Practice stopped', message);
  render();
}

function countClick() {
  const node = clock.createOscillator(), gain = clock.createGain(), at = clock.currentTime;
  node.frequency.value = 320;
  gain.gain.setValueAtTime(.09, at);
  gain.gain.exponentialRampToValueAtTime(.001, at + .065);
  node.connect(gain).connect(outputGain);
  node.onended = () => { node.disconnect(); gain.disconnect(); if (countTone === node) countTone = null; };
  node.start(at); node.stop(at + .07); countTone = node;
}

function betweenRounds() {
  cancelSounds();
  phase = 'between';
  generation++;
  transcript = '';
  voice?.setWindow(generation);
  $('timer-label').textContent = 'Practice time';
  $('timer').textContent = '15 s';
  $('progress').firstElementChild.style.width = '100%';
  if (voice?.ready) {
    sayStatus('Listening · GPT Live', 'How did that feel? Describe the touches, or say “repeat”, “slower”, “faster”, or “stop”.');
    idleTimer = setTimeout(() => { if (phase === 'between') stop('Microphone closed after two minutes between rounds.'); }, 120_000);
  } else sayStatus(voice ? 'Connecting microphone' : 'Round complete', voiceIssue || 'Repeat at this pace or try a slower round.');
  render();
}

async function finishRound() {
  if (!voice?.ready) { betweenRounds(); return; }
  cancelSounds();
  const ticket = ++generation;
  phase = 'checkin';
  voice.setWindow(null);
  sayStatus('Coach', 'How did that feel? Tell me what happened to the ball.');
  render();
  await playCue('checkin',ticket);
  if (ticket === generation) betweenRounds();
}

function checkRoundFeedback(state) {
  const side = mirror.readyForRound ? court.dataset.foot || null : null;
  const name = roundFeedback.observe(state.practiceSeconds, side, mirror.sampleNumber);
  if (!name || state.remaining < 4) return;
  const current = roundFeedback;
  feedbackLine = cueText[name];
  pacer.stop();
  render();
  void playCue(name,generation).finally(() => {
    if (current !== roundFeedback) return;
    feedbackLine = '';
    if (phase === 'practice') render();
  });
}

function tick() {
  if (!session) return;
  const state = session.snapshot();
  if (state.complete) { void finishRound(); return; }
  phase = state.interval.work ? 'practice' : 'count-in';
  const left = Math.ceil(state.remaining);
  if (phase === 'count-in' && left !== lastCount) { lastCount = left; countClick(); }
  const cue = state.cue || String(left);
  if ($('cue').textContent !== cue) {
    $('cue').textContent = cue;
    $('cue-detail').textContent = state.cue ? 'Inside of your ' + state.cue.toLowerCase() + ' foot' : 'Get ready';
  }
  const label = phase === 'practice' ? 'Time left' : 'Count-in';
  if ($('timer-label').textContent !== label) $('timer-label').textContent = label;
  if ($('timer').textContent !== left + ' s') $('timer').textContent = left + ' s';
  $('progress').firstElementChild.style.width = 100 * state.practiceSeconds / session.plan.workSeconds + '%';
  if ($('pitch').dataset.phase !== phase) render();
  if (phase === 'practice') checkRoundFeedback(state);
  pacer.tick(session, true, !feedbackLine);
  frame = requestAnimationFrame(tick);
}

function startRound() {
  if (!clock || clock.state !== 'running' || document.hidden) return false;
  startWhenFramed = false;
  coachDemo.startPractice();
  mirror.startPractice();
  generation++;
  cancelSounds();
  voice?.setWindow(generation);
  round++;
  roundFeedback = new RoundFeedback();
  feedbackLine = '';
  lastCount = 0;
  phase = 'count-in';
  session = new GuidedSession(clock, practicePlan({pace:selected.id}));
  session.start();
  if (!transcript) sayStatus(voice?.ready ? 'Say “pause” or “stop”' : 'Manual practice', voiceIssue || 'Listen for the count-in, then alternate left and right.');
  render();
  tick();
  if (round === 1 && matchMedia('(min-width: 781px)').matches) {
    $('turn-heading').scrollIntoView({block:'nearest'});
  }
  return true;
}

async function bufferFor(name) {
  if (!clips.has(name)) {
    const promise = fetch('./audio/coach/' + name + '.mp3')
      .then(r => { if (!r.ok) throw new Error('Cue unavailable'); return r.arrayBuffer(); })
      .then(bytes => clock.decodeAudioData(bytes));
    clips.set(name, promise);
    promise.catch(() => clips.delete(name));
  }
  return clips.get(name);
}

// Synchronize to actual audible clip completion. Cancelling settles the awaiting tool.
function playCue(name, ticket) {
  return new Promise(resolve => {
    let source, settled = false;
    const finish = success => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (cancelClip === cancel) cancelClip = null;
      if (source) {
        source.onended = null;
        try { source.stop(); } catch {}
        source.disconnect();
      }
      resolve(success);
    };
    const cancel = () => finish(false);
    const timeout = setTimeout(cancel, 15_000);
    cancelClip = cancel;
    bufferFor(name).then(buffer => {
      if (settled || ticket !== generation || clock.state !== 'running') { cancel(); return; }
      source = clock.createBufferSource();
      source.buffer = buffer;
      source.connect(outputGain);
      source.onended = () => finish(ticket === generation && clock.state === 'running');
      source.start();
    }).catch(cancel);
  });
}

async function voiceAction(action) {
  if (document.hidden || !['armed','count-in','practice','paused','between'].includes(phase)) return {status:'ignored'};
  if (action === 'stop') {
    // Preserve the channel just long enough to acknowledge the successful stop.
    stop(undefined, true);
    void playCue('stop', generation);
    return {status:'stopped', microphone:'muted'};
  }
  if (action === 'help' && ['armed','between','paused'].includes(phase)) {
    const previous = phase, ticket = ++generation;
    phase = 'cue';
    voice?.setWindow(null);
    sayStatus('Coach', 'Place the ball between your feet. Pass it gently across with the inside of each foot.');
    render();
    await playCue('help',ticket);
    if (generation !== ticket) return {status:'interrupted'};
    phase = previous;
    voice?.setWindow(++generation);
    render();
    return {status:'explained',phase};
  }
  if (action === 'start' && phase === 'armed') {
    if (court.dataset.view !== 'camera' || mirror.readyForRound)
      return {status:startRound() ? 'count_in_started' : 'ignored',cuesPerMinute:selected.bpm};
    if (startWhenFramed) return {status:'waiting_for_feet'};
    const ticket = ++generation;
    phase = 'orient';
    voice?.setWindow(null);
    sayStatus('Camera setup','Step back until your head and both shoes fit. Hold still. The count-in will start when your feet are ready.');
    render();
    await playCue('framing',ticket);
    if (ticket !== generation) return {status:'interrupted'};
    phase = 'armed';
    if (mirror.readyForRound) return {status:startRound() ? 'count_in_started' : 'ignored',cuesPerMinute:selected.bpm};
    startWhenFramed = true;
    voice?.setWindow(++generation);
    render();
    return {status:'waiting_for_feet'};
  }
  if (action === 'start' && phase === 'paused') {
    cancelClip?.();
    voice?.setWindow(++generation);
    session.start();
    tick();
    sayStatus('Practice resumed', 'Continue from the same point in the round.');
    return {status:'resumed',cuesPerMinute:selected.bpm};
  }
  if (action === 'pause' && ['count-in','practice'].includes(phase)) {
    session.pause();
    cancelClip?.();
    feedbackLine = '';
    cancelAnimationFrame(frame);
    pacer.stop();
    phase = 'paused';
    voice?.setWindow(++generation);
    sayStatus('Practice paused', 'Resume when you’re ready.');
    void playCue('paused',generation);
    render();
    return {status:'paused',elapsed:session.snapshot().elapsed};
  }
  if (phase !== 'between' || !['repeat','easier','faster','start'].includes(action)) return {status:'ignored'};
  if (action === 'start') action = 'repeat';
  clearTimeout(idleTimer);
  const ticket = ++generation;
  const before = selected;
  const direction = {easier:-1, repeat:0, faster:1}[action];
  selected = adjacentPace(selected.id, direction);
  let name = action;
  if (action === 'easier' && before === selected) name = 'floor';
  if (action === 'faster') name = before === selected ? 'ceiling' : 'faster' + selected.bpm;
  const result = {previousPace:before.id, selectedPace:selected.id, cuesPerMinute:selected.bpm, paceChanged:before !== selected};
  voice?.setWindow(null);
  phase = 'cue';
  sayStatus('Football Coach', cueText[name]);
  render();
  if (!(await playCue(name, ticket))) {
    if (ticket === generation) {
      betweenRounds();
      sayStatus('Cue interrupted', 'Tap Repeat round when you’re ready.');
    }
    return {...result, status:'count_in_not_started'};
  }
  phase = 'gap';
  $('cue').textContent = 'Ready?'; $('cue-detail').textContent = selected.label + ' pace';
  render();
  await new Promise(resolve => { resolveBeat = resolve; beatTimer = setTimeout(resolve, 60_000 / selected.bpm); });
  if (ticket !== generation || document.hidden) return {...result, status:'count_in_not_started'};
  resolveBeat = null;
  const started = startRound();
  if (!started) stop('Audio was interrupted. Start again when you’re ready.');
  return {...result, status:started ? 'count_in_started' : 'count_in_not_started'};
}

function selectPace(pace) {
  if (!['ready','between','stopped'].includes(phase)) return;
  selected = pace;
  render();
}
for (const pace of PACES) {
  const button = document.createElement('button');
  button.type = 'button'; button.value = pace.id;
  button.append(pace.label, document.createElement('b'));
  button.lastChild.textContent = pace.bpm;
  button.setAttribute('aria-label', pace.label + ', ' + pace.bpm + ' cues per minute');
  button.onclick = () => selectPace(pace);
  $('presets').append(button);
}

async function manualRound(direction = 0) {
  // Manual input owns the next action even if microphone permission is pending.
  if (!['connecting','ready','between','stopped'].includes(phase)) return;
  if (phase === 'connecting') { voice?.close(); voice = null; mirror.stop(); phase = 'ready'; }
  const ticket = ++generation;
  if (!voice) court.dataset.view = 'manual';
  try {
    await unlock();
    if (ticket !== generation) return;
    selected = adjacentPace(selected.id,direction);
    transcript = ''; voiceIssue = '';
    if (!startRound()) throw new Error('Audio could not start. Try again with the page visible.');
  } catch (error) { if (ticket === generation) stop(error.message); }
}

function connect(withCamera) {
  if (voice || !['ready','stopped','between'].includes(phase)) return;
  const continuing = phase === 'between';
  court.dataset.view = withCamera ? 'camera' : 'voice';
  cancelSounds();
  phase = 'connecting';
  transcript = ''; voiceIssue = '';
  sayStatus('Connecting training', withCamera ? 'Allow camera and microphone access. Step back with the ball.' : 'Allow microphone access.');
  $('start-options').open = false;
  render();
  let audioReady;
  try { audioReady = unlock(); } catch (error) { stop(error.message); return; }
  const live = new LiveCoach({
    getMicrophone:() => mirror.getMicrophone(withCamera, devices.micId, devices.cameraId),
    onTrack:track => devices.attachTrack(track),
    onWindow:() => render(),
    onReady: async () => {
      if (voice !== live) return;
      await audioReady.catch(() => {});
      if (voice !== live) return;
      if (continuing) betweenRounds();
      else {
        const ticket = ++generation;
        phase = 'orient';
        sayStatus('Coach', 'Step back, then say “start” when you’re ready.');
        render();
        await playCue('setup',ticket);
        if (ticket !== generation || voice !== live) return;
        phase = 'armed';
        voice.setWindow(++generation);
        sayStatus('Ready to start', withCamera ? 'Step back until both shoes fit, then say “start”.' : 'Say “start” when you’re ready.');
        idleTimer = setTimeout(() => { if (phase === 'armed') stop('Setup timed out. Start training when ready.'); }, 120000);
        render();
      }
    },
    onFailure: message => {
      if (voice !== live) return;
      voice = null; voiceIssue = message;
      devices.reset();
      if (['connecting','armed','orient'].includes(phase)) {
        phase = continuing ? 'between' : 'ready';
        mirror.stop();
        $('start-options').open = true;
      }
      if (phase === 'cue' || phase === 'gap' || phase === 'checkin') {
        generation++; cancelSounds(); phase = 'between';
      }
      sayStatus('Voice unavailable', message); render();
    },
    onWords: delta => {
      transcript = (transcript + delta).slice(-350);
      devices.words(transcript);
      $('heard').hidden = false;
      $('heard').textContent = 'You: “' + transcript.trim() + '”';
    },
    onAction: async action => {
      devices.showReceipt(transcript.trim() ? 'Heard “' + transcript.trim() + '”. Checking command…' : 'Coach received the command.');
      transcript = '';
      const result = await voiceAction(action);
      const feedback = {
        count_in_started:'Count-in started at ' + result.cuesPerMinute + ' cues per minute.',
        waiting_for_feet:'Start received. Waiting for both shoes to come into view.',
        stopped:'Practice stopped.', paused:'Practice paused.', resumed:'Practice resumed.',
        explained:'Coach explained the drill.', ignored:'That command is unavailable at this point.',
        count_in_not_started:'Count-in did not start. Use Repeat round when ready.',
      };
      if (feedback[result.status]) devices.showReceipt(feedback[result.status]);
      return result;
    },
  });
  voice = live;
  audioReady.catch(() => live.fail('Audio could not start. Tap to try again.'));
  void live.connect();
}

$('mic').onclick = () => connect(true);
$('voice-only').onclick = () => connect(false);
$('start-round').onclick = () => void voiceAction('start');
$('pause-round').onclick = () => void voiceAction('pause');
$('manual').onclick = () => void manualRound();
$('repeat').onclick = () => void manualRound();
$('slower').onclick = () => void manualRound(-1);
$('faster').onclick = () => void manualRound(1);
$('stop').onclick = () => stop();
function leave() {
  if (phase !== 'ready' && phase !== 'stopped' || cancelClip) stop('Session ended when you left the practice screen.');
  if (clock) { const old = clock; clock = null; old.onstatechange = null; void old.close().catch(() => {}); }
}
document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); });
window.addEventListener('pagehide', leave);
render();
