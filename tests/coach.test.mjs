import {RoundFeedback} from '../dist/client/lib/round-feedback.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceSession} from '../worker/index.js';
import {PACES, adjacentPace, GuidedSession, practicePlan, sessionAt} from '../dist/client/lib/guided-session.js';

test('each repeat takes exactly one preset step and clamps at the boundary', () => {
  assert.deepEqual(PACES.map(p => adjacentPace(p.id, -1).bpm), [40, 40, 60]);
  assert.deepEqual(PACES.map(p => adjacentPace(p.id, 0).bpm), [40, 60, 80]);
  assert.deepEqual(PACES.map(p => adjacentPace(p.id, 1).bpm), [60, 80, 80]);
});

test('the 15-second practice round starts after a five-second count-in', () => {
  const plan = practicePlan({pace:'slow'});
  assert.equal(sessionAt(4.99, plan).cue, null);
  assert.equal(sessionAt(5, plan).cue, 'Left');
  assert.equal(sessionAt(6.5, plan).cue, 'Right');
  const clock = {currentTime:140}, session = new GuidedSession(clock, plan);
  session.start();
  clock.currentTime += 20;
  assert.deepEqual([session.snapshot().complete,session.snapshot().practiceSeconds], [true,15]);
});

const origin = 'https://example.test';
const offer = (originHeader=origin, body='v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n') =>
  new Request(origin + '/api/coach/session', {method:'POST', headers:{Origin:originHeader, 'Content-Type':'application/sdp'}, body});

test('the Live endpoint controls the model, tool schema, and credentials', async () => {
  let called = false;
  const response = await createVoiceSession(offer(), {OPENAI_API_KEY:'server-only-example'}, async (url, request) => {
    called = true;
    assert.equal(url, 'https://api.openai.com/v1/live/sessions');
    assert.equal(request.headers.Authorization, 'Bearer server-only-example');
    const {session, transport} = JSON.parse(request.body);
    assert.equal(session.model, 'gpt-live-1.1');
    assert.equal(session.store, false);
    assert.equal(session.delegation.responses.tools[0].name, 'drill_control');
    assert.ok(session.delegation.responses.tools[0].parameters.properties.action.enum.includes('faster'));
    assert.equal(transport.type, 'webrtc');
    return Response.json({transport:{type:'webrtc', sdp:'answer'}, session:{id:'private'}, extra:'server-only-example'});
  });
  assert.ok(called); assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), {sdp:'answer'});
});
test('a cross-origin request, missing key, video offer or upstream rejection cannot start coaching', async () => {
  assert.equal((await createVoiceSession(offer('https://elsewhere.test'), {})).status,403);
  assert.equal((await createVoiceSession(offer(), {})).status,503);
  assert.equal((await createVoiceSession(offer(origin, 'v=0\r\nm=audio 9\r\nm=video 9'), {OPENAI_API_KEY:'x'})).status,400);
  const failed = await createVoiceSession(offer(), {OPENAI_API_KEY:'x'}, () => new Response('sensitive upstream message', {status:401}));
  assert.equal(failed.status,502);
  assert.doesNotMatch(await failed.text(), /sensitive/);
});

test('arcade setup exposes a dedicated audio-only start command', async () => {
  const request=new Request(origin+'/api/arcade/session',offer());
  const response=await createVoiceSession(request,{OPENAI_API_KEY:'server-only-example'},async(_url,init)=>{
    const {session}=JSON.parse(init.body);
    const tools=session.delegation.responses.tools;
    assert.deepEqual(tools.map(tool=>tool.name),['arcade_control']);
    assert.deepEqual(tools[0].parameters.properties.action.enum,['start']);
    return Response.json({transport:{type:'webrtc',sdp:'answer'}});
  });
  assert.equal(response.status,201);
});

test('mid-round encouragement uses two sustained mirrored sides and speaks once', () => {
  const live = new RoundFeedback();
  for (const [time,side] of [[1,'left'],[1.2,'left'],[3,'right'],[3.2,'right']]) assert.equal(live.observe(time,side,time),null);
  assert.equal(live.observe(5.5,null,5.5),'mirrored');
  assert.equal(live.observe(9,'right',9),null);
  for (const samples of [[],[[1,'left'],[2,'left']],[[1,'left'],[1.1,'right'],[1.2,null]]]) {
    const report = new RoundFeedback();
    for (const [time,side] of samples) report.observe(time,side,time);
    assert.equal(report.observe(5.5,null,5.5),'steady');
  }
});
