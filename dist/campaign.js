"use strict";

const flight = (() => {
  const step = 1 / 60;
  const boundary = 5;
  const launchRadius = 0.78;
  const gateRadius = 0.53;
  const square = (n) => n * n;

  function segmentDistanceSquared(ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const projection = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    return square(ax + projection * dx) + square(ay + projection * dy);
  }

  function position(base, motion, time) {
    if (!motion) return base;
    const [dx, dy, frequency, phase] = motion;
    const wave = Math.sin(frequency * time + phase);
    return [base[0] + dx * wave, base[1] + dy * wave];
  }

  function distanceSquared(from, to, target, motion, before, after) {
    const a = position(target, motion, before);
    const b = position(target, motion, after);
    return segmentDistanceSquared(from[0] - a[0], from[1] - a[1], to[0] - b[0], to[1] - b[1]);
  }

  function shutterCenter(shutter, time) {
    return shutter.y + shutter.motion * Math.sin((time - shutter.arrival) * shutter.frequency);
  }

  function shutterBlocks(shutter, from, to, before, after) {
    const dx = to[0] - from[0];
    if (!dx) return false;
    const portion = (shutter.x - from[0]) / dx;
    if (portion < 0 || portion > 1) return false;
    const y = from[1] + (to[1] - from[1]) * portion;
    return Math.abs(y - shutterCenter(shutter, before + (after - before) * portion)) > shutter.gap;
  }

  function hitsHazard(level, from, to, before, after) {
    return level.hazards.some((hazard, i) => distanceSquared(from, to, hazard, level.sweepers?.[i], before, after) <= square(hazard[2]));
  }

  function start(point) {
    return { point, tick: 0, gate: 0, sign: 1, closest: Infinity };
  }

  function advance(level, vector, shot, finalRadius = level.finalRadius ?? gateRadius) {
    const before = shot.tick * step;
    const after = ++shot.tick * step;
    const from = shot.point;
    const to = fieldMath.step(...from, level.speed * step * shot.sign, vector);
    shot.point = to;
    if (hitsHazard(level, from, to, before, after)) return "hazard";
    if (level.shutters?.some((wall) => shutterBlocks(wall, from, to, before, after))) return "shutter";
    if (Math.max(Math.abs(to[0]), Math.abs(to[1])) > boundary) return "boundary";
    if (after >= level.time) return "time";

    const final = shot.gate === level.gates.length - 1;
    const distance = distanceSquared(from, to, level.gates[shot.gate], level.gateMotion?.[shot.gate], before, after);
    if (final) shot.closest = Math.min(shot.closest, distance);
    const radius = final ? finalRadius : level.gateRadius ?? gateRadius;
    if (distance > square(radius) || radius === 0) return null;
    shot.gate++;
    if (shot.gate === level.gates.length) return "clear";
    return shot.gate === level.reverseAt ? "reverse" : "gate";
  }

  function compile(level) {
    const [u, v] = level.equation.map(fieldMath.compile);
    return (x, y) => [u(x, y), v(x, y)];
  }

  return { step, boundary, launchRadius, gateRadius, start, advance, compile, position, shutterCenter };
})();

const campaignSessions = [
  {
    id: "training", name: "Flight School", icon: "flag", code: "Training",
    rule: "Eight practice courses cover aiming, reading currents, avoiding hazards, and reversing flow.",
    palette: ["#15292b", "#111e23", "#0a1217", "#759990", "#b8efd8"],
    colors: [[103, 219, 232], [99, 202, 172], [203, 224, 132], [249, 167, 127]],
  },
  {
    id: "slipstream", name: "Slipstream", icon: "wave", code: "Session 01",
    rule: "Read a steady current. Cross each numbered checkpoint in order to finish.",
    palette: ["#153432", "#102423", "#0a1518", "#82bfaf", "#c5ffcf"],
    colors: [[103, 219, 232], [99, 202, 172], [203, 224, 132], [249, 167, 127]],
    names: ["First Light", "Jetty Run", "Longshore", "Glasswater", "Cutbank", "Low Tide", "Brackish", "Drift Line", "Coastal Bend", "Breakwater"],
  },
  {
    id: "forge", name: "Ember Forge", icon: "spark", code: "Session 02",
    rule: "Red sweepers move after launch. Time your route so the particle passes between them.",
    palette: ["#39251c", "#261e1b", "#180e11", "#c28d64", "#ffe4ab"],
    colors: [[125, 172, 228], [207, 123, 108], [248, 160, 101], [255, 213, 122]],
    names: ["Ignition", "Sparkshed", "Bellows", "Hot Roll", "Annealing", "Cinder Run", "Furnace", "Molten Line", "Firebreak", "Temper"],
  },
  {
    id: "tidal", name: "Tidal Relay", icon: "flip", code: "Session 03",
    rule: "The particle holds at the relay gate. Reverse the current to fly back through the remaining checkpoints.",
    palette: ["#262344", "#1a1b37", "#101021", "#a49bce", "#ddd2ff"],
    colors: [[105, 207, 255], [116, 145, 247], [186, 144, 255], [255, 168, 217]],
    names: ["Turn Signal", "Backwash", "Crossfade", "Double Take", "Moon Tide", "Refract", "Switchyard", "Ricochet", "Return Loop", "Echo Chamber"],
  },
  {
    id: "gravity", name: "Gravity Garden", icon: "vortex", code: "Session 04",
    rule: "Checkpoints orbit around their marked anchors. Intercept them while riding the spiral field.",
    palette: ["#133645", "#112635", "#091824", "#82b8d6", "#d0f9ff"],
    colors: [[102, 213, 250], [100, 158, 247], [117, 228, 213], [232, 247, 158]],
    names: ["Periapsis", "Kepler Drift", "Blue Ring", "Gravity Well", "Slow Spiral", "Celestial Bend", "Lagrange", "Pale Satellite", "Ringlock", "Last Orbit"],
  },
  {
    id: "horizon", name: "Event Horizon", icon: "target", code: "Session 05",
    rule: "Pass through the bright gaps in moving shutters. The guide scans only the opening stretch.",
    palette: ["#3b1b2b", "#261721", "#160b17", "#cc8baf", "#ffdae7"],
    colors: [[149, 166, 255], [227, 119, 190], [254, 143, 148], [255, 215, 136]],
    names: ["Pressure Front", "Shutter Lane", "Black Ribbon", "Needle Gate", "Cross Section", "Dark Aperture", "Fault Line", "Blind Corridor", "Final Approach", "Singularity"],
  },
];

// Calibrated against uniformly distributed aim points using the same fixed-step
// collision rules as play. Each entry is the final checkpoint radius in world units.
const campaignGateRadii = [
  0.5966266, 0.6751170, 0.5903332, 0.7316131, 0.7175485, 0.5600785, 0.5295929, 0.4439017, 0.6032623, 0.3820004,
  0.5822852, 0.4833104, 0.5005051, 0.6824916, 0.4439068, 0.6990810, 0.5545199, 0.5793201, 0.2943498, 0.3338437,
  0.3612000, 0.3128388, 0.3380086, 0.3130575, 0.3045262, 0.2760188, 0.3201660, 0.3103365, 0.2258217, 0.2713426,
  0.1926436, 0.1785949, 0.1708525, 0.1582709, 0.1448580, 0.1312267, 0.1263851, 0.1108170, 0.1026958, 0.0912588,
  0.1580128, 0.1612280, 0.2086484, 0.1694423, 0.2385298, 0.1812239, 0.1690975, 0.1649177, 0.1178771, 0.0751466,
];

function makeCampaign() {
  const wave = (i, phase = 0) => Math.sin(i * 2.39996323 + phase);
  const number = (value) => String(Number(value.toFixed(5)));
  const leftToRight = (direction, positions) => positions.map((x) => direction * x);

  function routeAtX(level, targetXs, reverseAfter = 0) {
    const vector = flight.compile(level);
    let point = level.reference;
    let sign = 1;
    let cursor = 0;
    const points = [];
    for (let tick = 1; cursor < targetXs.length && tick <= 900; tick++) {
      const next = fieldMath.step(...point, flight.step * level.speed * sign, vector);
      const target = targetXs[cursor];
      if ((target - point[0]) * (target - next[0]) <= 0) {
        const fraction = (target - point[0]) / (next[0] - point[0]);
        const y = point[1] + (next[1] - point[1]) * fraction;
        points.push({ point: [target, y], time: (tick - 1 + fraction) * flight.step });
        if (++cursor === reverseAfter) sign = -1;
      }
      point = next;
    }
    return points;
  }

  function orbitAt(level, times) {
    const vector = flight.compile(level);
    let point = level.reference;
    let tick = 0;
    return times.map((time) => {
      while (tick < Math.round(time / flight.step)) {
        point = fieldMath.step(...point, flight.step * level.speed, vector);
        tick++;
      }
      return { point, time };
    });
  }

  return campaignSessions.slice(1).flatMap((session, sessionIndex) => session.names.map((name, i) => {
    const chapter = sessionIndex * 10 + i + 1;
    const direction = ((i + sessionIndex) % 4 < 2) ? 1 : -1;
    const seed = i + sessionIndex * 1.37;
    const start = [-direction * (3.77 + 0.15 * wave(seed, 1.8)), wave(seed, 1) * 1.2];
    const level = {
      session: session.id, chapter, name, field: session.name, start,
      reference: [start[0] + 0.26 * wave(seed, 3.9), start[1] + (0.22 + i * 0.012) * wave(seed, 0.3)],
      speed: 1, time: 12, gates: [], hazards: [],
      gateRadius: 1.02 - 0.16 * (i / 9),
      finalRadius: campaignGateRadii[chapter - 1] ?? 0.42,
      clearRate: 90 - 88 * (chapter - 1) / 49,
    };

    const phase = number(wave(seed, 1.7) * 2.4);
    const frequency = number(0.52 + i * 0.061 + sessionIndex * 0.095);
    const amplitude = number(0.62 + i * 0.09);
    level.equation = [number(direction * (1.2 + i * 0.044)), `${amplitude} sin(${frequency}x + (${phase}))`];

    if (session.id === "slipstream") {
      const stations = [-1.6 + 0.22 * wave(seed), 0.85 + 0.26 * wave(seed, 2), 3.76 + 0.15 * wave(seed, 2.9)];
      level.gates = routeAtX(level, leftToRight(direction, stations)).map((item) => item.point);
      level.brief = "Follow the current through all three gates. Use the aim guide to compare routes.";
      level.guideTime = 8;
    }

    if (session.id === "forge") {
      level.equation[0] = `${direction} * (1.36 + 0.08y)`;
      const stations = [-2.08, -0.22 + 0.2 * wave(seed), 1.53 + 0.2 * wave(seed, 1), 3.86];
      level.gates = routeAtX(level, leftToRight(direction, stations)).map((item) => item.point);
      const sweep = routeAtX(level, leftToRight(direction, [-1.25, 2.39]));
      const separation = 1.36 - i * 0.014;
      level.hazards = sweep.map(({ point }, h) => [point[0], point[1] + (h ? -separation : separation), 0.31 + i * 0.012]);
      level.sweepers = sweep.map(({ time }, h) => [0.20 + i * 0.012, 0.58, 1.45 + i * 0.078, -(1.45 + i * 0.078) * time + h * Math.PI]);
      level.brief = "Avoid the moving sweepers and fly through four checkpoints.";
      level.guideTime = 6.1;
    }

    if (session.id === "tidal") {
      level.equation[0] = number(direction * (1.5 + i * 0.041));
      level.reverseAt = 2;
      const stations = [-1.75, 2.8 - 0.16 * wave(seed), 1.05, -2.14 - 0.21 * wave(seed), -4.38];
      level.gates = routeAtX(level, leftToRight(direction, stations), 2).map((item) => item.point);
      level.time = 14;
      level.brief = "Reach gate 2, reverse at the relay, then collect gates 3 to 5 on the return.";
      level.guideTime = 8;
    }

    if (session.id === "gravity") {
      const centerX = 0.44 * wave(seed, 1.1);
      const centerY = 0.43 * wave(seed, 0.8);
      const angle = -Math.PI * 0.8 + i * 0.61;
      const radius = 3.05 + 0.23 * wave(seed, 2);
      level.start = [centerX + radius * Math.cos(angle), centerY + radius * Math.sin(angle)];
      level.reference = [level.start[0] + 0.34 * Math.cos(angle + 1), level.start[1] + 0.34 * Math.sin(angle + 1)];
      const rotation = direction * (0.68 + i * 0.032);
      const contraction = 0.03 + i * 0.003;
      const x = `(x - (${number(centerX)}))`;
      const y = `(y - (${number(centerY)}))`;
      level.equation = [`${number(-rotation)}${y} - ${number(contraction)}${x}`, `${number(rotation)}${x} - ${number(contraction)}${y}`];
      const route = orbitAt(level, [1.01, 2.32, 3.69, 5.09 + 0.15 * wave(seed)]);
      level.gates = route.map((item) => item.point);
      level.gateMotion = route.map(({ time }, gate) => {
        const period = 1.5 + i * 0.067;
        return [0.37 * wave(seed, gate), 0.42 * wave(seed, 2.3 + gate), period, -time * period];
      });
      level.brief = "Intercept four drifting checkpoints as the current spirals inward.";
      level.guideTime = 5.9 - i * 0.14;
    }

    if (session.id === "horizon") {
      level.equation[0] = `${direction} * (1.33 + 0.08y + ${number(0.14 + i * 0.009)} cos(x))`;
      const stations = [-1.92, 0.22 + 0.18 * wave(seed), 2.12, 4.18];
      level.gates = routeAtX(level, leftToRight(direction, stations)).map((item) => item.point);
      const walls = routeAtX(level, leftToRight(direction, [-2.58, -0.52, 1.38, 3.12]));
      level.shutters = walls.map(({ point, time }, h) => ({
        x: point[0], y: point[1], gap: 0.71 - i * 0.037 - h * 0.012,
        frequency: 2.1 + i * 0.09 + h * 0.15, motion: (h % 2 ? -1 : 1) * (0.66 + i * 0.043), arrival: time,
      }));
      level.brief = "Line up the four shifting gaps before the last checkpoint. A closed shutter ends the shot.";
      level.guideTime = 4.3 - i * 0.12;
    }

    return level;
  }));
}

const campaignLevels = makeCampaign();
