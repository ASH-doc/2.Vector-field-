"use strict";

const trialBoundary = 5;
const launchBudget = 3;
const progressKey = "field-lab-trials-v1";
const polar = (radius, degrees) => [radius * Math.cos(degrees * Math.PI / 180), radius * Math.sin(degrees * Math.PI / 180)];

const trialLevels = [
  {
    name: "First Orbit",
    field: "Vortex",
    equation: ["-y", "x"],
    brief: "Catch the current and circle the vortex. Pass through checkpoints 1, 2, and 3 in order.",
    start: polar(3, -145),
    gates: [-48, 37, 127].map((angle) => polar(3, angle)),
    hazards: [],
    speed: 0.9,
    time: 12,
  },
  {
    name: "Saddle Run",
    field: "Saddle",
    equation: ["x", "-y"],
    brief: "Ride the bend between the red zones. A small change at launch can send you down a different lane.",
    start: [0.55, 3.48],
    gates: [[0.95, 2.01], [1.9, 1.01], [3.8, 0.50]],
    hazards: [[1.47, 2.32, 0.42], [2.78, 1.35, 0.44]],
    speed: 0.88,
    time: 12,
  },
  {
    name: "Switchback",
    field: "Wave",
    equation: ["1", "sin(x)"],
    brief: "Collect the first two checkpoints, then flip the flow to reach the last checkpoint behind you.",
    start: [-2.8, 0.45],
    gates: [[-0.8, -1.19], [2.65, 0.39], [-4.25, -0.05]],
    hazards: [[0.7, -0.48, 0.38]],
    canFlip: true,
    speed: 1.6,
    time: 15,
  },
  {
    name: "Spiral Relay",
    field: "Spiral",
    equation: ["-y - 0.18x", "x - 0.18y"],
    brief: "The spiral tightens on the way in. Aim toward the inside edge of the launch zone to slip past the hazards.",
    start: [-3.5, -2.5],
    gates: [[0.18, -3.50], [2.61, -1.32], [1.78, 1.61]],
    hazards: [[-1.6, -2.48, 0.44], [1.1, -2.05, 0.43], [2.9, 0.58, 0.41]],
    speed: 1.05,
    time: 12,
    guideTime: 3.8,
  },
];

function createTrials({ onField, onDraw, onEnterPlot }) {
  const ui = (id) => document.getElementById(id);
  const markerRadius = 0.53;
  const launchRadius = 0.78;
  const svg = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
  let scores = Array(trialLevels.length).fill(0);
  try {
    const saved = JSON.parse(localStorage.getItem(progressKey));
    if (Array.isArray(saved)) scores = scores.map((_, i) => Number.isInteger(saved[i]) && saved[i] >= 0 && saved[i] <= 3 ? saved[i] : 0);
  } catch {
    // The campaign remains playable when browser storage is unavailable.
  }

  let index = Math.min(scores.indexOf(0) === -1 ? 0 : scores.indexOf(0), trialLevels.length - 1);
  let field = trialLevels[index].equation.map(fieldMath.compile);
  let sign = 1;
  let attempt;
  let previewOrigin;
  let preview;
  let previewBlocked;
  let lastTime = "";

  const level = () => trialLevels[index];
  const unlocked = (i) => i === 0 || scores[i - 1] > 0;
  const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const inPad = (point) => point && distance(point, level().start) <= launchRadius;
  const vector = (x, y) => [sign * field[0](x, y), sign * field[1](x, y)];
  const outOfBounds = ([x, y]) => Math.max(Math.abs(x), Math.abs(y)) > trialBoundary;
  const hitsHazard = (point) => level().hazards.some(([x, y, radius]) => distance(point, [x, y]) <= radius);
  const currentAim = (point) => inPad(point) ? point : level().start;

  function starsMarkup(count) {
    return Array.from({ length: 3 }, (_, i) => `<span class="${i < count ? "earned" : ""}">${svg("star")}</span>`).join("");
  }

  function syncCampaign() {
    ui("campaign-count").textContent = `${scores.filter(Boolean).length} / ${scores.length} cleared`;
    ui("campaign-track").innerHTML = scores.map((score) => `<span class="${score ? "filled" : ""}"></span>`).join("");
    ui("trial-levels").innerHTML = trialLevels.map((item, i) => {
      const locked = !unlocked(i);
      const award = locked ? svg("lock") : scores[i] ? starsMarkup(scores[i]) : "";
      const subtitle = locked ? "Locked" : scores[i] ? `${scores[i]} of 3 stars` : item.field;
      return `<li><button class="level-button" type="button" data-level="${i}" aria-label="${item.name}, ${subtitle}" ${i === index ? 'aria-current="step"' : ""} ${locked ? "disabled" : ""}>
        <span class="level-number">${String(i + 1).padStart(2, "0")}</span>
        <span class="level-title"><strong>${item.name}</strong><small>${subtitle}</small></span>
        <span class="level-award" aria-hidden="true">${award}</span>
      </button></li>`;
    }).join("");
  }

  function syncTime() {
    const time = Math.max(0, attempt.time);
    const text = time.toFixed(1) + " s";
    if (text !== lastTime) {
      ui("trial-time").textContent = text;
      lastTime = text;
    }
    ui("trial-time-bar").style.transform = `scaleX(${time / level().time})`;
    ui("trial-clock").classList.toggle("urgent", time < 3);
  }

  function syncControls() {
    const running = attempt.phase === "running";
    const ready = attempt.phase === "ready";
    ui("trial-gates").textContent = `${attempt.gate} / ${level().gates.length}`;
    const lives = ui("trial-lives");
    lives.setAttribute("aria-label", `${attempt.launches} of ${launchBudget} launches left`);
    lives.innerHTML = Array.from({ length: launchBudget }, (_, i) => `<span class="${i < attempt.launches ? "charged" : ""}" aria-hidden="true"></span>`).join("");
    ui("trial-launch").disabled = !ready;
    ui("trial-pause").disabled = !running;
    ui("trial-pause").querySelector("span").textContent = attempt.paused ? "Resume" : "Pause";
    ui("trial-pause").querySelector("use").setAttribute("href", attempt.paused ? "#i-play" : "#i-pause");
    ui("trial-flip").hidden = !level().canFlip;
    ui("trial-flip").disabled = !running;
    ui("trial-flip").classList.toggle("needed", running && attempt.gate === 2 && sign > 0);
    ui("trial-flip").setAttribute("aria-pressed", String(sign < 0));
    ui("trial-status").textContent = attempt.message;
    ui("trial-status").dataset.phase = attempt.phase;
    syncTime();
  }

  function reset(next = index) {
    if (!unlocked(next) || !trialLevels[next]) return;
    index = next;
    field = level().equation.map(fieldMath.compile);
    sign = 1;
    attempt = {
      phase: "ready",
      paused: false,
      launches: launchBudget,
      gate: 0,
      time: level().time,
      point: null,
      trail: [],
      message: "Choose a spot inside the cyan launch zone.",
    };
    previewOrigin = null;
    ui("trial-result").hidden = true;
    ui("trial-brief").textContent = level().brief;
    syncCampaign();
    syncControls();
    onField(true);
  }

  function launch(point) {
    if (attempt.phase !== "ready") return;
    if (!inPad(point)) {
      attempt.message = "Launch inside the cyan circle to catch the right current.";
      syncControls();
      return;
    }
    sign = 1;
    attempt.launches--;
    attempt.phase = "running";
    attempt.gate = 0;
    attempt.time = level().time;
    attempt.point = point;
    attempt.trail = [point];
    attempt.message = "Checkpoint 1 is active.";
    syncControls();
    onDraw();
  }

  function showResult(won, score, detail) {
    const stars = ui("result-stars");
    stars.innerHTML = won ? starsMarkup(score) : svg("reset");
    stars.setAttribute("aria-label", won ? `${score} of 3 stars` : "");
    ui("result-heading").textContent = won ? (index === trialLevels.length - 1 ? "Campaign cleared!" : "Level cleared!") : "Out of launches";
    ui("result-detail").textContent = detail;
    ui("result-action").textContent = won ? (index === trialLevels.length - 1 ? "Play again" : "Next level") : "Try again";
    ui("trial-result").hidden = false;
    ui("result-action").focus();
  }

  function endRun(won, reason = "") {
    attempt.paused = false;
    if (won) {
      attempt.phase = "won";
      const score = attempt.launches + 1;
      scores[index] = Math.max(scores[index], score);
      try {
        localStorage.setItem(progressKey, JSON.stringify(scores));
      } catch {
        // Keep this session's unlocks if the browser blocks storage.
      }
      syncCampaign();
      attempt.message = "All checkpoints cleared.";
      showResult(true, score, `All ${attempt.gate} checkpoints in ${(level().time - attempt.time).toFixed(1)} seconds.`);
    } else {
      attempt.phase = attempt.launches ? "ready" : "lost";
      attempt.message = attempt.launches ? `${reason} Pick a new launch point.` : reason;
      if (attempt.launches) {
        attempt.gate = 0;
        attempt.time = level().time;
        attempt.point = null;
        attempt.trail = [];
      } else {
        showResult(false, 0, reason);
      }
    }
    if (sign < 0) {
      sign = 1;
      onField();
    }
    syncControls();
  }

  function update(elapsed) {
    if (attempt.phase !== "running" || attempt.paused) return;
    const { gates, speed } = level();
    attempt.time -= elapsed;
    const next = fieldMath.step(...attempt.point, elapsed * speed, vector);
    attempt.trail.push(next);
    if (attempt.trail.length > 78) attempt.trail.shift();
    attempt.point = next;
    if (hitsHazard(next)) return endRun(false, "Particle hit a red zone.");
    if (outOfBounds(next)) return endRun(false, "Particle left the field.");
    if (attempt.time <= 0) return endRun(false, "Time ran out.");
    if (distance(next, gates[attempt.gate]) <= markerRadius) {
      attempt.gate++;
      if (attempt.gate === gates.length) return endRun(true);
      attempt.message = level().canFlip && attempt.gate === 2 ? "Checkpoint 3 is behind you. Flip the flow!" : `Checkpoint ${attempt.gate + 1} is active.`;
      syncControls();
    }
    syncTime();
  }

  function togglePause() {
    if (attempt.phase !== "running") return;
    attempt.paused = !attempt.paused;
    syncControls();
    onDraw();
  }

  function flip() {
    if (!level().canFlip || attempt.phase !== "running") return;
    sign = -sign;
    attempt.message = sign < 0 ? "Flow reversed. Watch the checkpoint order." : "Flow restored.";
    syncControls();
    onField();
  }

  function drawPreview(context, pixel, aim) {
    if (!ui("trial-guide").checked) return;
    if (!previewOrigin || distance(previewOrigin, aim) > 0.002) {
      previewOrigin = aim;
      preview = [aim];
      previewBlocked = false;
      let point = aim;
      for (let t = 0; t < (level().guideTime ?? 2.43); t += 0.045) {
        point = fieldMath.step(...point, level().speed * 0.045, vector);
        if (outOfBounds(point) || hitsHazard(point)) {
          previewBlocked = true;
          break;
        }
        preview.push(point);
      }
    }
    context.setLineDash([4, 6]);
    context.strokeStyle = "#b5fdff9e";
    context.lineWidth = 1.5;
    strokePath(context, preview, pixel);
    context.setLineDash([]);
    if (previewBlocked) {
      const [x, y] = pixel(...preview[preview.length - 1]);
      ring(context, x, y, 3, "#ff8ba4", "#ff8ba4");
    }
  }

  function strokePath(context, points, pixel) {
    if (points.length < 2) return;
    context.beginPath();
    context.moveTo(...pixel(...points[0]));
    for (let i = 1; i < points.length; i++) context.lineTo(...pixel(...points[i]));
    context.stroke();
  }

  function ring(context, x, y, radius, fill, stroke, weight = 1.5) {
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = fill;
    context.fill();
    context.strokeStyle = stroke;
    context.lineWidth = weight;
    context.stroke();
  }

  function draw(context, pixel, unit, aimPoint) {
    const [left, top] = pixel(-trialBoundary, trialBoundary);
    const size = trialBoundary * 2 * unit;
    context.save();
    context.fillStyle = "#080d19a8";
    context.beginPath();
    context.rect(0, 0, left * 2 + size, top * 2 + size);
    context.rect(left, top, size, size);
    context.fill("evenodd");
    context.strokeStyle = "#7895c74d";
    context.lineWidth = 1;
    context.strokeRect(left, top, size, size);

    for (const [x, y, radius] of level().hazards) {
      const [px, py] = pixel(x, y);
      ring(context, px, py, radius * unit, "#8c2f4b57", "#ff8ba4");
      const size = Math.max(3, radius * unit * 0.27);
      context.beginPath();
      context.moveTo(px - size, py - size);
      context.lineTo(px + size, py + size);
      context.moveTo(px + size, py - size);
      context.lineTo(px - size, py + size);
      context.stroke();
    }

    const ready = attempt.phase === "ready";
    if (ready) drawPreview(context, pixel, currentAim(aimPoint));
    level().gates.forEach((point, i) => {
      const [px, py] = pixel(...point);
      const radius = markerRadius * unit;
      const done = i < attempt.gate;
      const active = i === attempt.gate;
      const stroke = done ? "#81eccc" : active ? "#ffd78a" : "#a8a6e9";
      if (active) {
        ring(context, px, py, radius + 5, "#ffcb7021", "#ffcf756d", 1);
      }
      ring(context, px, py, radius, done ? "#153d3bf0" : active ? "#3a2b23f5" : "#191d36eb", stroke, active ? 2 : 1.3);
      context.textAlign = "center";
      context.textBaseline = "middle";
      context.font = `700 ${Math.max(11, Math.min(18, radius))}px system-ui, sans-serif`;
      context.fillStyle = stroke;
      context.fillText(done ? "✓" : String(i + 1), px, py);
    });

    if (ready) {
      const [px, py] = pixel(...level().start);
      const radius = launchRadius * unit;
      ring(context, px, py, radius + 4, "#5ee7ff11", "#67e6ff45");
      ring(context, px, py, radius, "#11344ce8", "#87eaff", 2);
      context.beginPath();
      context.moveTo(px - 4, py - 7);
      context.lineTo(px + 7, py);
      context.lineTo(px - 4, py + 7);
      context.closePath();
      context.fillStyle = "#b9f4ff";
      context.fill();
      context.font = '650 10px system-ui, sans-serif';
      context.textAlign = "center";
      context.textBaseline = "top";
      context.fillText("LAUNCH", px, py + radius + 7);
      if (inPad(aimPoint)) {
        const [ax, ay] = pixel(...aimPoint);
        ring(context, ax, ay, 4, "#e1fbff", "#61e8ff");
      }
    }

    if (attempt.point) {
      const [px, py] = pixel(...attempt.point);
      const [tx, ty] = pixel(...attempt.trail[0]);
      const tail = context.createLinearGradient(tx, ty, px, py);
      tail.addColorStop(0, "#60e8ff06");
      tail.addColorStop(1, "#8aedff");
      context.strokeStyle = tail;
      context.lineWidth = 3;
      strokePath(context, attempt.trail, pixel);
      ring(context, px, py, 10, "#66d9ff33", "#66d9ff25");
      ring(context, px, py, 4.5, "#effdff", "#a0efff");
    }
    context.restore();
  }

  ui("trial-reset").addEventListener("click", () => reset());
  ui("trial-pause").addEventListener("click", togglePause);
  ui("trial-flip").addEventListener("click", flip);
  ui("trial-guide").addEventListener("change", onDraw);
  ui("trial-launch").addEventListener("click", () => launch(level().start));
  ui("trial-levels").addEventListener("click", (event) => {
    const button = event.target.closest("[data-level]");
    if (button && !button.disabled) {
      reset(Number(button.dataset.level));
      onEnterPlot();
    }
  });
  ui("result-action").addEventListener("click", () => {
    reset(attempt.phase === "won" ? (index + 1) % trialLevels.length : index);
    onEnterPlot();
  });

  return {
    reset, vector, update, draw, launch, togglePause, flip,
    get level() { return level(); },
    get sign() { return sign; },
    get paused() { return attempt.paused; },
    get running() { return attempt.phase === "running"; },
  };
}
