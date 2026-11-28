export function mountCoachDevices({getLive, getPhase, mirror, setCameraMode, getAudio, narration}) {
  const $ = id => document.getElementById(id);
  const media = navigator.mediaDevices;
  const input = $('audio-input'), video = $('video-input'), output = $('audio-output');
  const choices = [[video,'videoinput','camera'],[input,'audioinput','microphone'],[output,'audiooutput','output']];
  const canRoute = typeof (window.AudioContext || window.webkitAudioContext)?.prototype.setSinkId === 'function'
    && typeof narration.setSinkId === 'function';
  const hint = $('output-help'), status = $('listen-state'), receipt = $('voice-receipt');
  const mute = $('toggle-mic'), camera = $('toggle-camera'), sound = $('toggle-sound');
  const level = $('mic-level'), signal = $('mic-signal'), note = text => { $('device-message').textContent = text; };
  let track, analyser, source, timer, replyTimer, signalTimer, revision = 0, wasCameraOn = false;
  let micMuted = false, soundMuted = false, sink = '', audioSystem, busyCamera = false, busyMic = false;
  const sameText = (element, value) => { if (element.textContent !== value) element.textContent = value; };

  async function refresh() {
    const version = ++revision;
    let list;
    try { list = await media?.enumerateDevices(); } catch { return; }
    if (!list || version !== revision) return;
    for (const [select,kind,name] of choices) {
      const selected = select.value;
      const options = [new Option('System default ' + name,'')];
      for (const d of list.filter(d => d.kind === kind && d.deviceId && d.deviceId !== 'default')) {
        options.push(new Option(d.label || name + ' ' + options.length, d.deviceId));
      }
      if (select === output && canRoute && media.selectAudioOutput) options.push(new Option('Choose another output…','__choose'));
      select.replaceChildren(...options);
      if (options.some(option => option.value === selected)) select.value = selected;
      if (select === output && !canRoute) select.disabled = true;
    }
    hint.textContent = !canRoute || output.options.length === 1
      ? 'To change speaker or headphones, use your device’s sound output settings.' : 'Choose where all coach audio and count-ins play.';
  }
  function showReceipt(message) {
    clearTimeout(replyTimer); clearTimeout(signalTimer);
    receipt.hidden = !message;
    sameText(receipt,message);
  }
  function words(text) {
    showReceipt('Heard “' + text.trim() + '”');
    const live = getLive(), windowId = live?.listening;
    replyTimer = setTimeout(() => {
      if (live && getLive() === live && live.listening === windowId && !live.userMuted)
        showReceipt('Heard “' + text.trim() + '”. No command confirmed. ' + guidance(getPhase()));
    }, 5200);
  }
  function guidance(phase) {
    if (phase === 'armed') return 'Say “start” or “stop”.';
    if (phase === 'paused') return 'Say “resume” or “stop”.';
    if (phase === 'between') return 'Describe the round, or say “repeat”, “slower”, “faster” or “stop”.';
    return 'Say “pause” or “stop”.';
  }
  function update() {
    const phase = getPhase(), live = getLive();
    const hasTrack = !!track && track.readyState === 'live' && !!live && !live.closed;
    const listening = !!(hasTrack && track.enabled && !track.muted && live.ready && live.listening !== null && !micMuted);
    const message = !hasTrack ? (phase === 'connecting' ? 'Connecting microphone…' : 'Microphone off')
      : micMuted ? 'Microphone muted by you'
      : !live.ready ? 'Connecting to GPT Live…'
      : track.muted ? 'Microphone signal interrupted. Check the selected input.'
      : listening ? 'Listening · ' + guidance(phase)
      : ['cue','orient','checkin'].includes(phase) ? 'Coach speaking · Microphone paused'
      : 'Microphone paused';
    sameText(status,message);
    mute.disabled = !hasTrack;
    mute.setAttribute('aria-pressed',String(micMuted));
    mute.textContent = micMuted ? 'Unmute microphone' : 'Mute microphone';
    camera.disabled = busyCamera || !live?.ready || !!live.closed;
    camera.textContent = mirror.active ? 'Turn camera off' : 'Turn camera on';
    video.disabled = busyCamera || phase === 'connecting';
    input.disabled = busyMic || phase === 'connecting';
    if (!listening) { level.value = 0; sameText(signal,'Microphone level paused.'); }
    if (mirror.active !== wasCameraOn) { wasCameraOn = mirror.active; void refresh(); }
  }
  function detachTrack() {
    clearInterval(timer); clearTimeout(signalTimer); source?.disconnect(); analyser?.disconnect();
    track?.removeEventListener('mute',update); track?.removeEventListener('unmute',update);
    track?.removeEventListener('ended',update);
    source = analyser = track = null;
    level.value = 0;
  }
  function attachTrack(next) {
    detachTrack(); track = next;
    for (const event of ['mute','unmute','ended']) track.addEventListener(event,update);
    if (audioSystem) {
      const {context} = audioSystem;
      source = context.createMediaStreamSource(new MediaStream([next]));
      analyser = context.createAnalyser(); analyser.fftSize = 512; source.connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      let lastSignal = 0;
      timer = setInterval(() => {
        if (!next.enabled || next.muted || next.readyState !== 'live') { level.value = 0; return; }
        analyser.getFloatTimeDomainData(data);
        let sum = 0; for (const sample of data) sum += sample * sample;
        level.value = Math.min(1,Math.sqrt(sum / data.length) * 5);
        if (level.value > .035) {
          const now = Date.now(), live = getLive(), phase = getPhase();
          if (now - lastSignal > 1500 && ['armed','paused','between'].includes(phase) && live?.ready) {
            const windowId = live.listening;
            clearTimeout(signalTimer);
            signalTimer = setTimeout(() => {
              if (getLive() === live && live.listening === windowId && !live.userMuted)
                showReceipt('Microphone picked up sound. No command confirmed. ' + guidance(getPhase()));
            },8000);
          }
          lastSignal = now;
        }
        sameText(signal,Date.now() - lastSignal < 1500 ? 'Sound reaching the microphone.' : 'Quiet. Speak to check the selected microphone.');
      }, 140);
    }
    void refresh(); update();
  }
  function bindAudio(context, gain) {
    audioSystem = {context,gain};
    gain.gain.value = soundMuted ? 0 : 1;
    if (canRoute && sink) void context.setSinkId(sink).catch(() => note('Speaker unavailable. Select an output again.'));
  }
  async function switchCamera(enable) {
    if (busyCamera) return;
    busyCamera = true; update();
    try {
      if (enable) {
        await mirror.setCamera(video.value);
        if (mirror.active) { setCameraMode(true); note('Camera on. Stand still with both shoes in view to sync.'); }
      } else { mirror.stop(); setCameraMode(false); note('Camera off. Voice commands remain available.'); }
    } catch { note('Could not use that camera. Check camera access, then choose a camera again.'); }
    finally { busyCamera = false; update(); void refresh(); }
  }
  camera.onclick = () => void switchCamera(!mirror.active);
  video.onchange = () => { if (mirror.active) void switchCamera(true); else note('Camera selected for the next camera start.'); };
  input.onchange = async () => {
    const live = getLive(), oldId = track?.getSettings().deviceId;
    if (!live?.ready) { note('Microphone selected for the next voice session.'); return; }
    busyMic = true; update();
    try {
      const audio = {echoCancellation:true,noiseSuppression:true};
      if (input.value) audio.deviceId = {exact:input.value};
      const stream = await media.getUserMedia({audio,video:false});
      const replacement = stream.getAudioTracks()[0];
      if (getLive() !== live || live.closed) { stream.getTracks().forEach(t=>t.stop()); return; }
      await live.replaceMicrophone(replacement);
      note('Microphone switched. Speak and check the microphone level while Listening is shown.');
    } catch { input.value = oldId || ''; note('Microphone change failed. Check permission and choose an available input.'); }
    finally { busyMic = false; update(); }
  };
  mute.onclick = () => {
    const live = getLive(); if (!live || live.closed) return;
    micMuted = !micMuted; live.setMuted(micMuted); showReceipt(''); update();
  };
  sound.onclick = () => {
    soundMuted = !soundMuted;
    if (audioSystem) audioSystem.gain.gain.value = soundMuted ? 0 : 1;
    narration.muted = soundMuted;
    sound.setAttribute('aria-pressed',String(soundMuted));
    sound.textContent = soundMuted ? 'Unmute coach audio' : 'Mute coach audio';
    note(soundMuted ? 'Coach audio muted. On-screen cues stay visible.' : 'Coach audio on.');
  };
  output.onchange = async () => {
    const before = sink; output.disabled = true;
    try {
      let id = output.value;
      if (id === '__choose') id = (await media.selectAudioOutput()).deviceId;
      const {context} = await getAudio();
      await context.setSinkId(id);
      try { await narration.setSinkId(id); } catch (error) { await context.setSinkId(before); throw error; }
      sink = id; await refresh(); output.value = id;
      note('Coach audio output changed. Use Test speaker to check it.');
    } catch { output.value = before; note('Speaker selection was unavailable. Check your device’s sound output settings.'); }
    finally { output.disabled = !canRoute; }
  };
  $('test-sound').onclick = async () => {
    if (soundMuted) { note('Unmute coach audio to hear the test.'); return; }
    try {
      const {context,gain} = await getAudio(), osc = context.createOscillator(), volume = context.createGain();
      volume.gain.setValueAtTime(.08,context.currentTime);
      volume.gain.exponentialRampToValueAtTime(.001,context.currentTime+.32);
      osc.frequency.value = 440; osc.connect(volume).connect(gain); osc.start(); osc.stop(context.currentTime+.33);
      osc.onended = () => { osc.disconnect(); volume.disconnect(); };
      note('Test tone played on the selected output.');
    } catch { note('Sound test failed. Check your device’s sound output settings.'); }
  };
  $('device-settings').addEventListener('toggle',() => { if ($('device-settings').open) void refresh(); });
  media?.addEventListener?.('devicechange',refresh);
  void refresh();
  return {update, words, showReceipt, attachTrack, bindAudio,
    reset() { detachTrack(); micMuted = false; showReceipt(''); update(); },
    get micId() {return input.value;}, get cameraId() {return video.value;}
  };
}
