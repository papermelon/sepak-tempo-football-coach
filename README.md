# Sepak Tempo: Football Coach

A football rolls out of reach in the middle of practice. Tell Coach what happened and the next round starts at an easier pace. Bring a ball and leave enough space for a short pass between your feet. [Play Football Coach](https://sepaktempo.lotusroot.chatgpt.site/football-coach.html) · [Play the original arcade](https://sepaktempo.lotusroot.chatgpt.site/)

The one-second Coach introduction was generated through the paid Seedance API using the team’s original clay portrait.

This snapshot matches published **Site version 16**, source `86683db501b43dcf67498bb2b75d3b7338efe8cc`.

## Try one round

1. Choose **Play demo with sound** to see Coach plant one foot and pass the ball across with the inside of the other. You can also skip straight to practice.
2. At **Comfortable · 60**, choose **Start training** and allow the camera and microphone. Step back until your head, shoes and ball fit in the live view. Stand still to sync your avatar. Say **“start”** or choose **Start round**. If you say “start” before both shoes are visible, Coach asks you to step back and remembers to start the count-in when you are in frame. For voice-only or button controls, open **Other ways to practise**.
3. After the five-second count-in, follow the spoken “Left” and “Right” cues for 15 seconds. When Coach asks how it felt and **Listening · GPT Live** appears, say **“The ball keeps getting away from me.”** The pace drops to **Slow · 40**. Coach asks you to keep each touch short, leaves one beat, then starts the next count-in.
4. Say **“pause”** during practice and **“resume”** to continue that round. Between rounds, **“repeat”** keeps the pace and **“stop”** finishes the session. Asking for an easier pace at 40 gets a cue acknowledging the lower limit.

Open **Camera and audio settings** to select a camera or microphone, mute either side of the conversation, or play a speaker test tone. A level meter shows whether the microphone picks up sound. The listening status shows which commands are available, and an on-screen receipt reports the result. Supported browsers can route audio to another speaker or headset. Other browsers use the device’s sound output settings.

During the drill, Coach gives one short encouragement. Between rounds, “faster” selects the next pace preset, up to 80 cues per minute.

Camera frames stay in the browser. Foot movement and shoulder shifts animate the avatar. GPT Live acts on the player's speech, and the timer measures practice time.

## Hackathon contribution

**Before 28 November 2026**, Sepak Tempo had a playable clay football arcade with art, music, keyboard, touch and camera inputs, and scoring. An existing local practice prototype supplied the alternating inside-touch drill, Web Audio clock, foot-lift tracking and the 40, 60 and 80 cues-per-minute presets.

**During the Voice AI hackathon**, we built Football Coach around 15-second rounds. We added the animated Coach introduction, narrated clay demonstration, spoken left/right cues, camera calibration and voice controls for starting, pausing, resuming and adapting the next round. GPT Live interprets a request over WebRTC and calls the drill control. The browser applies the same pace controls as the buttons, plays the appropriate cue in a pre-rendered AI voice, and times the next count-in from the end of that cue.

Arcade also gained hands-free starts during the hackathon. It reuses the local foot tracker for Keep-ups and Vs computer. With feet in frame, players can say “start round” or “start match” and play with the virtual ball.

## Run locally

Use Node.js 22.18 or newer, npm and curl. The first build downloads two versioned Google MediaPipe models and verifies their SHA-256 checksums.

```sh
npm ci
npm run build
npm test
npm run dev
```

Open Football Coach at [localhost:4178/football-coach.html](http://localhost:4178/football-coach.html) or the arcade at [localhost:4178](http://localhost:4178/). Manual rounds and the automated tests run without credentials.

For live speech, set the server environment variable `OPENAI_API_KEY` to your own key for a project with GPT Live access, then start the local server. The server creates the voice session. The browser receives the WebRTC session description. Supply the value in the server environment as shown below.

```sh
OPENAI_API_KEY='<your-server-side-key>' npm run dev
```

The separate Inworld microphone test in this release uses the optional server variable `INWORLD_API_KEY` (placeholder `<your-inworld-key>`). The Football Coach walkthrough uses GPT Live.

## Browser checks

With the built app running locally, use a second terminal. The drill check simulates GPT Live tool calls and uses real browser audio and timers. The introduction check covers the animated portrait, reduced motion, the two animated touches and manual start.

```sh
npx playwright install chromium
COACH_URL=http://127.0.0.1:4178 node scripts/check-coach.mjs
COACH_URL=http://127.0.0.1:4178 node scripts/check-coach-demo.mjs
```

## Source and credits

The editable browser application lives in `dist/client/`. The build compiles the original rhythm engine from `src/legacy/`, installs the vision runtime and prepares the voice Worker from `worker/index.js`. Asset credits identify the authors, source material, edits and third-party licenses. [Attribution](ATTRIBUTION.md)
