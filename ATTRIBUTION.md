# Attribution

**Art and animation.** The Sepak Tempo team created the clay athlete, courts and Coach portrait using OpenAI image generation. The team drew the ball icons and animated the inside touches using matched clay poses, a separate ball and court artwork. The opening glance uses BytePlus Seedance 2.0 Mini, rendered through the paid ModelArk API from the team's Coach portrait and adapted to an animated WebP. [Seedance model](https://docs.byteplus.com/en/docs/ModelArk/seedance-2-0) · [ModelArk service terms](https://docs.byteplus.com/en/docs/legal/docs-service-specific-terms)

**Coach audio.** The English narration, pace calls and responses were scripted for the drill and generated using OpenAI GPT Live 1.1 with the Vesper voice. The app plays these audio assets when the corresponding drill action occurs. [Coach audio sources](dist/client/audio/coach/SOURCES.md)

**Arcade music.** “Sneaky Snitch,” “Life of Riley” and “Monkeys Spinning Monkeys” are by Kevin MacLeod and used under Creative Commons Attribution 4.0 International. The game uses 60-second excerpts, aligned to the beat and re-encoded with a short fade. The project synthesizes its own hit and miss sounds. [Track sources and edit details](dist/client/audio/CREDITS.md) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

**Fonts.** Barlow Condensed SemiBold is by the Barlow Project Authors under the SIL Open Font License 1.1. Permanent Marker is by Font Diner, Inc. under Apache License 2.0. [Barlow license](dist/client/fonts/BarlowCondensed-OFL.txt) · [Permanent Marker license](dist/client/fonts/PermanentMarker-LICENSE.txt)

**Camera tracking.** The build installs Google's MediaPipe Tasks Vision JavaScript and WebAssembly runtime from npm. It downloads Google's Hand Landmarker and Pose Landmarker Lite models for local inference. [MediaPipe source](https://github.com/google-ai-edge/mediapipe) · [Runtime license](dist/client/vendor/Apache-2.0.txt) · [Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) · [Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker)
