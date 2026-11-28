const actions = {
  start: 'The player says start, ready, resume, or continue. Begin from the setup screen or resume a paused round.',
  pause: 'The player asks to pause, wait, or take a break during the round.',
  easier: 'The player reports losing control of the ball, touches going too far, or asks to slow down.',
  faster: 'The player asks to go faster, pick up the pace, or increase the tempo for the next round.',
  help: 'The player asks for the drill instructions or what to do with the ball.',
  repeat: 'The player asks to repeat the round at the current pace.',
  stop: 'The player asks to stop practice or end the session.',
};

const session = {
  model: 'gpt-live-1.1',
  audio: {output: {voice: 'vesper'}},
  store: false,
  wake_policy: {type: 'speech'},
  // Keep inference awake across the 20-second drill and its spoken handoff.
  idle_timeout_s: 45,
  instructions: [
    'You are the English-speaking voice of Sepak Tempo Football Coach for one real-ball alternating inside-touch drill.',
    'Wait for the player to speak. Listen for start, pause, resume or stop before or during a round. Delegate resume as start. You cannot see or assess movement.',
    'When the ball gets away, touches are too big, or they request an easier pace, delegate to adjust the drill immediately.',
    'Between rounds, delegate faster for requests like let’s go faster, and delegate repeat or stop when requested. Delegate each request once. Ignore background sounds, count-in beats and the coach voice. Remain silent, the app confirms the result.',
    'The app plays the practical cue aloud, confirms the actual pace and controls the count-in. Do not speak over it or repeat the confirmation.',
    'Delegate help when asked how to play. Never speak aloud, even after a tool response. The client supplies the coach voice.',
  ].join(' '),
  delegation: {type: 'responses', responses: {
    model: 'gpt-6-luna',
    instructions: 'Use one matching drill_control action per spoken request. Interpret a report of losing control or long touches as easier. Use faster for an increase in speed, even when the current pace is unknown to you. The app checks the upper limit. Use repeat for a request to repeat at the current pace. Use help for questions about equipment and instructions. Ignore unrelated speech. After a tool result, finish without a second call. The app speaks the cue and displays the real result.',
    tools: [{type:'function', name:'drill_control', strict:true,
      description: Object.entries(actions).map(([key, explanation]) => key + ' — ' + explanation).join(' '),
      parameters: {type:'object', properties:{action:{type:'string', enum:Object.keys(actions)}}, required:['action'], additionalProperties:false},
    }],
    tool_choice: 'auto', parallel_tool_calls: false,
  }},
  client: {data_channel: {allowed_client_events: ['response.item.create','response.create','session.close']}},
};

const arcadeSession = {
  ...session,
  idle_timeout_s:10,
  instructions: 'Listen for the player explicitly asking to start or resume their arcade round or match. Delegate that command once. Stay silent. Ignore other conversation, negations and questions.',
  delegation: {type:'responses', responses: {
    model:'gpt-6-luna',
    instructions:'Only call arcade_control when the player asks to start or resume playing. “Start round” and “start match” are explicit requests. Ignore unrelated or negative statements. Finish after one tool call.',
    tools:[{type:'function',name:'arcade_control',description:'Start the selected arcade game when feet are ready.',strict:true,
      parameters:{type:'object',properties:{action:{type:'string',enum:['start']}},required:['action'],additionalProperties:false}}],
    tool_choice:'auto',parallel_tool_calls:false,
  }},
};

const json = (body, status) => Response.json(body, {status, headers:{'Cache-Control':'no-store'}});
const windows = new Map();

function allowSession(ip, now) {
  for (const [key, window] of windows) if (now >= window.until) windows.delete(key);
  const window = windows.get(ip) ?? {until:now + 60_000, count:0};
  if (window.count >= 6 || windows.size >= 2000) return false;
  window.count++;
  windows.set(ip, window);
  return true;
}

async function readAudioOffer(request, key, unavailable, provider) {
  if (request.method !== 'POST') return json({error:'Use the microphone button to connect.'}, 405);
  if (request.headers.get('Origin') !== new URL(request.url).origin) return json({error:'Open Football Coach on this Site.'}, 403);
  if (!request.headers.get('Content-Type')?.startsWith('application/sdp')) return json({error:'Audio offer required.'}, 415);
  if (!key) return json({error:unavailable}, 503);
  if (Number(request.headers.get('Content-Length')) > 64_000) return json({error:'Audio offer too large.'}, 413);
  const reader = request.body?.getReader();
  if (!reader) return json({error:'Audio offer required.'}, 400);
  const decoder = new TextDecoder();
  let bytes = 0, sdp = '';
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > 64_000) { await reader.cancel(); return json({error:'Audio offer too large.'}, 413); }
    sdp += decoder.decode(value, {stream:true});
  }
  sdp += decoder.decode();
  if (!sdp.startsWith('v=0') || !/^m=audio /m.test(sdp) || /^m=video /m.test(sdp)) return json({error:'Audio-only offer required.'}, 400);
  if (!allowSession(provider + ':' + (request.headers.get('CF-Connecting-IP') || 'local'), Date.now())) return json({error:'Too many voice connections. Try again in a minute.'}, 429);
  return sdp;
}

export async function createVoiceSession(request, env, upstream = fetch) {
  const arcade = new URL(request.url).pathname === '/api/arcade/session';
  const sdp = await readAudioOffer(request, env.OPENAI_API_KEY, arcade ? 'Voice start is unavailable. Use the Start button.' : 'Live voice is not configured yet. You can use the pace buttons.', 'gpt');
  if (sdp instanceof Response) return sdp;
  try {
    const reply = await upstream('https://api.openai.com/v1/live/sessions', {
      method:'POST', signal: AbortSignal.timeout(20_000),
      headers: {'Content-Type':'application/json', Authorization:'Bearer ' + env.OPENAI_API_KEY},
      body: JSON.stringify({session:arcade ? arcadeSession : session, transport:{type:'webrtc', sdp}}),
    });
    if (!reply.ok) return json({error:reply.status === 429 ? 'Voice capacity is busy. Try again shortly.' : 'GPT Live could not start. You can use the pace buttons.'}, reply.status === 429 ? 429 : 502);
    const body = await reply.json();
    if (body.transport?.type !== 'webrtc' || typeof body.transport.sdp !== 'string') throw new Error('Missing answer');
    return json({sdp:body.transport.sdp}, 201);
  } catch {
    return json({error:'Voice connection interrupted. Try again or use the pace buttons.'}, 502);
  }
}

export async function inworldSignaling(request, env, upstream = fetch) {
  const url = new URL(request.url);
  const ice = url.pathname === '/api/inworld/ice';
  const key = env.INWORLD_API_KEY;
  const unavailable = 'Inworld voice is not configured on this Site.';
  const headers = {Authorization: 'Basic ' + key};
  const options = {headers, redirect: 'error', signal: AbortSignal.timeout(12_000)};
  if (ice) {
    if (request.method !== 'GET') return json({error:'Use GET for ICE configuration.'}, 405);
    if (request.headers.get('Sec-Fetch-Site') === 'cross-site' ||
        (request.headers.has('Origin') && request.headers.get('Origin') !== url.origin)) {
      return json({error:'Open the Inworld test on this Site.'}, 403);
    }
    if (!key) return json({error:unavailable}, 503);
    if (!allowSession('ice:' + (request.headers.get('CF-Connecting-IP') || 'local'), Date.now())) {
      return json({error:'Too many Inworld connections. Try again in a minute.'}, 429);
    }
  } else {
    const sdp = await readAudioOffer(request, key, unavailable, 'inworld');
    if (sdp instanceof Response) return sdp;
    headers['Content-Type'] = 'application/sdp';
    Object.assign(options, {method:'POST', body:sdp});
  }

  try {
    const result = await upstream('https://api.inworld.ai/v1/realtime/' + (ice ? 'ice-servers' : 'calls'), options);
    if (!result.ok) return json({error:'Inworld ' + (ice ? 'ICE' : 'call') + ' returned HTTP ' + result.status + '.'}, 502);
    if (ice) {
      const {ice_servers} = await result.json();
      const urls = (ice_servers ?? []).flatMap(server => server.urls).filter(url => /^stuns?:/.test(url));
      return json(urls.length ? [{urls}] : [], 200);
    }
    const answer = await result.text();
    if (!answer.startsWith('v=0')) return json({error:'Inworld did not return an SDP answer.'}, 502);
    return new Response(answer, {headers:{'Content-Type':'application/sdp', 'Cache-Control':'no-store'}});
  } catch {
    return json({error:'Inworld ' + (ice ? 'ICE lookup' : 'session setup') + ' failed.'}, 502);
  }
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (path === '/api/inworld/ice' || path === '/api/inworld/session') return inworldSignaling(request, env);
    if (path === '/api/coach/session' || path === '/api/arcade/session') return createVoiceSession(request, env);
    return env.ASSETS.fetch(request);
  },
};
