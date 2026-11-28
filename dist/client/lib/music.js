const buffers=new Map();
export class Groove {
  constructor(track){this.track=track;this.ctx=new AudioContext({latencyHint:'interactive'});this.master=this.ctx.createGain();this.master.gain.value=.65;this.master.connect(this.ctx.destination);this.muted=false;}
  tone(at,freq,duration,volume,type='sine',endFreq){const o=this.ctx.createOscillator(),g=this.ctx.createGain();o.type=type;o.frequency.setValueAtTime(freq,at);if(endFreq)o.frequency.exponentialRampToValueAtTime(endFreq,at+duration);g.gain.setValueAtTime(.001,at);g.gain.exponentialRampToValueAtTime(Math.max(.002,volume),at+.008);g.gain.exponentialRampToValueAtTime(.001,at+duration);o.connect(g);g.connect(this.master);o.start(at);o.stop(at+duration+.01);}
  async start(durationMs=60000,loop=false){
    await this.ctx.resume();
    let buffer=buffers.get(this.track.id);
    if(!buffer){const response=await fetch(this.track.url,{signal:AbortSignal.timeout(120000)});if(!response.ok)throw new Error('Track could not load.');buffer=await this.ctx.decodeAudioData(await response.arrayBuffer());buffers.set(this.track.id,buffer);}
    if(this.ctx.state==='closed')return;
    const beat=60/this.track.bpm;this.origin=this.ctx.currentTime+.15+4*beat;
    for(let i=-4;i<0;i++)this.tone(this.origin+i*beat,i===-1?880:440,.07,.18);
    const song=this.ctx.createBufferSource();song.buffer=buffer;song.loop=loop;const gain=this.ctx.createGain();gain.gain.value=.72;song.connect(gain);gain.connect(this.master);if(!loop){gain.gain.setValueAtTime(.72,this.origin+durationMs/1000-.2);gain.gain.linearRampToValueAtTime(.001,this.origin+durationMs/1000);}song.start(this.origin);if(!loop)song.stop(this.origin+durationMs/1000);this.song=song;
  }
  now(){return(this.ctx.currentTime-this.origin)*1000;}
  timeAt(performanceTime){return this.now()+performanceTime-performance.now();}
  hit(perfect,ball){const at=this.ctx.currentTime,freq=ball?.tone??520;this.tone(at,perfect?freq*1.27:freq,.12,.24,'sine',freq*.65);this.tone(at+.055,perfect?990:780,.18,.15,'sine');}
  miss(){this.tone(this.ctx.currentTime,150,.15,.13,'triangle',90);}
  mute(value){this.muted=value;this.master.gain.setTargetAtTime(value?0:.65,this.ctx.currentTime,.03);}
  pause(){return this.ctx.suspend();}
  resume(){return this.ctx.resume();}
  close(){if(this.ctx.state!=='closed')return this.ctx.close();}
}
