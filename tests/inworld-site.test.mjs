import assert from 'node:assert/strict';
import test from 'node:test';
import {createDrillProbe, sessionUpdate} from '../dist/client/lib/inworld-drill.js';
import worker, {inworldSignaling} from '../worker/index.js';

const finalTranscript = transcript => ({type: 'conversation.item.input_audio_transcription.completed', transcript});

test('automatic replies are off and the session registers zero tools', () => {
  assert.equal(sessionUpdate.session.audio.input.turn_detection.create_response, false);
  assert.equal(sessionUpdate.session.providerData.auto_tool_response, false);
  assert.equal(sessionUpdate.session.tools, undefined);
});

for (const utterance of ['“SLOWER, please!”', '  THE ball keeps getting away from me.  ']) {
  test('one final whole-phrase match confirms one pace change and one cue', () => {
    const sent = [];
    const trace = [];
    const receive = createDrillProbe({
      send: event => {
        sent.push(event);
        trace.push(event.type);
      },
      ready: bpm => trace.push(bpm),
      heard: text => trace.push(text),
      changed: (from, to) => trace.push([from, to]),
      spoken: seconds => trace.push(seconds),
    });
    const transcript = finalTranscript(utterance);
    receive(transcript);
    receive({type: 'session.updated'});
    receive({type: 'session.updated'});
    receive({type: 'conversation.item.input_audio_transcription.delta', delta: utterance});
    for (const unrelated of ['slower', 'Go slower please', 'Slower please, then faster.',
      'The ball keeps getting away from me when I hurry.', '', undefined]) {
      receive(finalTranscript(unrelated));
    }
    assert.deepEqual(trace, [60]);

    receive(transcript);
    receive(transcript);
    receive(finalTranscript('Slower please.'));
    assert.deepEqual(sent.map(event => event.type), ['response.speak']);
    const [speak] = sent;
    assert.match(speak.text, /forty cues per minute/);
    const ack = {type: 'response.speak.acknowledged', request_event_id: speak.event_id, accepted: true, response_id: 'cue'};
    const done = {type: 'response.done', response: {id: 'cue', status: 'completed', usage: {tts: {audio_seconds: 5.2}}}};
    receive(ack);
    receive(ack);
    receive({...done, response: {...done.response, id: 'unrelated'}});
    receive(done);
    receive(done);
    receive(transcript);
    assert.deepEqual(trace, [60, utterance, [60, 40], 'response.speak', 5.2]);
  });
}

const origin = 'https://sepak.test';
const key = {INWORLD_API_KEY:'server-only-test'};
const offer = 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\n';
const session = (body, from = origin) => new Request(origin + '/api/inworld/session', {
  method:'POST', headers:{Origin:from, 'Content-Type':'application/sdp'}, body,
});

test('Sites Worker relays voice signaling and returns only public STUN URLs and the SDP answer', async () => {
  const calls = [];
  const answer = offer.replace('111', '109');
  const relay = async (url, options) => {
    calls.push(url);
    assert.equal(options.headers.Authorization, 'Basic server-only-test');
    if (url.endsWith('/ice-servers')) return Response.json({ice_servers:[
      {urls:['stun:example.test']}, {urls:['turn:example.test'], username:'private', credential:'test'},
    ]});
    assert.equal(options.body, offer);
    return new Response(answer, {headers:{'X-Private':'test'}});
  };
  const ice = await inworldSignaling(new Request(origin + '/api/inworld/ice'), key, relay);
  assert.deepEqual(await ice.json(), [{urls:['stun:example.test']}]);
  const reply = await inworldSignaling(session(offer), key, relay);
  assert.equal(await reply.text(), answer);
  assert.equal(reply.headers.get('X-Private'), null);
  assert.equal(reply.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(calls, ['https://api.inworld.ai/v1/realtime/ice-servers', 'https://api.inworld.ai/v1/realtime/calls']);
});

test('hosted endpoints reject invalid requests before contacting either provider', async () => {
  const ice = new Request(origin + '/api/inworld/ice');
  for (const [req, env, expected] of [
    [ice, {}, 503], [session(offer), {}, 503], [session(offer, 'https://other.test'), key, 403],
    [session(offer + 'm=video 9\r\n'), key, 400], [session('x'.repeat(64_001)), key, 413],
    [new Request(origin + '/api/inworld/session'), key, 405],
  ]) {
    assert.equal((await worker.fetch(req, env)).status, expected);
  }
});
