import {adjacentPace, PACES} from './guided-session.js';

const startPace = PACES[1];
const cueRequest = 'sepak-confirmed-cue';
const slowRequests = new Set(['slower please', 'the ball keeps getting away from me']);

export const sessionUpdate = {
  type: 'session.update',
  session: {
    type: 'realtime',
    output_modalities: ['audio'],
    audio: {
      input: {
        transcription: {model: 'inworld/inworld-stt-1', language: 'en'},
        turn_detection: {
          type: 'semantic_vad', eagerness: 'high', create_response: false, interrupt_response: false,
        },
      },
      output: {model: 'inworld-tts-2', voice: 'Clive'},
    },
    providerData: {auto_tool_response: false},
  },
};

export function createDrillProbe({send, ready, heard, changed, spoken, ignored = () => {}}) {
  let phase = 'setup';
  let cueResponseId;

  return function receive(event) {
    if (event.type === 'error') {
      throw new Error('Inworld: ' + (event.error?.message ?? event.error?.code ?? 'unknown error'));
    }
    if (event.type === 'session.updated' && phase === 'setup') {
      phase = 'listening';
      ready(startPace.bpm);
    }
    if (phase === 'listening' && event.type === 'conversation.item.input_audio_transcription.completed') {
      const phrase = event.transcript?.toLowerCase().replace(/\p{P}+/gu, ' ').replace(/\s+/g, ' ').trim();
      if (!slowRequests.has(phrase)) {
        if (phrase) ignored(event.transcript);
        return;
      }

      phase = 'speaking';
      heard(event.transcript);
      const pace = adjacentPace(startPace.id, -1);
      changed(startPace.bpm, pace.bpm);
      send({
        type: 'response.speak',
        event_id: cueRequest,
        text: 'Use the inside of your foot and keep each touch short. Let’s try that at forty cues per minute.',
      });
    }
    if (phase === 'speaking') {
      if (!cueResponseId && event.type === 'response.speak.acknowledged' && event.request_event_id === cueRequest) {
        if (!event.accepted || !event.response_id) throw new Error('Inworld rejected the confirmation cue.');
        cueResponseId = event.response_id;
      }
      if (event.type === 'response.done' && cueResponseId && event.response.id === cueResponseId) {
        if (event.response.status !== 'completed' || !(event.response.usage?.tts?.audio_seconds > 0)) {
          throw new Error('Inworld did not complete audio synthesis.');
        }
        phase = 'done';
        spoken(event.response.usage.tts.audio_seconds);
      }
    }
  };
}
