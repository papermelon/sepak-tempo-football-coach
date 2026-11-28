// Associate a tool call with the practice phase in which the player spoke.
export class LiveCoach {
  constructor({onReady, onFailure, onWords, onAction, getMicrophone, onTrack, onWindow, arcade = false}) {
    Object.assign(this, {onReady, onFailure, onWords, onAction, getMicrophone, onTrack, onWindow, arcade});
    this.abort = new AbortController();
    this.calls = new Set();
    this.windows = new Map();
    this.listening = null;
  }
  async connect() {
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection)
        throw new Error('Open this page in Safari or Chrome over HTTPS to use the microphone.');
      const stream = await this.getMicrophone();
      if (this.closed) { stream.getTracks().forEach(track => track.stop()); return; }
      this.stream = stream;
      const pc = this.pc = new RTCPeerConnection();
      for (const track of stream.getAudioTracks()) {
        track.enabled = false;
        track.onended = () => this.fail('The microphone disconnected. Tap to reconnect.');
        this.sender = pc.addTrack(track, stream);
        this.onTrack?.(track);
      }
      // Local timed coaching clips are the only audio sent to the speakers.
      pc.ontrack = ({track}) => { track.enabled = false; };
      pc.onconnectionstatechange = () => {
        if (['disconnected','failed','closed'].includes(pc.connectionState)) this.fail('Live voice disconnected. You can reconnect or repeat manually.');
      };
      this.channel = pc.createDataChannel('oai-events');
      this.channel.onmessage = event => {
        let data;
        try { data = JSON.parse(event.data); } catch { return; }
        void this.handle(data).catch(() => this.fail('Voice control was interrupted. Tap to reconnect.'));
      };
      this.channel.onclose = () => this.fail('Voice connection closed. Tap to reconnect.');
      this.timeout = setTimeout(() => this.fail('The voice connection timed out. Tap to reconnect.'), 35_000);
      await pc.setLocalDescription(await pc.createOffer());
      if (pc.iceGatheringState !== 'complete') {
        await new Promise(resolve => {
          const done = () => { pc.removeEventListener('icegatheringstatechange', update); resolve(); };
          const update = () => { if (pc.iceGatheringState === 'complete') done(); };
          this.abort.signal.addEventListener('abort', done, {once:true});
          pc.addEventListener('icegatheringstatechange', update);
          update();
        });
      }
      if (this.closed) return;
      const response = await fetch(this.arcade ? '/api/arcade/session' : '/api/coach/session', {method:'POST', headers:{'Content-Type':'application/sdp'}, body:pc.localDescription.sdp, signal:this.abort.signal});
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Live voice could not connect.');
      if (!this.closed) await pc.setRemoteDescription({type:'answer', sdp:result.sdp});
    } catch (error) {
      this.fail(error.name === 'NotAllowedError' ? 'Device permission was declined. Choose voice only or use manual controls.' : error.message || 'Voice connection failed.');
    }
  }
  async replaceMicrophone(track) {
    if (!this.sender || this.closed) { track.stop(); return; }
    const previous = this.stream.getAudioTracks()[0];
    track.enabled = !!(this.ready && !this.userMuted && this.listening !== null);
    try { await this.sender.replaceTrack(track); }
    catch (error) { track.stop(); throw error; }
    if (this.closed) { track.stop(); return; }
    track.enabled = !!(this.ready && !this.userMuted && this.listening !== null);
    track.onended = () => this.fail('The microphone disconnected. Tap to reconnect.');
    this.stream = new MediaStream([track]);
    this.onTrack?.(track);
    previous.onended = null;
    previous.stop();
  }
  setMuted(muted) {
    this.userMuted = muted;
    this.windows.clear();
    this.setWindow(this.listening);
  }
  setWindow(windowId) {
    if (this.listening !== windowId) this.windows.clear();
    this.listening = windowId;
    const open = !this.closed && this.ready && !this.userMuted && windowId !== null;
    this.stream?.getAudioTracks().forEach(track => { track.enabled = !!open; });
    this.onWindow?.();
  }
  send(event) {
    if (this.channel?.readyState === 'open') this.channel.send(JSON.stringify(event));
  }
  async handle(packet) {
    if (packet.type === 'session.closed') {
      if (this.closed) this.release();
      else this.fail('The live session ended. Tap to reconnect.');
      return;
    }
    if (this.closed) return;
    if (this.userMuted && ['session.input_transcript.delta','session.delegation.created'].includes(packet.type)) return;
    if (packet.type === 'session.started') {
      clearTimeout(this.timeout);
      this.ready = true;
      this.timeout = setTimeout(() => this.fail('The voice session ended after ten minutes. Tap to reconnect.'), 600_000);
      this.onReady();
    } else if (packet.type === 'session.input_transcript.delta' && this.listening !== null && typeof packet.delta === 'string') {
      this.onWords(packet.delta);
    } else if (packet.type === 'session.delegation.created' && packet.delegation?.target === 'responses' && this.listening !== null) {
      this.windows.set(packet.delegation.id, this.listening);
    } else if (packet.type === 'response.event' && packet.event?.type === 'response.output_item.done') {
      const call = packet.event.item;
      if (call?.type !== 'function_call' || !call.call_id || this.calls.has(call.call_id)) return;
      this.calls.add(call.call_id);
      let result = {status:'ignored', reason:'No matching action in this listening window.'};
      let args;
      try { args = JSON.parse(call.arguments); } catch { /* Invalid tool arguments. */ }
      const toolName = this.arcade ? 'arcade_control' : 'drill_control';
      const actions = this.arcade ? ['start'] : ['easier','faster','repeat','stop','start','pause','help'];
      if (!this.userMuted && this.listening !== null && this.windows.get(packet.delegation_id) === this.listening && call.name === toolName &&
          args && Object.keys(args).length === 1 && actions.includes(args.action)) {
        result = await this.onAction(args.action);
      }
      if (this.closed) return;
      this.send({type:'response.item.create', item:{type:'function_call_output', call_id:call.call_id, output:JSON.stringify(result)}});
      this.send({type:'response.create'});
      if (result.status === 'stopped') this.close();
    } else if (packet.type === 'error' || packet.type === 'response.event' && packet.event?.type === 'response.failed') {
      this.fail('GPT Live could not complete the request. Reconnect or use the pace buttons.');
    }
  }
  fail(message) {
    if (this.closed) return;
    this.close();
    this.onFailure(message);
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.timeout);
    this.abort.abort();
    this.setWindow(null);
    this.stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });

    if (this.ready && this.channel?.readyState === 'open') {
      this.send({type:'session.close'});
      this.closeTimer = setTimeout(() => this.release(), 900);
    } else this.release();
  }
  release() {
    clearTimeout(this.closeTimer);
    this.channel?.close();
    this.pc?.close();
  }
}
