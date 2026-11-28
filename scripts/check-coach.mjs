// Run against a local preview. GPT Live events are simulated; audio and the timers run in real time.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
const {chromium} = await import(process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE) : 'playwright');
const origin = process.env.COACH_URL || 'http://127.0.0.1:4188';
const browser = await chromium.launch({channel:process.env.CHROMIUM_CHANNEL || undefined, args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
const context = await browser.newContext({viewport:{width:390,height:844},permissions:['camera','microphone']});
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
const evidence = '.local/evidence';
await mkdir(evidence,{recursive:true});

try {
  await page.addInitScript(() => {
    const observed = window.fixture = {sent:[], marks:[], tracks:[]};
    const Original = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Original {
      createDataChannel() {
        const channel = {readyState:'open', send:raw => observed.sent.push(JSON.parse(raw)), close(){}};
        observed.receive = packet => channel.onmessage({data:JSON.stringify(packet)});
        return channel;
      }
      async setRemoteDescription() { observed.receive({type:'session.started'}); }
      addTrack(track,...rest) { observed.tracks.push(track); return super.addTrack(track,...rest); }
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(...args) {
      observed.marks.push({kind:'cue', t:performance.now()});
      this.addEventListener('ended', () => observed.marks.push({kind:'ended', t:performance.now()}));
      return start.apply(this,args);
    };
    const osc = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function(...args) {
      if (this.frequency.value === 320) observed.marks.push({kind:'count',t:performance.now()});
      return osc.apply(this,args);
    };
  });
  await page.route('**/api/coach/session', route => route.fulfill({status:201, contentType:'application/json',body:JSON.stringify({sdp:'fixture-answer'})}));
  await page.goto(origin + '/football-coach.html',{waitUntil:'domcontentloaded'});
  await page.screenshot({path:evidence+'/coach-mobile.png',fullPage:true});
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  assert.equal(await page.evaluate(() => window.fixture.tracks.length),0);
  await page.locator('#start-options summary').click();
  await page.locator('#voice-only').click();
  const phase = name => page.waitForFunction(value => document.querySelector('#pitch').dataset.phase === value, name, {timeout:32_000});
  const action = async (name, id, phrase) => page.evaluate(({name,id,phrase}) => {
    const receive = window.fixture.receive;
    receive({type:'session.input_transcript.delta',delta:phrase});
    receive({type:'session.delegation.created',delegation:{type:'delegation',id, target:'responses',response_id:'resp_'+id}});
    const call = {type:'response.event',delegation_id:id,event:{type:'response.output_item.done',item:{type:'function_call',call_id:id,name:'drill_control',arguments:JSON.stringify({action:name})}}};
    receive(call); receive(call);
  }, {name,id,phrase});
  await phase('armed');
  assert.equal(await page.evaluate(() => window.fixture.tracks[0].enabled),true);
  await action('start','start','Start the drill.');
  await phase('practice');
  await action('pause','pause','Pause.');
  await phase('paused');
  const frozen = await page.locator('#timer').innerText();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('#timer').innerText(),frozen);
  await action('start','resume','Resume.');
  await phase('practice');
  await phase('between');
  await page.evaluate(()=>window.fixture.marks.length=0);
  await action('easier','first','The ball keeps getting away from me.');
  await phase('cue');
  assert.match(await page.locator('#pace-readout').innerText(),/Slow · 40/);
  assert.equal(await page.evaluate(() => window.fixture.tracks[0].enabled),false);
  await phase('count-in');
  const timing = await page.evaluate(() => {
    const marks = window.fixture.marks, ended = marks.find(x => x.kind === 'ended');
    return marks.find(x => x.kind === 'count' && x.t > ended.t).t - ended.t;
  });
  assert.ok(timing >= 1450 && timing < 2500, 'gap in ms: '+timing);
  const results = () => page.evaluate(() => window.fixture.sent.filter(x => x.type === 'response.item.create').map(x => JSON.parse(x.item.output)).filter(x=>x.previousPace || x.status==='stopped'));
  assert.deepEqual((await results()).map(r=>[r.status,r.paceChanged,r.cuesPerMinute]),[['count_in_started',true,40]]);
  await page.screenshot({path:evidence+'/coach-repeat.png'});
  await phase('between');
  await action('easier','floor','Can we slow down again?');
  await phase('cue');
  assert.match(await page.locator('#message').innerText(),/already at the slowest/);
  await phase('count-in');
  assert.equal((await results())[1].paceChanged,false);
  await phase('between');
  await action('repeat','same','One more round.');
  await phase('count-in');
  assert.equal((await results())[2].selectedPace,'slow');
  await phase('between');
  for (const [index,bpm,changed] of [[3,60,true],[4,80,true],[5,80,false]]) {
    await action('faster','up'+index,'Let’s go faster.');
    await phase('cue');
    assert.match(await page.locator('#message').innerText(), changed ? /Up to/ : /already at the fastest/);
    await phase('count-in');
    const applied=(await results())[index];
    assert.deepEqual([applied.paceChanged,applied.cuesPerMinute],[changed,bpm]);
    await phase('between');
  }
  await action('stop','end','Stop.');
  await phase('stopped');
  await page.waitForFunction(() => window.fixture.tracks.every(t => t.readyState === 'ended'));
  assert.equal((await results()).at(-1).status,'stopped');
  console.log('Simulated Live calls, real browser playback: slower, floor, repeat, faster, ceiling and stop passed. Post-cue gap '+Math.round(timing)+' ms.');
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
