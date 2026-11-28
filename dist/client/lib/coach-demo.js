// Each low tap moves the open boot while the opposite sole stays on the court.
// Both key poses come from the same clay Coach. The camera and court stay fixed.
function pose(side) {
  const left = side === 'left';
  const body = left ? 'M0 0H540V474H265V710H0Z' : 'M0 0H540V710H262V474H0Z';
  const leg = left ? 'M265 474H540V710H265Z' : 'M0 474H262V710H0Z';
  return `
    <defs>
      <image id="coach-${side}" href="./assets/coach-touch-${side}.webp" width="540" height="710"/>
      <clipPath id="body-${side}"><path d="${body}"/></clipPath>
      <clipPath id="leg-${side}"><path d="${leg}"/></clipPath>
    </defs>
    <g id="pose-${side}">
      <g class="upper-body" clip-path="url(#body-${side})"><use href="#coach-${side}"/></g>
      <g class="tapping-leg"><g clip-path="url(#leg-${side})"><use href="#coach-${side}"/></g></g>
    </g>`;
}
const court = `
<svg viewBox="0 0 1200 675" role="img" aria-labelledby="coach-art-title coach-art-desc">
  <title id="coach-art-title">Coach demonstrates two short inside touches on the clay court</title>
  <desc id="coach-art-desc"></desc>
  <image href="./assets/coach-touch-court.webp" x="-183" y="-157.5" width="1568" height="882"/>
  <defs>
    <radialGradient id="ground-shadow">
      <stop stop-color="#50281b" stop-opacity=".61"/><stop offset="1" stop-color="#582f1c" stop-opacity="0"/>
    </radialGradient>
    <marker id="ball-direction" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3" markerHeight="3" orient="auto"><path d="M1 1L8 5 1 9" fill="none" stroke="#fff2d0" stroke-width="2"/></marker>
  </defs>
  <g transform="translate(407 39) scale(.73)">
    <ellipse cx="94" cy="675" rx="236" ry="34" transform="rotate(7 94 675)" fill="url(#ground-shadow)"/>
    <ellipse cx="274" cy="691" rx="169" ry="18" fill="url(#ground-shadow)"/>
    <g id="coach-weight">
      ${pose('left')}${pose('right')}
      <svg id="coach-transfer" viewBox="0 0 540 710" width="540" height="710" overflow="hidden">
        <image href="./assets/coach-weight-transfer.webp" width="2700" height="710"/>
      </svg>
    </g>
    <g id="touch-ball">
      <ellipse cy="39" rx="40" ry="8" fill="url(#ground-shadow)"/>
      <image x="-42" y="-42" width="84" height="84" href="./assets/coach-touch-ball.webp"/>
    </g>
  </g>
  <g class="contact-labels" font-family="Arial,sans-serif" font-weight="700" font-size="26" fill="#fff7e7">
    <g class="touch-left-label"><path class="leader" d="M410 576H458L518 545"/><text x="398" y="584" text-anchor="end">Right foot planted</text>
      <path class="leader" d="M790 576H731L708 550 698 509"/><text x="802" y="584">Inside of left foot</text></g>
    <g class="touch-right-label"><path class="leader" d="M410 576H469L492 550 501 509"/><text x="398" y="584" text-anchor="end">Inside of right foot</text>
      <path class="leader" d="M790 576H745L680 545"/><text x="802" y="584">Left foot planted</text></g>
  </g>
  <g class="still-route" fill="none" stroke="#fff2d0" stroke-width="4" stroke-dasharray="6 5" marker-end="url(#ball-direction)">
    <path class="touch-left-label" d="M627 579H562"/><path class="touch-right-label" d="M565 579H630"/>
  </g>
</svg>`;

const steps = [
  {side:'left', caption:'With the inside of my left foot, I send the ball a short way across.', description:'Coach faces you. He keeps his right shoe on the court and uses the inside of his left shoe to roll the ball toward his right foot.'},
  {side:'right', caption:'With the inside of my right foot, I send it back.', description:'Coach plants his left shoe and uses the inside of his right shoe to roll the ball back to his left foot.'},
];

function ease(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

// Boundaries come from the rendered narration, including the hold after each line.
const firstFrameAt = 1.2;
const secondFrameAt = firstFrameAt + 5.89;
const silentFrameMs = 4200;

export function mountCoachDemo({onWatch = () => {}} = {}) {
  const byId = id => document.getElementById(id);
  const demo = byId('coach-demo'), card = demo.closest('.pitch-card');
  const play = byId('demo-play'), replay = byId('demo-replay'), turn = byId('turn-heading');
  const scene = byId('demo-board'), portrait = byId('coach-portrait'), frameLabel = byId('demo-frame');
  const cover = portrait.getAttribute('src'), coverCaption = byId('demo-caption').textContent;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  scene.innerHTML = court;
  const figures = ['left', 'right'].map(side => byId('pose-' + side));
  const legs = figures.map(figure => figure.querySelector('.tapping-leg'));
  const ball = byId('touch-ball'), leather = ball.querySelector('image');
  const weight = byId('coach-weight'), transfer = byId('coach-transfer');
  let animation = 0;

  function draw(index, fraction) {
    const left = index === 0;
    const t = reducedMotion.matches ? 0 : fraction;
    const push = ease((t - .19) / .13);
    const coast = Math.max(0, Math.min(1, (t - .30) / .42));
    const roll = .15 * push + .85 * (1 - (1 - coast) ** 2);
    const distanceFromLeft = left ? roll : 1 - roll;
    // The grounded receiving foot opens during the roll. Five registered in-betweens
    // carry the weight across without a jump between the two held contact poses.
    const weightChange = ease((t - .38) / .27);
    const weightOnLeft = left ? weightChange : 1 - weightChange;
    const poseFrame = Math.round(6 * weightOnLeft);
    const poseIndex = poseFrame < 3 ? 0 : 1;
    const inTransfer = poseFrame > 0 && poseFrame < 6;
    demo.dataset.pose = inTransfer ? 'transfer' : steps[poseIndex].side;
    figures.forEach((figure, i) => { figure.style.display = !inTransfer && i === poseIndex ? '' : 'none'; });
    transfer.style.display = inTransfer ? '' : 'none';
    if (inTransfer) transfer.setAttribute('viewBox', ((poseFrame - 1) * 540) + ' 0 540 710');
    const lean = .052 * (1 - 2 * weightOnLeft);
    weight.setAttribute('transform', 'matrix(1 0 ' + lean + ' 1 ' + (-695 * lean) + ' 0)');
    const nudge = push * (1 - ease((t - .34) / .14));
    const shear = (left ? -1 : 1) * .15 * nudge;
    legs[poseIndex].setAttribute('transform', poseIndex !== index ? '' : 'matrix(1 0 ' + shear + ' 1 ' + (-474 * shear) + ' 0)');
    const x = 360 + (159 - 360) * distanceFromLeft;
    ball.setAttribute('transform', 'translate(' + x + ' 670)');
    leather.setAttribute('transform', 'rotate(' + (-274 * distanceFromLeft) + ')');
  }
  const mic = byId('mic'), options = byId('start-options'), practiceActions = mic.parentElement;
  const demoStarts = byId('demo-starts');
  const narration = new Audio('./audio/coach/watch.mp3');
  narration.preload = 'none';
  let currentStep = -1, generation = 0, timer, playing = false, firstRoundStarted = false;

  function showCoach(motion) {
    currentStep = -1;
    demo.dataset.side = 'intro';
    portrait.hidden = false;
    scene.hidden = frameLabel.hidden = true;
    byId('demo-caption').textContent = coverCaption;
    if (motion && !reducedMotion.matches) portrait.src = './assets/coach-glance.webp';
    else portrait.src = cover;
  }
  portrait.addEventListener('error', () => {
    if (portrait.getAttribute('src') !== cover) portrait.src = cover;
  });
  function showStep(index) {
    if (index === currentStep) return;
    currentStep = index;
    portrait.hidden = true;
    scene.hidden = frameLabel.hidden = false;
    const step = steps[index];
    demo.dataset.side = step.side;
    frameLabel.textContent = (index + 1) + ' of 2';
    byId('demo-caption').textContent = step.caption;
    byId('coach-art-desc').textContent = step.description;
    draw(index, 0);
  }
  function stopPlayback() {
    generation++;
    playing = false;
    clearTimeout(timer);
    cancelAnimationFrame(animation);
    narration.onended = narration.onerror = null;
    narration.pause();
    narration.currentTime = 0;
    if (portrait.getAttribute('src') !== cover) portrait.src = cover;
  }
  function handoff(focus = false) {
    stopPlayback();
    if (mic.parentElement === demoStarts) practiceActions.prepend(mic, options);
    if (practiceActions.parentElement !== turn) turn.append(practiceActions);
    demo.hidden = true;
    turn.hidden = false;
    card.dataset.intro = 'turn';
    if (focus) byId('turn-title').focus({preventScroll:true});
  }
  function playDemo() {
    if (firstRoundStarted) return;
    stopPlayback();
    const ticket = generation;
    playing = true;
    demo.hidden = false;
    turn.hidden = true;
    card.dataset.intro = 'watch';
    demoStarts.append(mic, options);
    onWatch();
    showCoach(true);
    play.textContent = 'Replay demo';
    const finish = () => {
      if (playing && ticket === generation) handoff(demo.contains(document.activeElement));
    };
    const silent = () => {
      if (!playing || ticket !== generation) return;
      stopPlayback();
      playing = true;
      showStep(0);
      const silentTicket = generation;
      const started = performance.now();
      const animateCaptions = now => {
        if (generation !== silentTicket) return;
        const elapsed = (now - started) / silentFrameMs;
        if (elapsed >= 2) { handoff(demo.contains(document.activeElement)); return; }
        const index = Math.floor(elapsed);
        showStep(index);
        draw(index, elapsed - index);
        animation = requestAnimationFrame(animateCaptions);
      };
      animation = requestAnimationFrame(animateCaptions);
    };
    const animateNarration = () => {
      if (!playing || generation !== ticket) return;
      const time = narration.currentTime;
      if (time >= firstFrameAt) {
        const right = time >= secondFrameAt;
        const start = right ? secondFrameAt : firstFrameAt;
        const end = right ? narration.duration : secondFrameAt;
        showStep(right ? 1 : 0);
        if (Number.isFinite(end) && end > start) draw(currentStep, (time - start) / (end - start));
      }
      animation = requestAnimationFrame(animateNarration);
    };
    animateNarration();
    narration.onended = finish;
    narration.onerror = silent;
    // Continue with timed captions if a phone cannot start or load the voice clip.
    timer = setTimeout(silent, 16000);
    narration.play().catch(silent);
  }
  play.onclick = playDemo;
  replay.onclick = () => { playDemo(); play.focus({preventScroll:true}); };
  // Stop narration synchronously on the original gesture. The drill retains its
  // own microphone permission, Web Audio unlock and one-tap start handlers.
  for (const id of ['mic','manual','voice-only']) byId(id).addEventListener('click', () => {
    if (!demo.hidden) handoff();
  }, {capture:true});
  const interrupt = () => { if (playing) { stopPlayback(); play.textContent = 'Replay demo'; } };
  window.addEventListener('pagehide', interrupt);
  document.addEventListener('visibilitychange', () => { if (document.hidden) interrupt(); });
  card.dataset.intro = 'watch';
  demoStarts.append(mic, options);
  showCoach(false);
  return {
    narration,
    startPractice() {
      firstRoundStarted = true;
      handoff();
      replay.hidden = true;
    },
  };
}
