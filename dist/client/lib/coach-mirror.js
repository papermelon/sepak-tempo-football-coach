import {mountFeetPanel} from './feet-panel.js';
import {FOOT_VIDEO} from './foot-camera.js';

const audio = {echoCancellation:true, noiseSuppression:true};

export function mountCoachMirror(onFeetReady, onCameraChange = () => {}) {
  const byId = id => document.getElementById(id);
  const setup = byId('mirror-setup'), status = byId('mirror-state');
  const card = byId('pitch').closest('.pitch-card');
  let generation = 0, pendingAudio = null, readyForRound = false;
  let sampleNumber = 0;
  function releaseAudio() { pendingAudio?.stop(); pendingAudio = null; }
  function label(message) { if (status.textContent !== message) status.textContent = message; }
  const feet = mountFeetPanel(byId('coach-feet-dock'), {
    autoCalibrate:true,
    onStatus(state) {
      setup.hidden = state === 'off';
      onCameraChange(state);
      if (state !== 'ready') {
        readyForRound = false;
        delete card.dataset.foot;
        card.style.removeProperty('--mirror-x');
        card.style.removeProperty('--mirror-tilt');
      }
      const labels = {off:'Camera off · Player still', loading:'Starting camera', ready:'Stand still to sync', error:'Camera unavailable'};
      label(labels[state] || 'Camera off');
    },
    onFrame(frame) {
      sampleNumber++;
      const previous = readyForRound;
      readyForRound = !!(frame.calibration && frame.tracking && frame.visible.every(Boolean));
      card.style.setProperty('--mirror-x', ((frame.torso?.x ?? 0)*100).toFixed(1)+'%');
      card.style.setProperty('--mirror-tilt', (frame.torso?.tilt ?? 0).toFixed(1)+'deg');
      const side = frame.tracking && ['left','right'][frame.mirroredFoot];
      if (side) card.dataset.foot = side;
      else delete card.dataset.foot;
      if (!feet.camera.ready) return;
      label(readyForRound ? 'Mirror on · Feet in view' : !frame.visible.every(Boolean)
        ? 'Step back · Both shoes must be in view' : frame.issue || 'Stand still to sync');
      if (!previous && readyForRound) onFeetReady();
    },
  });
  feet.camera.input.mirrorTouches = true;
  feet.panel.querySelector('[data-rest]').textContent = 'Reset standing position';
  function stop() {
    generation++;
    releaseAudio();
    feet.stop();
    setup.hidden = true;
  }
  return {
    stop,
    get sampleNumber() { return sampleNumber; },
    get readyForRound() { return readyForRound; },
    get active() { return !!feet.camera.stream; },
    async setCamera(deviceId) {
      const video = deviceId ? {...FOOT_VIDEO, deviceId:{exact:deviceId}} : FOOT_VIDEO;
      const current = generation;
      const stream = await navigator.mediaDevices.getUserMedia({audio:false,video});
      if (current !== generation) { stream.getTracks().forEach(t => t.stop()); return; }
      await feet.camera.start(() => Promise.resolve(stream));
      if (!feet.camera.stream && current === generation) throw new Error('Camera could not start. Choose another camera.');
    },
    async getMicrophone(withCamera, micId, cameraId) {
      const audioInput = micId ? {...audio,deviceId:{exact:micId}} : audio;
      const videoInput = cameraId ? {...FOOT_VIDEO,deviceId:{exact:cameraId}} : FOOT_VIDEO;
      if (!withCamera) return navigator.mediaDevices.getUserMedia({audio:audioInput, video:false});
      stop();
      const current = generation;
      const stream = await navigator.mediaDevices.getUserMedia({audio:audioInput, video:videoInput});
      const mic = stream.getAudioTracks()[0], video = stream.getVideoTracks()[0];
      if (current !== generation || !mic || !video) {
        stream.getTracks().forEach(track=>track.stop());
        throw new Error(current !== generation ? 'Training setup was cancelled.' : 'Choose voice only or manual practice if one device is unavailable.');
      }
      mic.enabled = false;
      pendingAudio = mic;
      setup.hidden = false;
      await feet.camera.start(() => Promise.resolve(new MediaStream([video])));
      if (current !== generation) { stream.getTracks().forEach(track=>track.stop()); throw new Error('Training setup was cancelled.'); }
      pendingAudio = null;
      return new MediaStream([mic]);
    },
    startPractice() {
      const video = feet.camera.video;
      if (video.srcObject && video.paused) void video.play().catch(() => {});
    },
  };
}
