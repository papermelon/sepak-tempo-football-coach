import {createDrillProbe, sessionUpdate} from './inworld-drill.js';

const start = document.querySelector('#start');
const stop = document.querySelector('#stop');
const status = document.querySelector('#status');
const pace = document.querySelector('#pace');
const events = document.querySelector('#events');
const audio = document.querySelector('#audio');
const last = document.querySelector('#last-transcript');
const cues = document.querySelector('#cues');
const tools = document.querySelector('#tools');
let run;

function deadline(current, ms, message) {
  clearTimeout(current.timer);
  current.timer = setTimeout(() => disconnect(current, message), ms);
}

function log(text) {
  const item = document.createElement('li');
  item.textContent = text;
  events.append(item);
}

function disconnect(current, message) {
  if (run !== current) return;
  run = null;
  current.abort.abort();
  clearTimeout(current.timer);
  current.mic?.stop();
  current.peer?.close();
  audio.srcObject = null;
  start.disabled = false;
  stop.disabled = true;
  status.textContent = message;
}

async function request(path, options, current) {
  const response = await fetch(path, {...options, signal: current.abort.signal});
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}));
    throw new Error(detail.error || 'Signaling returned HTTP ' + response.status + '.');
  }
  return response;
}

start.onclick = async () => {
  const current = {abort: new AbortController()};
  run = current;
  start.disabled = true;
  stop.disabled = false;
  events.replaceChildren();
  last.textContent = 'Waiting for speech';
  cues.textContent = tools.textContent = '0';
  pace.textContent = '60';
  status.textContent = 'Connecting to Inworld';
  const fail = error => disconnect(current, status.textContent + ' — ' + error.message);
  deadline(current, 45_000, 'Could not finish connecting to Inworld in 45 seconds.');

  try {
    const config = await request('/api/inworld/ice', {}, current);
    const iceServers = await config.json();
    if (run !== current) return;
    status.textContent = 'Waiting for microphone access';
    const stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true}});
    const [mic] = stream.getAudioTracks();
    if (run !== current) {
      mic.stop();
      return;
    }
    status.textContent = 'Connecting microphone to Inworld';
    current.mic = mic;
    mic.enabled = false;
    const peer = new RTCPeerConnection({iceServers});
    current.peer = peer;
    peer.addTrack(mic, stream);
    const channel = peer.createDataChannel('oai-events');
    const send = event => {
      channel.send(JSON.stringify(event));
      if (event.type === 'response.speak') cues.textContent = String(Number(cues.textContent) + 1);
    };

    peer.ontrack = event => {
      if (run !== current) return;
      audio.srcObject = new MediaStream([event.track]);
      audio.play().catch(() => run === current && log('Press Play on the audio control to hear the cue.'));
    };
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'failed') fail(new Error('WebRTC connection failed.'));
    };
    channel.onopen = () => send(sessionUpdate);
    channel.onclose = () => disconnect(current, 'Realtime connection closed.');
    const receive = createDrillProbe({
      send,
      ready: bpm => {
        status.textContent = 'Listening';
        pace.textContent = bpm;
        deadline(current, 60_000, 'Listening timed out before a matching final transcript.');
        mic.enabled = true;
      },
      ignored: transcript => { last.textContent = transcript; },
      heard: transcript => {
        last.textContent = transcript;
        deadline(current, 20_000, 'The pace changed. Inworld did not finish the confirmation.');
        mic.stop();
        log('Inworld heard: ' + transcript);
      },
      changed: (from, to) => {
        pace.textContent = to;
        status.textContent = 'Waiting for the confirmation';
        log('Local pace: ' + from + ' → ' + to);
      },
      spoken: seconds => {
        status.textContent = 'Cue generated';
        deadline(current, Math.max(12_000, seconds * 1000 + 6000), 'Session finished');
        log('Inworld confirmation audio: ' + seconds.toFixed(2) + ' s');
      },
    });
    channel.onmessage = ({data}) => {
      if (run !== current) return;
      try {
        const event = JSON.parse(data);
        if (event.type?.startsWith('response.function_call_arguments.') ||
            event.item?.type === 'function_call' ||
            event.response?.output?.some(item => item.type === 'function_call')) {
          tools.textContent = '1';
          throw new Error('Unexpected model tool call. Test stopped.');
        }
        receive(event);
      } catch (error) {
        fail(error);
      }
    };

    await peer.setLocalDescription(await peer.createOffer());
    // The HTTP signaling exchange has no trickle ICE.
    await new Promise(resolve => {
      if (peer.iceGatheringState === 'complete') return resolve();
      const finish = () => {
        clearTimeout(timeout);
        peer.onicegatheringstatechange = null;
        resolve();
      };
      const timeout = setTimeout(finish, 3000);
      peer.onicegatheringstatechange = () => {
        if (peer.iceGatheringState === 'complete') finish();
      };
    });
    if (run !== current) return;
    const response = await request('/api/inworld/session', {
      method: 'POST',
      headers: {'Content-Type': 'application/sdp'},
      body: peer.localDescription.sdp,
    }, current);
    await peer.setRemoteDescription({type: 'answer', sdp: await response.text()});
  } catch (error) {
    fail(error);
  }
};

stop.onclick = () => disconnect(run, 'Disconnected');
addEventListener('pagehide', () => { if (run) disconnect(run, 'Disconnected'); });
