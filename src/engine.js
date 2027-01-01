/* Renderer and director. One WebGL2 context, one rAF, HDR targets, no per-frame allocation of GL objects.
   The cost trick: a location's sky and planet maps are baked into cubemaps a tile at a time WHILE a
   warp is on screen, so arriving somewhere costs texture reads instead of noise. */
(function () {
  const S = WARP_SHADERS,
    GEN = WORLDGEN,
    TR = TRANSITIONS;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
    smooth = (a, b, x) => {
      x = clamp((x - a) / (b - a), 0, 1);
      return x * x * (3 - 2 * x);
    };
  /* burn-through front: hot line, then the glow that trails it. Linear RGB, kept saturated so bloom does not wash them white */
  const BURN = [
    [
      [0.05, 0.95, 1.5],
      [0.3, 0.06, 1.3],
    ],
    [
      [0.15, 1.5, 0.55],
      [0.0, 0.45, 0.75],
    ],
    [
      [1.5, 0.12, 0.95],
      [0.22, 0.1, 1.4],
    ],
    [
      [1.6, 0.5, 0.04],
      [1.1, 0.03, 0.16],
    ],
  ];
  /* share of the quality setting's resolution. The steps past 1 are for Auto on a sharp screen with a GPU to spare */
  const TIERS = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.7],
    SHARP = 5760000,
    /* What a transition costs, in GPU milliseconds at 1920x1080 on an Intel UHD: it draws the place and the warp and reads both many
       times over. Most warps and places add little, these add a lot. Another GPU is so many times faster or slower, see q.pace */
    BOTH = 18,
    COST = { stormfront: 10, eventstream: 9, bowshock: 5, broken: 20, disc: 13, city: 13 },
    ROOM = 13,
    FAINT = 48000,
    TWIST = 3,
    /* the water a space gate throws out, when it opens 0.25 as wide as it is far */
    PLUME = 4.5;
  /* the switch "Reduce flashing" where nobody has set it: off, the full effect. create(canvas, { calm: true }) starts with it on */
  const CALM = false;

  /* ---- how a jump is flown ---- pure: the director calls these, and so do the tests.
     Speed and twist are chosen apart. Speed is constant or builds slowly at a constant rate. A twist is steady, wound up in
     the first few seconds, or it grows: it keeps winding at one slow rate for as long as the warp lasts. Neither ever goes
     back within one warp, and everything that turns turns one way: twist, roll, tunnel wall, its streaks and the vortex.
     WOUND is the most a growing twist reaches, in the units of uTw.x; EASE the seconds its rate takes to come and to go */
  const WOUND = 2.9,
    EASE = 0.9,
    /* cfg.flight was one list for both, and pages that still set it go on working */
    OLD_FLIGHT = {
      steady: ['steady', 'none'],
      build: ['build', 'none'],
      twist: ['steady', 'steady'],
      both: ['build', 'steady'],
    };
  /* calm: the same draws from R, so the same jump, but flown straight and at one speed */
  function planFlight(w, cfg, R, calm) {
    const can = w.flight,
      [askS, askT] = OLD_FLIGHT[cfg.flight] || [cfg.speed, cfg.twist],
      x = R(),
      y = R(),
      half = R() < 0.5;
    /* whatever is not a known choice counts as random */
    const speed = !can
      ? 'steady'
      : ['steady', 'build'].includes(askS)
        ? askS
        : y < 0.5
          ? 'build'
          : 'steady';
    const twist =
      can !== 'both'
        ? 'none'
        : ['none', 'steady', 'grow'].includes(askT)
          ? askT
          : x < 0.32
            ? half
              ? 'grow'
              : 'steady'
            : 'none';
    /* each streak warp gets its own starting speed */
    const v0 = can ? R.r(w.vmin || 0.65, w.vmin ? 1.75 : 1.55) : 1;
    /* how far a twisting warp is wound, either way. 1 is a moderate corkscrew. A growing one ends tighter than any steady one */
    const turn =
        twist === 'steady' ? R.r(-TWIST, TWIST) : twist === 'grow' ? R.sign() * R.r(3.2, 4) : 0,
      sign = Math.sign(turn),
      spin = sign || w.spin || R.sign(),
      twA = turn * 0.7;
    const plan = {
      style: { speed, twist },
      /* the name this had when there was one list */
      flight:
        twist !== 'none'
          ? speed === 'build'
            ? 'both'
            : 'twist'
          : speed === 'build'
            ? 'build'
            : 'steady',
      fl: { tw: 0, roll: 0, v: v0, hand: spin },
      v0,
      v: v0,
      pace: w.calm || [1, 1],
      acc: speed === 'build' ? (v0 * R.r(0.45, 0.95)) / cfg.warpDur : 0,
      twist: turn,
      spin,
      twA,
      /* a very short warp does not wind faster than this, it only gets less far */
      twS: twist === 'grow' ? twA / Math.max(cfg.warpDur - EASE / 2, 5) : 0,
      twV: 0,
      twR: sign * R.r(0, 0.35) * (twist === 'grow' ? 1 : Math.min(1.5, Math.abs(turn))),
      g: 0,
      /* for the calm form, see soften and unroll */
      dim: 1,
      lag: 0,
      turn: 0,
      lull: false,
    };
    if (calm)
      Object.assign(plan, {
        style: { speed: 'steady', twist: 'none' },
        flight: 'steady',
        acc: 0,
        twist: 0,
        twA: 0,
        twS: 0,
        twR: 0,
      });
    return plan;
  }
  /* The calm form of a warp, for the switch "Reduce flashing". Each warp names its own in warps.js, calm: the speed it is held
     to, and how bright it is. st.calm runs from 0, the full effect, to 1 in a second when the switch is moved during a flight,
     and both follow it. st.v goes on as the flight without the switch. At 0 every number is exactly that flight's */
  const quiet = (st) => smooth(0, 1, st.calm || 0);
  function soften(st) {
    const k = quiet(st);
    st.fl.v = k ? st.v + (Math.min(st.v0, st.pace[0]) - st.v) * k : st.v;
    st.dim = k ? 1 + (st.pace[1] - 1) * k : 1;
  }
  /* Spiral arms sweeping past flash as well. So a twist that is there when the switch is moved comes out again, slowly and the way
     it turns already: the rim stays and the middle runs on, as in unwind below. Until the next jump it does not come back.
     turn is how fast it winds, less than 0 when it comes out */
  const UNROLL = 0.45;
  function unroll(st, dt) {
    const f = st.fl,
      left = Math.abs(f.tw),
      most = (UNROLL / EASE) * dt,
      brake = (st.turn * st.turn * EASE) / (2 * UNROLL),
      want = st.phase === 'warp' && (st.turn > 0 || left > brake) ? -UNROLL : 0;
    st.turn = clamp(want, st.turn - most, st.turn + most);
    const now = clamp(left + st.turn * dt, 0, WOUND);
    if (!now) st.turn = 0;
    f.tw = st.spin * now;
    f.roll += st.spin * Math.max(0, left - now) * (st.rim || 2.5);
  }
  /* how far we have pulled away from a place, t seconds into a way out of it that lasts e. Calm, what is near does not race past */
  const pull = (t, e, mild) => 0.06 * (Math.exp((t * (8 - 3 * (mild || 0))) / e) - 1);
  function flyOn(st, dt) {
    const f = st.fl,
      w = st.phase === 'warp',
      grow = st.twS !== 0;
    /* a corkscrew keeps its twist until the picture is gone: unwinding it would reverse the turn */
    const g = w
      ? (st.g = smooth(0, 2.2 + (grow ? 0 : 0.5 * Math.abs(st.twist)), st.t))
      : st.phase === 'exit'
        ? st.g
        : 0;
    if (w) st.v = Math.min(st.v0 * 2.2, st.v + st.acc * dt);
    soften(st);
    if (w || st.phase === 'enter' || st.phase === 'exit') {
      st.wt += f.v * dt;
      st.lag += (st.v - f.v) * dt;
    }
    if (w && st.calm && st.twist) st.lull = true;
    const was = f.tw;
    if (st.lull) unroll(st, dt);
    else if (grow) {
      /* the rate comes and goes over EASE, so the turning never starts or stops with a jerk: not at the start, not at the
         limit, and not when the way out begins, where it runs down. brake is what it still winds while it does */
      const full = Math.abs(st.twS),
        now = Math.abs(st.twV),
        most = (full / EASE) * dt,
        brake = (now * now * EASE) / (2 * full),
        want = w && WOUND - Math.abs(f.tw) > brake + now * dt ? full : 0;
      st.twV = st.spin * clamp(want, now - most, now + most);
      f.tw = clamp(f.tw + st.twV * dt, -WOUND, WOUND);
    } else f.tw = st.twA * g;
    if (!st.lull && dt) st.turn = (Math.abs(f.tw) - Math.abs(was)) / dt;
    f.roll += st.twR * g * (1 - quiet(st)) * dt;
  }

  /* ---- the space gate ---- pure, like the flight above. The gate turns in space about an axis of its own. A tap makes its
     thrusters stop it, wherever it then stands, and it dials: the ring of symbols turns to seven of them, one way and the other,
     and at each a chevron locks. Then the surface bursts in from the rim, water is thrown out to the front and falls back, and
     what stays is a pool standing upright. Another tap shuts it, and the thrusters set the gate turning again.
     Times are seconds at this place. An address is 7 of 39 symbols, its chevrons are 7 of 9 */
  const GATE = (() => {
    const SYMBOL = (2 * Math.PI) / 39,
      CHEVRON = (2 * Math.PI) / 9,
      TURN = [1.1, 1, 0.88, 0.78, 0.7, 0.66, 0.8] /* the ring on its way to a symbol */,
      REST = [
        0.34, 0.3, 0.26, 0.23, 0.21, 0.21, 0.4,
      ] /* and standing there, while a chevron locks */,
      FAR = [95, 88, 80, 74, 68, 64, 74] /* degrees it goes at least */,
      BRAKE = 2.6,
      FIRST = 1.15 /* the dialing begins while the gate still brakes */,
      SHUT = 1.7,
      START = 1.5 /* after the tap that shuts it, it starts to turn */,
      FADE = 0.8 /* with reduced motion the surface only fades */,
      BURST = 3.1,
      /* the thrusters' bursts, as shares of BRAKE. For the start the same the other way round */
      PULSE = [
        [0, 0.33],
        [0.42, 0.65],
        [0.74, 0.87],
        [0.94, 1],
      ];
    const stops = [];
    let DIALED = FIRST;
    TURN.forEach((t, i) => {
      stops.push(DIALED + t);
      DIALED += t + REST[i];
    });
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
      cross = (a, b) => [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
      ],
      sum = (...l) => [0, 1, 2].map((i) => l.reduce((s, [v, k]) => s + v[i] * k, 0)),
      unit = (v) => sum([v, 1 / Math.hypot(...v)]);
    /* from standing to standing, 0 to 1: the ring gathers speed, runs, and brakes a little harder */
    const UP = 0.34,
      DOWN = 0.24,
      ALL = 1 - (UP + DOWN) / 2,
      ramp = (u) => u * u * u * (1 - u / 2);
    const way = (x) =>
        x <= 0
          ? 0
          : x >= 1
            ? 1
            : (x < UP
                ? UP * ramp(x / UP)
                : x < 1 - DOWN
                  ? x - UP / 2
                  : ALL - DOWN * ramp((1 - x) / DOWN)) / ALL,
      pace = (x) =>
        x <= 0 || x >= 1 ? 0 : (smooth(0, UP, x) * (1 - smooth(1 - DOWN, 1, x))) / ALL;

    /* The gate of a place. Half of them tumble end over end, and are edge-on for a moment twice in a turn. The axis of the
       others points nearer to us: their opening swings round and never closes. A few of those have their back to us */
    function make({ pos, dial }) {
      const R = GEN.rng(dial.seed ^ 0x2f6b1d),
        v = unit(sum([pos, -1])),
        u = unit(sum([[0, 1, 0], 1], [v, -v[1]])),
        s = cross(u, v),
        over = R.chance(0.5),
        back = R.chance(0.22) ? -1 : 1,
        a = 0.44 + 0.6 * dial.lean - 0.1,
        h = R.r(0, 6.283);
      const axis = over
          ? unit(sum([u, 1], [s, dial.way * dial.lean * 0.6], [v, dial.tip]))
          : sum([v, Math.cos(a)], [s, Math.sin(a) * Math.cos(h)], [u, Math.sin(a) * Math.sin(h)]),
        b = over ? 1.57 - 0.5 * Math.abs(dial.tip) : 1.25 - a - 0.5 * Math.abs(dial.tip),
        e = unit(sum([v, 1], [axis, -dot(axis, v)])),
        Y = sum([axis, back * Math.cos(b)], [e, back * Math.sin(b)]),
        Z = unit(cross(axis, Y)),
        X = cross(Y, Z);
      const rate = dial.way * (0.13 + 0.06 * dial.lean);
      return {
        seed: dial.seed,
        axis,
        frame: [X, Y, Z],
        /* the axis as the gate itself sees it */
        om: [dot(axis, X) * dial.way, dot(axis, Y) * dial.way, 0],
        rate,
        mode: 'rest' /* or dial: everything from the tap on */,
        at: 0,
        /* the angle then: it opens up as we arrive */
        from: -dial.way * (over ? R.r(1.2, 1.35) : R.r(1.6, 2.1)),
        v0: 0,
        start: 0 /* seconds its thrusters take to set it turning */,
        shut: -1e9,
        ring: 0,
        stops: [],
        symbols: [],
        chevrons: [],
        calls: 0,
        calm: 0,
        still: false,
        level: 0,
      };
    }
    /* how far round its axis it is, and how fast that goes */
    const angle = (g, t) => {
        const x = t - g.at;
        if (g.still || (g.mode === 'rest' && x <= 0)) return g.from;
        if (g.mode === 'dial') {
          const y = Math.min(x, g.brake);
          return g.brake ? g.from + g.v0 * (y - (y * y) / (2 * g.brake)) : g.from;
        }
        return g.from + g.rate * (x < g.start ? (x * x) / (2 * g.start) : x - g.start / 2);
      },
      speed = (g, t) => {
        const x = t - g.at;
        if (g.still || (g.mode === 'rest' && x < 0)) return 0;
        if (g.mode === 'dial') return x < g.brake ? g.v0 * (1 - x / g.brake) : 0;
        return g.rate * (x < g.start ? x / g.start : 1);
      };
    /* its x, its own axis and its z, in the world */
    const pose = (g, t) => {
      const a = angle(g, t),
        c = Math.cos(a),
        s = Math.sin(a);
      return g.frame.map((q) =>
        sum([q, c], [cross(g.axis, q), s], [g.axis, dot(g.axis, q) * (1 - c)]),
      );
    };
    /* The thrusters, 0 to 1. Gas goes out the way the rim moves to stop it, more than 0, and the other way to start it */
    const thrust = (g, t) => {
      const long = g.mode === 'dial' ? g.brake : g.start,
        x = (t - g.at) / long;
      if (g.still || !long || x <= 0 || x >= 1) return 0;
      const y = g.mode === 'dial' ? x : 1 - x;
      for (const [a, b] of PULSE)
        if (y > a && y < b) {
          const edge = Math.min(0.06, (b - a) * long * 0.4);
          const k = smooth(0, edge, (y - a) * long) * smooth(0, edge, (b - y) * long);
          return g.mode === 'dial' ? k : -k;
        }
      return 0;
    };
    /* what there is to see of it, all numbers from 0 to 1 unless it says otherwise */
    function look(g, t) {
      const o = {
        phase: 'dark',
        surface: 0,
        hole: 0 /* radius of what the burst has not covered yet */,
        churn: 0,
        calmed: 99 /* seconds since the water fell back in */,
        ring: g.ring,
        spin: 0,
        power: 0,
        chevrons: [0, 0, 0, 0, 0, 0, 0, 0, 0],
        symbols: [0, 0, 0, 0, 0, 0, 0],
        active: -1,
        slide: 0,
        plume: null,
      };
      const lit = (k) => {
        o.power = k;
        g.chevrons.forEach((c, i) => (o.chevrons[c] = k));
        o.symbols.fill(0.8 * k);
      };
      if (g.still) {
        const x = smooth(0, FADE, t - g.at),
          to = g.mode === 'dial' ? 1 : 0;
        o.surface = g.level + (to - g.level) * x;
        o.phase = t - g.at < FADE ? (to ? 'burst' : 'shutting') : to ? 'open' : 'dark';
        lit(o.surface);
        return o;
      }
      if (g.mode === 'rest') {
        const x = t - g.shut;
        if (x >= SHUT) return o;
        o.phase = 'shutting';
        o.surface = 1 - Math.min(1, Math.max(0, x / (SHUT - 0.25)));
        o.power = 1 - smooth(0.3, 1.3, x);
        g.chevrons.forEach((c, i) => {
          const k = 1 - smooth(0.25 + 0.14 * (6 - i), 0.55 + 0.14 * (6 - i), x);
          o.chevrons[c] = k;
          o.symbols[i] = 0.8 * k;
        });
        return o;
      }
      const x = t - g.at,
        b = x - DIALED;
      o.phase = b < 0 ? 'dialing' : b < BURST ? 'burst' : 'open';
      o.power = smooth(0.2, 1.1, x);
      for (let i = 0; i < 7; i++) {
        const u = x - stops[i],
          p = (u + TURN[i]) / TURN[i];
        if (p <= 0) break;
        const was = i ? g.stops[i - 1] : g.ring;
        o.ring = was + (g.stops[i] - was) * way(p);
        o.spin = (Math.abs(g.stops[i] - was) * pace(p)) / TURN[i];
        if (u <= 0) break;
        /* the chevron draws out, snaps home, and its light comes on as it does */
        o.active = g.chevrons[i];
        o.slide = smooth(0, 0.08, u) * (1 - smooth(0.11, 0.17, u));
        const k = smooth(0.11, 0.2, u);
        o.chevrons[g.chevrons[i]] = k * (1 + 0.7 * Math.exp(-(u - 0.11) * 5));
        o.symbols[i] = k * (0.8 + 0.2 * Math.exp(-(u - 0.11) * 3));
      }
      if (b <= 0) return o;
      const c = g.calm;
      o.surface = 1;
      o.hole = b < 0.45 ? 0.84 * (1 - Math.pow(b / 0.45, 1.6)) : 0;
      o.churn =
        smooth(0, 0.15 + 0.6 * c, b) * Math.exp(-Math.max(0, b - 0.9) * 0.95) * (1 - 0.45 * c);
      o.calmed = b - 2.45;
      const y = b - 0.2;
      if (y > 0 && y < 2.65) {
        const out = 1 - Math.exp(-y / 0.3),
          home = smooth(1.0, 2.6, y);
        o.plume = {
          t: y,
          length: 0.06 + 2.02 * out * (1 - Math.pow(home, 1.15)),
          light: smooth(0, 0.12 + 0.75 * c, y) * (1 - smooth(2.3, 2.65, y)) * (1 - 0.42 * c),
          torn: smooth(0.7, 2.3, y),
        };
      }
      return o;
    }
    /* A tap. What it set off takes this many seconds to be seen, 0 when it is busy and the tap is only taken */
    function tap(g, t) {
      const { phase, ring, surface } = look(g, t);
      if (phase !== 'dark' && phase !== 'open') return 0;
      const a = angle(g, t),
        v = speed(g, t);
      if (phase === 'dark') {
        Object.assign(g, {
          mode: 'dial',
          at: t,
          from: a,
          v0: v,
          brake: BRAKE * Math.min(1, v / g.rate),
          ring: ring % (2 * Math.PI),
          level: surface,
          calls: g.calls + 1,
        });
        address(g);
        return g.still ? FADE : DIALED + BURST + 4;
      }
      Object.assign(g, {
        mode: 'rest',
        at: g.still ? t : t + START,
        from: a,
        start: BRAKE,
        shut: t,
        ring,
        level: surface,
      });
      return g.still ? FADE : START + BRAKE;
    }
    function address(g) {
      const R = GEN.rng((g.seed + g.calls * 7919) >>> 0),
        [X, , Z] = pose(g, g.at + g.brake),
        up = (c) => X[1] * Math.cos(c * CHEVRON) + Z[1] * Math.sin(c * CHEVRON);
      let top = 0;
      for (let c = 1; c < 9; c++) if (up(c) > up(top)) top = c;
      /* from both sides up to the one on top. The two below it stay dark */
      const side = R.sign();
      g.chevrons = [3, -3, 2, -2, 1, -1, 0].map((c) => (top + side * c + 9) % 9);
      g.symbols = [];
      g.stops = [];
      let at = g.ring,
        turn = R.sign();
      g.chevrons.forEach((c, i) => {
        const way = (j) => {
          const d = (turn * (c * CHEVRON - (j + 0.5) * SYMBOL - at)) % (2 * Math.PI);
          return d < 0 ? d + 2 * Math.PI : d;
        };
        const near = Array.from({ length: 39 }, (_, j) => j)
            .filter((j) => !g.symbols.includes(j))
            .map((j) => [way(j), j])
            .filter(([d]) => d >= (FAR[i] * Math.PI) / 180)
            .sort((a, b) => a[0] - b[0]),
          [d, j] = near[Math.floor(R() * 3)];
        g.symbols.push(j);
        g.stops.push((at += turn * d));
        turn = -turn;
      });
    }
    /* once a frame, for the two switches. Reduced motion stops it where it is, with its surface there or not */
    function step(g, t, dt, calm, still) {
      g.calm = clamp(calm ? 1 : 0, g.calm - dt * 2, g.calm + dt * 2);
      if (still === g.still) return;
      const { surface, ring } = look(g, t),
        from = angle(g, t),
        open = g.mode === 'dial';
      Object.assign(g, { from, still, ring, brake: 0, start: 0 });
      if (still) Object.assign(g, { at: t, level: surface });
      else if (open)
        Object.assign(g, { at: t - DIALED - BURST - 9, v0: 0, stops: g.stops.map(() => ring) });
      else Object.assign(g, { at: t, start: BRAKE, shut: t - SHUT });
    }
    /* the same as numbers for its programs */
    const uniforms = (g, t) => {
      const o = look(g, t),
        [X, Y, Z] = pose(g, t),
        p = o.plume,
        dim = 1 - 0.5 * g.calm,
        gas = Array.from({ length: 8 }, (_, i) => dim * thrust(g, t - i * 0.07)),
        sign = gas.find((x) => x) || 0,
        smear = smooth(0.5 - 0.3 * g.calm, 1.9 - 1.1 * g.calm, o.spin),
        /* flashing reduced, a lit symbol goes dim while the ring carries it along */
        lamp = 1 - 0.92 * g.calm * smear;
      /* the last one also says which way, when there is anything */
      if (sign) gas[7] = Math.sign(sign) * Math.max(Math.abs(gas[7]), 1e-4);
      return {
        rot: [X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]],
        front: Y,
        plume: p,
        light: o.surface * (o.hole ? 1 - o.hole : 1) * (1 + 0.8 * o.churn),
        body: {
          uPar: [o.surface, o.hole, o.ring, smear],
          uGa: [o.active, 0.034 * o.slide, o.calmed, p ? p.light * Math.min(1, p.length) : 0],
          uCh: [...o.chevrons, o.power, p ? p.light : 0, p ? p.length : 0],
          uSy: [
            ...o.symbols.map((k, i) => (k > 0 ? g.symbols[i] + Math.min(k * lamp, 0.99) : -1)),
            o.churn,
          ],
          uOm: g.om,
          uJt: gas,
        },
      };
    };
    return {
      make,
      tap,
      step,
      look,
      pose,
      angle,
      speed,
      thrust,
      uniforms,
      DIALED,
      BURST,
      SHUT,
      START,
      BRAKE,
      FADE,
      stops,
      CHEVRON,
      SYMBOL,
    };
  })();

  function create(canvas, opts) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    if (!gl) return null;
    const hf =
      gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    const kp = gl.getExtension('KHR_parallel_shader_compile'),
      tq = gl.getExtension('EXT_disjoint_timer_query_webgl2'),
      di = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = di ? gl.getParameter(di.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const soft = /swiftshader|llvmpipe|basic render|software/i.test(gpu);

    /* ---- programs ----
       Compiled a few at a time: all of them at once is a long burst of work for the browser's GPU process. What has been asked for
       goes first (see ready), so the first picture waits for five of them only. The rest follow in the background */
    const ATONCE = 2;
    const progs = [];
    function prog(name, vs, fs) {
      const o = { name, vs, fs, p: null, u: null, ok: false, want: false };
      progs.push(o);
      return o;
    }
    function build(o) {
      const p = (o.p = gl.createProgram());
      const mk = (t, s) => {
        const h = gl.createShader(t);
        gl.shaderSource(h, s);
        gl.compileShader(h);
        gl.attachShader(p, h);
        return h;
      };
      o.v = mk(gl.VERTEX_SHADER, o.vs);
      o.f = mk(gl.FRAGMENT_SHADER, o.fs);
      gl.linkProgram(p);
    }
    const done = (o) => !kp || gl.getProgramParameter(o.p, kp.COMPLETION_STATUS_KHR);
    /* Once a frame. What the first picture needs is five programs, and they go together. Without the extension nobody can ask how
       far the driver is, so after that it gets one a frame */
    function buildSome() {
      const todo = progs.filter((o) => !o.p).sort((a, b) => b.want - a.want);
      if (!todo.length) return;
      if (st.phase === 'boot') return todo.filter((o) => o.want).forEach(build);
      const open = progs.filter((o) => o.p && !o.ok && !o.bad && !done(o)).length;
      todo.slice(0, kp ? Math.max(0, ATONCE - open) : 1).forEach(build);
    }
    /* force builds it on the spot and waits for it: for the tests, which draw without the director */
    function ready(o, force) {
      if (o.ok) return true;
      if (o.bad) return false;
      o.want = true;
      if (!o.p) {
        if (!force) return false;
        build(o);
      }
      if (!force && !done(o)) return false;
      if (!gl.getProgramParameter(o.p, gl.LINK_STATUS)) {
        /* every query fails on a lost context: that is onLost's to report, not a bad shader */
        if (gl.isContextLost()) return false;
        o.bad =
          (gl.getShaderInfoLog(o.v) || '') +
            (gl.getShaderInfoLog(o.f) || '') +
            (gl.getProgramInfoLog(o.p) || '') || 'did not link, and the driver gave no reason';
        console.error('[warp] ' + o.name + ': ' + o.bad);
        return false;
      }
      o.u = {};
      const n = gl.getProgramParameter(o.p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) {
        const a = gl.getActiveUniform(o.p, i);
        const k = a.name.replace('[0]', '');
        o.u[k] = { l: gl.getUniformLocation(o.p, a.name), t: a.type };
      }
      o.ok = true;
      return true;
    }
    let cur = null,
      unit = 0;
    function use(o, v) {
      if (!ready(o, true)) return false;
      gl.useProgram(o.p);
      cur = o;
      unit = 0;
      for (const k in v) set(k, v[k]);
      return true;
    }
    function set(k, x) {
      const u = cur.u[k];
      if (!u || x == null) return;
      switch (u.t) {
        case gl.FLOAT:
          gl.uniform1f(u.l, x);
          break;
        case gl.INT:
          gl.uniform1i(u.l, x);
          break;
        case gl.FLOAT_VEC2:
          gl.uniform2fv(u.l, x);
          break;
        case gl.FLOAT_VEC3:
          gl.uniform3fv(u.l, x);
          break;
        case gl.FLOAT_VEC4:
          gl.uniform4fv(u.l, x);
          break;
        case gl.FLOAT_MAT3:
          gl.uniformMatrix3fv(u.l, false, x);
          break;
        case gl.SAMPLER_2D:
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, x);
          gl.uniform1i(u.l, unit++);
          break;
        case gl.SAMPLER_3D:
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_3D, x);
          gl.uniform1i(u.l, unit++);
          break;
        case gl.SAMPLER_CUBE:
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_CUBE_MAP, x);
          gl.uniform1i(u.l, unit++);
          break;
      }
    }
    const P = {};
    const F = S.VS_FULL;
    P.trail = prog('trail', S.VS_TRAIL, S.FS_TRAIL);
    P.down = prog('down', F, S.FS_DOWN);
    P.up = prog('up', F, S.FS_UP);
    P.post = prog('post', F, S.FS_POST);
    const warpP = {};
    for (const w of WARPS) warpP[w.id] = prog('warp:' + w.id, F, w.fs);
    P.sky = prog('bake:sky', F, S.FS_SKY);
    P.height = prog('bake:height', F, S.FS_HEIGHT);
    P.rock = prog('bake:rock', F, S.FS_ROCK);
    P.cloud = prog('bake:cloud', F, S.FS_CLOUD);
    P.gas = prog('bake:gas', F, S.FS_GAS);
    const mixP = {};
    for (const id in TR) mixP[id] = prog('mix:' + id, F, S.FS_MIX(TR[id].k));
    P.rayM = prog('ray:mask', F, S.FS_RAYM);
    P.rayB = prog('ray:smear', F, S.FS_RAYB);
    P.rayC = prog('ray:add', F, S.FS_RAYC);
    P.rayH = prog('ray:shell', F, S.FS_RAYH);
    P.skyDraw = prog('sky', F, S.FS_SKYDRAW);
    P.star = prog('star', S.VS_STAR, S.FS_STAR);
    P.faint = prog('faint', S.VS_FAINT, S.FS_STAR);
    P.planet = prog('planet', S.VS_BODY, S.FS_PLANET);
    P.sun = prog('sun', S.VS_BODY, S.FS_SUN);
    P.hole = prog('hole', S.VS_BODY, S.FS_HOLE);
    P.rocks = prog('rocks', S.VS_ROCKS, S.FS_ROCKS);
    P.stream = prog('stream', S.VS_STREAM, S.FS_STREAM);
    P.vol = prog('volume', F, S.FS_VOL);
    P.blit = prog('blit', F, S.FS_BLIT);
    P.flare = prog('flare', S.VS_FLARE, S.FS_FLARE);

    /* the trench run's own programs, see trench.js */
    const RUN = ['surface', 'trench', 'bolts', 'ember'];
    /* set pieces compile the first time a destination needs one; the warp holds until it is ready */
    const propP = {},
      propProg = (id) =>
        propP[id] ||
        (propP[id] = prog('prop:' + id, WARP_OBJECTS[id].vs || S.VS_BODY, WARP_OBJECTS[id].fs)),
      /* the programs a place needs: the battle station's weapon, its end and its trench are programs of their own */
      parts = (w) =>
        w.props.flatMap((p) =>
          p.id === 'battle'
            ? [p.id, 'laser', 'blast', 'sparks', ...RUN]
            : p.id === 'gate'
              ? [p.id, 'plume']
              : [p.id],
        ),
      whirl = (p) => p.id === 'wormhole' && p.par[0] > 0.5;
    /* What a tap sets off. Times are seconds at this place, kept in world.fx.
       The weapon: the dish lights, eight beams leave its edge and meet, the light builds there, then the main beam goes out,
       holds, and dies away. Tapped again before that beam leaves, it overloads instead and blows up. */
    const FIRED = 6,
      CHARGE = 3.2,
      TWICE = 0.35 /* a double tap is one tap */,
      OVER = 1.4,
      GONE = 0.12 /* the flash covers the station by now */,
      BOOM = 40,
      SPARKS = 6000,
      OPENS = 2.8,
      SHUTS = 1.9;
    const weapon = (a) => {
      if (a < 0 || a > FIRED) return null;
      const off = 1 - smooth(4.9, 5.5, a);
      return {
        dish: smooth(0, 1.3, a) * (1 - smooth(5.1, FIRED, a)),
        eight: clamp((a - 1.3) / 1.1, 0, 1),
        fade: off,
        ball: (smooth(1.9, 3.2, a) + 0.5 * smooth(3.15, 3.3, a)) * (1 - smooth(4.9, 5.7, a)),
        beam: smooth(3.2, 3.3, a) * off,
        reach: 0.01 + 90 * Math.pow(clamp((a - 3.2) / 0.35, 0, 1), 2),
      };
    };
    /* the weapon in an overload: the charge runs up to the brink, whatever it had reached, and past it. x: how far gone */
    const strain = (from, a) => {
      const x = clamp(a / OVER, 0, 1),
        g = weapon(from + (CHARGE - 0.05 - from) * smooth(0, 0.6, x));
      return { ...g, dish: Math.max(g.dish, x) + x, ball: g.ball + 2.4 * x * x, over: x };
    };
    /* the explosion, a seconds in. One flash, then a light that takes most of a minute to go */
    const blast = (a) =>
      a < 0 || a > BOOM
        ? null
        : {
            gas: 0.8 + 1.5 * (1 - Math.exp(-a / 0.9)) + 0.07 * a,
            ring: 0.9 + 8.5 * (1 - Math.exp(-a / 2.3)) + 0.28 * a,
            flash: smooth(0, GONE, a) * Math.exp(-Math.max(0, a - GONE) * 3.2),
            glow: Math.exp(-a / 17) * (1 - smooth(BOOM * 0.7, BOOM, a)),
          };
    /* and the wave it sends out through space itself, a seconds in: how far out the front is, in radii of the station, how
       strong, and how much the space round the fire is still bent. It overtakes the fire and has left the picture after
       three or four seconds; the bend dies away behind it */
    const ripple = (a) => ({
      r: 0.7 + 1.6 * a,
      k:
        smooth(0, 0.25, a) *
        (1 + 0.4 * smooth(0.6, 1.5, a)) *
        Math.exp(-a / 5) *
        (1 - smooth(5, 7, a)),
      well: 0.34 * smooth(0.1, 1.2, a) * Math.exp(-a / 3.5) * (1 - smooth(8, 12, a)),
    });
    const mouth = (fx, t) => {
      const x = clamp((t - fx.at) / (fx.open ? OPENS : SHUTS), 0, 1),
        s = 1 - Math.pow(1 - x, 2);
      return fx.open
        ? { y: s, z: smooth(0, 0.12, x) * (1 - smooth(0.12, 0.75, x)) }
        : { y: 1 - x * x * (3 - 2 * x), z: smooth(0.45, 0.85, x) * (1 - smooth(0.88, 1, x)) };
    };
    /* ---- tiling noise volume: r,g,a = value fbm at rising frequency, b = cellular ---- */
    const noise = (() => {
      const n = 64,
        D = new Uint8Array(n * n * n * 4),
        R = GEN.rng(90210),
        tmp = new Float32Array(n * n * n);
      const octs = (per, ch) => {
        tmp.fill(0);
        let amp = 1;
        for (const p of per) {
          const lat = new Float32Array(p * p * p);
          for (let i = 0; i < lat.length; i++) lat[i] = R();
          const st = n / p,
            I = new Int32Array(n),
            J = new Int32Array(n),
            W = new Float32Array(n);
          for (let i = 0; i < n; i++) {
            const x = i / st,
              f = Math.floor(x),
              t = x - f;
            I[i] = f % p;
            J[i] = (f + 1) % p;
            W[i] = t * t * t * (t * (t * 6 - 15) + 10);
          }
          let q = 0;
          for (let z = 0; z < n; z++)
            for (let y = 0; y < n; y++) {
              const a = (I[z] * p + I[y]) * p,
                b = (I[z] * p + J[y]) * p,
                c = (J[z] * p + I[y]) * p,
                d = (J[z] * p + J[y]) * p,
                wy = W[y],
                wz = W[z];
              for (let x = 0; x < n; x++, q++) {
                const i = I[x],
                  j = J[x],
                  w = W[x];
                const e =
                    (lat[a + i] * (1 - w) + lat[a + j] * w) * (1 - wy) +
                    (lat[b + i] * (1 - w) + lat[b + j] * w) * wy,
                  g =
                    (lat[c + i] * (1 - w) + lat[c + j] * w) * (1 - wy) +
                    (lat[d + i] * (1 - w) + lat[d + j] * w) * wy;
                tmp[q] += amp * (e * (1 - wz) + g * wz);
              }
            }
          amp *= 0.5;
        }
        let m = 0,
          s = 0;
        for (const v of tmp) m += v;
        m /= tmp.length;
        for (const v of tmp) s += (v - m) * (v - m);
        s = Math.sqrt(s / tmp.length);
        for (let i = 0; i < tmp.length; i++)
          D[i * 4 + ch] = clamp((0.5 + ((tmp[i] - m) / s) * 0.175) * 255, 0, 255);
      };
      octs([4, 8, 16], 0);
      octs([8, 16, 32], 1);
      octs([16, 32], 3);
      const c = 8,
        pt = new Float32Array(c * c * c * 3);
      for (let i = 0; i < pt.length; i++) pt[i] = R();
      const st = n / c;
      for (let z = 0, q = 0; z < n; z++)
        for (let y = 0; y < n; y++)
          for (let x = 0; x < n; x++, q++) {
            const X = x / st,
              Y = y / st,
              Z = z / st,
              a = X | 0,
              b = Y | 0,
              d = Z | 0;
            let m = 9;
            for (let k = -1; k < 2; k++)
              for (let j = -1; j < 2; j++)
                for (let i = -1; i < 2; i++) {
                  const u = (a + i + c) % c,
                    v = (b + j + c) % c,
                    w = (d + k + c) % c,
                    o = ((w * c + v) * c + u) * 3;
                  const e = a + i + pt[o] - X,
                    f = b + j + pt[o + 1] - Y,
                    g = d + k + pt[o + 2] - Z,
                    h = e * e + f * f + g * g;
                  if (h < m) m = h;
                }
            D[q * 4 + 2] = clamp(Math.sqrt(m) * 255, 0, 255);
          }
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_3D, t);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, n, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, D);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
      return t;
    })();

    /* ---- cubemaps ---- */
    function cube(size, mip) {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
      gl.texStorage2D(gl.TEXTURE_CUBE_MAP, mip ? Math.log2(size) + 1 : 1, gl.RGBA8, size, size);
      gl.texParameteri(
        gl.TEXTURE_CUBE_MAP,
        gl.TEXTURE_MIN_FILTER,
        mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return { t, size, mip };
    }
    const big = soft && !opts.full ? 512 : 1024;
    const skyCube = cube(big, false);
    const slots = [big, 512, 256].map((s) => [cube(s, true), cube(s, true)]);
    const bakeFb = gl.createFramebuffer();
    const HT = 258,
      hTile = (() => {
        const t = gl.createTexture(),
          f = gl.createFramebuffer(),
          r32 = !!gl.getExtension('EXT_color_buffer_float');
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          r32 ? gl.R32F : gl.RGBA16F,
          HT,
          HT,
          0,
          r32 ? gl.RED : gl.RGBA,
          r32 ? gl.FLOAT : gl.HALF_FLOAT,
          null,
        );
        for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
          gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
        gl.bindFramebuffer(gl.FRAMEBUFFER, f);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
        return { t, f };
      })();
    let bake = { jobs: [], i: 0, total: 0 };
    function planBake(w) {
      const jobs = [];
      const add = (pr, targets, uni) => {
        const s = targets[0].size,
          ts = Math.min(256, s);
        for (let f = 0; f < 6; f++)
          for (let y = 0; y < s; y += ts)
            for (let x = 0; x < s; x += ts) {
              const j = { pr, targets, uni, f, x, y, ts, s };
              if (pr === P.rock) {
                jobs.push({ ...j, pr: P.height, height: true }, j);
                if (uni.uCloud[0] > 0) jobs.push({ ...j, pr: P.cloud, alpha: true });
              } else jobs.push(j);
            }
        if (targets[0].mip) for (const t of targets) jobs.push({ mip: t });
      };
      const k = w.sky,
        g = k.gal;
      add(P.sky, [skyCube], {
        uSeed: k.seed,
        uC1: k.c[0],
        uC2: k.c[1],
        uC3: k.c[2],
        uNeb: [k.cover, 0, k.scale, k.bright],
        uBand: [...k.band, k.bandAmt],
        uGal: g ? [...g.dir, g.size] : [0, 0, 0, 0],
        uGalN: g ? g.n : [0, 1, 0],
        ...galU(w.gals),
      });
      for (const b of w.bodies) {
        const pal = new Float32Array(b.pal.flat());
        if (b.gas)
          add(P.gas, slots[b.slot], {
            uSeed: b.seed,
            uPal: pal,
            uBands: b.bands,
            uTurb: b.turb,
            uContrast: b.con,
            uStorm: b.storm,
          });
        else
          add(P.rock, slots[b.slot], {
            uSeed: b.seed,
            uPal: pal,
            uF: b.F,
            uWarp: b.warp,
            uRidge: b.ridge,
            uCrater: b.crater,
            uSea: b.sea,
            uIce: b.ice,
            uBump: b.bump,
            uLava: b.lava,
            uCity: b.city,
            uCrack: b.crack,
            uCloud: b.cloud,
          });
      }
      bake = { jobs, i: 0, total: jobs.length };
    }
    function stepBake(n, force) {
      gl.disable(gl.BLEND);
      gl.bindVertexArray(empty);
      while (n-- > 0 && bake.i < bake.total) {
        const j = bake.jobs[bake.i];
        if (j.mip) {
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_CUBE_MAP, j.mip.t);
          gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
          bake.i++;
          continue;
        }
        if (!ready(j.pr, force)) {
          if (j.pr.bad) {
            bake.i++;
            continue;
          }
          break;
        }
        if (j.height) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, hTile.f);
          gl.viewport(0, 0, j.ts + 2, j.ts + 2);
          use(j.pr, j.uni);
          set('uFace', j.f);
          set('uSize', j.s);
          set('uOrg', [j.x - 1, j.y - 1]);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
          bake.i++;
          continue;
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, bakeFb);
        const two = j.targets.length > 1 && !j.alpha;
        if (j.alpha) gl.colorMask(false, false, false, true);
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_CUBE_MAP_POSITIVE_X + j.f,
          j.targets[0].t,
          0,
        );
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT1,
          gl.TEXTURE_CUBE_MAP_POSITIVE_X + j.f,
          two ? j.targets[1].t : null,
          0,
        );
        gl.drawBuffers(two ? [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1] : [gl.COLOR_ATTACHMENT0]);
        gl.viewport(0, 0, j.s, j.s);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(j.x, j.y, j.ts, j.ts);
        if (use(j.pr, j.uni)) {
          set('uFace', j.f);
          set('uSize', j.s);
          if (j.pr === P.rock) {
            set('uH', hTile.t);
            set('uTile', [j.x, j.y]);
          }
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
        gl.disable(gl.SCISSOR_TEST);
        if (j.alpha) gl.colorMask(true, true, true, true);
        bake.i++;
      }
    }

    /* ---- geometry ---- */
    const empty = gl.createVertexArray();
    const starBuf = gl.createBuffer(),
      starVao = gl.createVertexArray();
    gl.bindVertexArray(starVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
      gl.vertexAttribDivisor(i, 1);
    }
    const FL = 64,
      flareData = new Float32Array(FL * 10),
      flareBuf = gl.createBuffer(),
      flareVao = gl.createVertexArray();
    gl.bindVertexArray(flareVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, flareBuf);
    gl.bufferData(gl.ARRAY_BUFFER, flareData.byteLength, gl.DYNAMIC_DRAW);
    [
      [4, 0],
      [4, 16],
      [2, 32],
    ].forEach(([n, o], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 40, o);
      gl.vertexAttribDivisor(i, 1);
    });
    function ico(sub) {
      const t = (1 + Math.sqrt(5)) / 2;
      let v = [
        [-1, t, 0],
        [1, t, 0],
        [-1, -t, 0],
        [1, -t, 0],
        [0, -1, t],
        [0, 1, t],
        [0, -1, -t],
        [0, 1, -t],
        [t, 0, -1],
        [t, 0, 1],
        [-t, 0, -1],
        [-t, 0, 1],
      ].map((a) => {
        const l = Math.hypot(...a);
        return a.map((x) => x / l);
      });
      let f = [
        [0, 11, 5],
        [0, 5, 1],
        [0, 1, 7],
        [0, 7, 10],
        [0, 10, 11],
        [1, 5, 9],
        [5, 11, 4],
        [11, 10, 2],
        [10, 7, 6],
        [7, 1, 8],
        [3, 9, 4],
        [3, 4, 2],
        [3, 2, 6],
        [3, 6, 8],
        [3, 8, 9],
        [4, 9, 5],
        [2, 4, 11],
        [6, 2, 10],
        [8, 6, 7],
        [9, 8, 1],
      ];
      for (let s = 0; s < sub; s++) {
        const m = {},
          g = [];
        const mid = (a, b) => {
          const k = a < b ? a + '_' + b : b + '_' + a;
          if (m[k] != null) return m[k];
          const p = v[a].map((x, i) => x + v[b][i]),
            l = Math.hypot(...p);
          v.push(p.map((x) => x / l));
          return (m[k] = v.length - 1);
        };
        for (const [a, b, c] of f) {
          const x = mid(a, b),
            y = mid(b, c),
            z = mid(c, a);
          g.push([a, x, z], [b, y, x], [c, z, y], [x, y, z]);
        }
        f = g;
      }
      return { v, f };
    }
    const instBuf = gl.createBuffer();
    const meshes = [];
    {
      const R = GEN.rng(77);
      for (let k = 0; k < 3; k++) {
        const cuts = [];
        for (let i = 0; i < 17; i++) {
          const z = R.r(-1, 1),
            a = R.r(0, 6.283),
            s = Math.sqrt(1 - z * z);
          cuts.push([Math.cos(a) * s, z, Math.sin(a) * s, R.r(0.62, 0.93)]);
        }
        const ph = [R.r(0, 6), R.r(0, 6), R.r(0, 6)];
        meshes.push(
          [4, 2].map((sub) => {
            const { v, f } = ico(sub);
            const q = v.map((d) => {
              let r =
                1 +
                0.1 * Math.sin(d[0] * 4 + ph[0]) * Math.sin(d[1] * 5 + ph[1]) +
                0.06 * Math.sin(d[2] * 9 + ph[2]) * Math.sin(d[0] * 8);
              for (const c of cuts) {
                const e = d[0] * c[0] + d[1] * c[1] + d[2] * c[2];
                if (e > 0.01) {
                  const m = c[3] / e;
                  if (m < r) r = r * 0.12 + m * 0.88;
                }
              }
              return d.map((x) => x * r);
            });
            const nn = q.map(() => [0, 0, 0]);
            for (const [a, b, c] of f) {
              const u = q[b].map((x, i) => x - q[a][i]),
                w = q[c].map((x, i) => x - q[a][i]);
              const n = [
                u[1] * w[2] - u[2] * w[1],
                u[2] * w[0] - u[0] * w[2],
                u[0] * w[1] - u[1] * w[0],
              ];
              for (const i of [a, b, c]) for (let j = 0; j < 3; j++) nn[i][j] += n[j];
            }
            const D = new Float32Array(q.length * 6);
            q.forEach((p, i) => {
              const l = Math.hypot(...nn[i]) || 1;
              D.set([...p, nn[i][0] / l, nn[i][1] / l, nn[i][2] / l], i * 6);
            });
            const vb = gl.createBuffer(),
              ib = gl.createBuffer(),
              vao = gl.createVertexArray();
            gl.bindVertexArray(vao);
            gl.bindBuffer(gl.ARRAY_BUFFER, vb);
            gl.bufferData(gl.ARRAY_BUFFER, D, gl.STATIC_DRAW);
            gl.enableVertexAttribArray(0);
            gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
            gl.enableVertexAttribArray(1);
            gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
            gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(f.flat()), gl.STATIC_DRAW);
            for (let i = 2; i < 5; i++) {
              gl.enableVertexAttribArray(i);
              gl.vertexAttribDivisor(i, 1);
            }
            return { vao, n: f.length * 3 };
          }),
        );
      }
    }
    gl.bindVertexArray(null);
    /* ---- gas stream ribbons ---- */
    const stBuf = gl.createBuffer(),
      stVao = gl.createVertexArray();
    gl.bindVertexArray(stVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, stBuf);
    [
      [4, 0],
      [4, 16],
      [3, 32],
    ].forEach(([n, o], i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, gl.FLOAT, false, 44, o);
    });
    gl.bindVertexArray(null);
    /* ---- lightning ---- three channels, each firing at most once per slot. An event is one stroke and at
    most one softer restrike, with a ramped front, so no patch of screen flashes above 3 Hz. */
    const h1 = (a, b) => {
      let x = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
      x ^= x >>> 15;
      x = Math.imul(x, 0x2c1b3c6d);
      x ^= x >>> 13;
      return (x >>> 0) / 4294967296;
    };
    const flashes = new Float32Array(12),
      dark = new Float32Array(12);
    function strikes(b, t, dir) {
      if (!b || cfg.reduce) return dark;
      for (let i = 0; i < 3; i++) {
        const x = t / b.p + i * 0.37,
          n = Math.floor(x),
          s = (x - n) * b.p,
          k = b.seed * 7 + i * 131;
        let I = 0;
        if (api.flashAll) I = 1;
        else if (h1(k, n) < 0.72) {
          const d = h1(k + 1, n) * b.p * 0.35,
            p = s - d,
            e = (v) => (v < 0 ? 0 : Math.min(1, v / 0.05) * Math.exp(-Math.max(0, v - 0.05) * 5.5));
          I = e(p) * (0.6 + 0.4 * h1(k + 2, n)) + (h1(k + 3, n) < 0.55 ? 0.6 * e(p - 0.36) : 0);
        }
        const v = dir(h1(k + 4, n), h1(k + 5, n), h1(k + 6, n));
        flashes[i * 4] = v[0];
        flashes[i * 4 + 1] = v[1];
        flashes[i * 4 + 2] = v[2];
        flashes[i * 4 + 3] = I;
      }
      return flashes;
    }
    const galU = (l) => {
      const o = { uGx: [], uGn: [], uGa: [], uGb: [] };
      for (let i = 0; i < 3; i++) {
        const g = l && l[i];
        o.uGx.push(...(g ? [...g.dir, g.size] : [0, 0, -1, 0]));
        o.uGn.push(...(g ? [...g.n, g.lum] : [0, 1, 0, 0]));
        o.uGa.push(...(g ? g.a : [0, 0, 0, 0]));
        o.uGb.push(...(g ? g.b : [0, 0, 0, 0]));
      }
      return o;
    };
    /* solar flare clock. age is seconds into the eruption, or -1 between them. Reduced motion holds one still, with no flash. */
    const mix3 = (a, b, t) => a.map((x, i) => x * (1 - t) + b[i] * t);
    const flareAge = (f, t) => {
      if (cfg.reduce) return 3;
      const x = t - f.t0;
      return x < 0 ? -1 : x % f.every;
    };
    const loopAt = (s, t) => {
      const a = flareAge(s.fl, t);
      if (a < 0) return null;
      const x = a - s.delay;
      if (x <= 0) return null;
      const far = s.up > 1;
      return {
        lift: far ? s.up * (1 - Math.exp(-x / 3.2)) : 0.12 + 0.88 * (1 - Math.exp(-x / 1.1)),
        k: smooth(0, 0.35, x) * (far ? 1 - smooth(1.5, 6.5, x) : 1 - smooth(4.5, 10, x)),
      };
    };
    let groups = [];
    function upload(w) {
      parts(w).map(propProg);
      const hole = w.props.find(whirl);
      w.fx = { fire: -1e9, over: -1, open: !!hole && !hole.shut, at: -1e9, until: 0 };
      q.low = null;
      const gate = w.props.find((p) => p.id === 'gate');
      if (gate) {
        w.fx.gate = GATE.make(gate);
        w.fx.gate.still = cfg.reduce;
      }
      let sn = 0;
      for (const s of w.streams) {
        s.first = sn;
        sn += s.n;
      }
      if (sn) {
        const D = new Float32Array(sn * 11);
        for (const s of w.streams) D.set(s.data, s.first * 11);
        gl.bindBuffer(gl.ARRAY_BUFFER, stBuf);
        gl.bufferData(gl.ARRAY_BUFFER, D, gl.STATIC_DRAW);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
      gl.bufferData(gl.ARRAY_BUFFER, w.starData, gl.STATIC_DRAW);
      groups = [];
      if (w.rocks) {
        const D = w.rocks.data,
          n = D.length / 12,
          zs = w.rocks.around
            ? w.rocks.around[2]
            : w.bodies[0] && !w.bodies[0].near
              ? w.bodies[0].pos[2]
              : -1e9;
        const bk = {};
        for (let i = 0; i < n; i++) {
          const z = D[i * 12 + 2],
            s = D[i * 12 + 3],
            k =
              (z < zs ? 0 : 1) +
              '|' +
              (i % 3) +
              '|' +
              (s / Math.max(2, Math.hypot(D[i * 12], D[i * 12 + 1])) > 0.045 ? 0 : 1);
          (bk[k] = bk[k] || []).push(i);
        }
        const O = new Float32Array(D.length);
        let c = 0;
        for (const k in bk) {
          const [a, b, l] = k.split('|').map(Number);
          groups.push({ front: a, mesh: b, lod: l, first: c, n: bk[k].length });
          for (const i of bk[k]) O.set(D.subarray(i * 12, i * 12 + 12), c++ * 12);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
        gl.bufferData(gl.ARRAY_BUFFER, O, gl.STATIC_DRAW);
      }
    }

    /* ---- render targets ---- */
    const IF = hf ? gl.RGBA16F : gl.RGBA8,
      TY = hf ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    /* spare: the set of targets used before this one. A jump goes back and forth between two sizes */
    let T = null,
      spare = null,
      W = 0,
      H = 0;
    /* in a transition, where the picture is all motion, a GPU that is short of time gets colours of half the size */
    const lean = gl.getExtension('EXT_color_buffer_float') && gl.R11F_G11F_B10F;
    function target(w, h, mir, thin) {
      w = Math.max(2, w | 0);
      h = Math.max(2, h | 0);
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, thin ? lean : IF, w, h, 0, thin ? gl.RGB : gl.RGBA, TY, null);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
        gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
        gl.texParameteri(gl.TEXTURE_2D, k, mir ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE);
      const f = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, f, w, h };
    }
    function freeT() {
      if (!T) return;
      for (const x of [T.scene, T.warp, T.mix, T.vol, ...T.ray, ...T.bloom]) {
        gl.deleteTexture(x.t);
        gl.deleteFramebuffer(x.f);
      }
      gl.deleteRenderbuffer(T.dep);
      if (T.ms) {
        gl.deleteFramebuffer(T.ms.f);
        gl.deleteRenderbuffer(T.ms.c);
        gl.deleteRenderbuffer(T.ms.d);
      }
      T = null;
    }
    const freeAll = () => {
      freeT();
      T = spare;
      spare = null;
      freeT();
    };
    /* pace: this GPU's time over the one in BOTH and COST. jump: in a transition, the size of its targets, 1 for the usual */
    const q = {
      tier: 6,
      top: 6,
      wait: [],
      maxPx: 2073600,
      auto: true,
      samples: 4,
      pace: null,
      jump: null,
      thin: false,
      back: null /* the tier to return to after a dear place */,
      low: null /* and the one a space gate opens in */,
    };
    function size() {
      const r = canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      let w = Math.max(2, r.width * dpr),
        h = Math.max(2, r.height * dpr);
      const s = TIERS[q.tier],
        base = Math.min(1, Math.sqrt(q.maxPx / (w * h))),
        most = q.auto ? Math.min(1, Math.sqrt(SHARP / (w * h))) : base,
        k = Math.min(most, base * Math.max(1, s));
      const up = TIERS.findIndex((x) => x >= 1 && base * x >= most * 0.999);
      q.top = up < 0 ? TIERS.length - 1 : up;
      w = Math.round(w * k);
      h = Math.round(h * k);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const k2 = Math.min(1, s) * (q.jump || 1),
        rw = Math.max(2, Math.round(w * k2)),
        rh = Math.max(2, Math.round(h * k2)),
        thin = q.thin,
        fits = () => T && rw === T.scene.w && rh === T.scene.h && thin === T.thin;
      if (fits()) return;
      [T, spare] = [spare, T];
      W = rw;
      H = rh;
      if (fits()) return;
      freeT();
      T = {
        thin,
        scene: target(W, H, true, thin),
        warp: target(W, H, true, thin),
        mix: target(W, H, false, thin),
        vol: target(W / 2, H / 2),
        ray: [target(W / 4, H / 4), target(W / 4, H / 4)],
        bloom: [],
      };
      let a = W / 2,
        b = H / 2;
      for (let i = 0; i < 6 && Math.min(a, b) >= 4; i++) {
        T.bloom.push(target(a, b));
        a /= 2;
        b /= 2;
      }
      T.dep = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, T.dep);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, T.dep);
    }
    function msaa() {
      if (T.ms || !hf) return T.ms;
      const n = Math.min(W * H > 3.7e6 ? 2 : 4, q.samples, gl.getParameter(gl.MAX_SAMPLES));
      if (n < 2) return null;
      const f = gl.createFramebuffer(),
        c = gl.createRenderbuffer(),
        d = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, c);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, T.thin ? lean : IF, W, H);
      gl.bindRenderbuffer(gl.RENDERBUFFER, d);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, gl.DEPTH_COMPONENT24, W, H);
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, c);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.deleteFramebuffer(f);
        q.samples = 0;
        return null;
      }
      return (T.ms = { f, c, d });
    }
    const full = () => {
        gl.bindVertexArray(empty);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      },
      quad = () => {
        gl.bindVertexArray(empty);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
    const into = (t) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.f : null);
      gl.viewport(0, 0, t ? t.w : canvas.width, t ? t.h : canvas.height);
    };

    /* ---- location ---- */
    const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
      sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
      dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
      len = (a) => Math.sqrt(dot(a, a)),
      nrm = (a) => {
        const l = len(a) || 1;
        return [a[0] / l, a[1] / l, a[2] / l];
      };
    const basis = new Float32Array(9);
    let tan = [1, 1],
      eye = [0, 0, 0];
    function view(yaw, pitch, roll, wide) {
      const cy = Math.cos(yaw),
        sy = Math.sin(yaw),
        cp = Math.cos(pitch),
        sp = Math.sin(pitch),
        cr = Math.cos(roll),
        sr = Math.sin(roll);
      const b = [sy * cp, -sp, cy * cp],
        r = [cy, 0, -sy],
        u = [b[1] * r[2] - b[2] * r[1], b[2] * r[0] - b[0] * r[2], b[0] * r[1] - b[1] * r[0]];
      for (let i = 0; i < 3; i++) {
        basis[i] = r[i] * cr + u[i] * sr;
        basis[3 + i] = u[i] * cr - r[i] * sr;
        basis[6 + i] = b[i];
      }
      const as = W / H;
      let ty = 0.44 * wide,
        tx = ty * as;
      if (tx < 0.46 * wide) {
        tx = 0.46 * wide;
        ty = tx / as;
      }
      tan = [tx, ty];
    }
    const toView = (v) => [
      basis[0] * v[0] + basis[1] * v[1] + basis[2] * v[2],
      basis[3] * v[0] + basis[4] * v[1] + basis[5] * v[2],
      basis[6] * v[0] + basis[7] * v[1] + basis[8] * v[2],
    ];
    /* which way everything in this warp turns */
    const handOf = (w, fl) => (fl && (fl.hand || Math.sign(fl.tw))) || w.spin || 1;
    /* On the way out a corkscrew lets go. It does so from the rim: the middle runs on the way it was turning and comes out
       straight, where letting go from the middle would turn the whole picture back. hold is log(4r + 1) at the rim */
    const unwind = (fl, x, hold) => {
      if (!fl || !fl.tw) return fl;
      const k = clamp(x, 0, 1),
        tw = fl.tw * (1 - k * k * k * (k * (k * 6 - 15) + 10));
      return { ...fl, tw, roll: fl.roll + (fl.tw - tw) * hold, hand: handOf(null, fl) };
    };
    /* where a warp's vanishing point sits: x in units of half the height, like q in FS_MIX */
    const focusOf = (w, t) => {
      const b = w.focus || [0, 0];
      return [b[0] + 0.03 * Math.sin(t * 0.7), b[1] + 0.02 * Math.sin(t * 0.9 + 1)];
    };
    /* world-to-object rotation about axis n by angle a: rows are the object's x, axis and z, stored by column */
    const turn = (n, a) => {
      const ca = Math.cos(a),
        sa = Math.sin(a),
        e = nrm([n[1], -n[0], 0]),
        f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]],
        X = e.map((x, i) => x * ca + f[i] * sa),
        Z = e.map((x, i) => -x * sa + f[i] * ca);
      return { X, Z, rot: [X[0], n[0], Z[0], X[1], n[1], Z[1], X[2], n[2], Z[2]] };
    };
    let wave =
      null; /* what bends the picture in finish(), if the place just drawn has such a thing */
    function drawLocation(w, t, travel, stretch, sway, fo) {
      const hump = clamp(Math.abs(stretch[0]), 0, 1);
      /* on a trench run, and after it, the run says where we are */
      const at =
        w.run && !cfg.reduce
          ? WARPRUN.pose(w)
          : { p: [0, 0, -t * 0.012], yaw: 0, pitch: 0, roll: 0 };
      view(
        0.022 * Math.sin(t * 0.11) * sway + at.yaw,
        0.013 * Math.sin(t * 0.083 + 1) * sway + at.pitch,
        0.012 * Math.sin(t * 0.06) * sway + at.roll,
        1 + (stretch[0] < 0 ? 0.18 : -0.12) * hump,
      ); /* the lens narrows on the way in and relaxes on the way out: outward both times */
      const fx = fo ? (fo[0] / (W / H)) * tan[0] : 0,
        fy = fo ? fo[1] * tan[1] : 0,
        axis = nrm([fx, fy, -1]);
      /* leaving for an off-centre warp, fly toward its vanishing point, unless something is in the way. Arrivals come from behind, so they are always clear */
      const far =
        travel > 0 &&
        (w.rocks ||
          w.hole ||
          w.props.length ||
          w.bodies.some((b) => {
            const k = dot(b.pos, axis);
            return (
              k > 0 &&
              len(
                sub(
                  b.pos,
                  axis.map((x) => x * k),
                ),
              ) <
                b.r * 1.3 + 0.1
            );
          }))
          ? 0
          : travel;
      const cam = [
        0.05 * Math.sin(t * 0.09) * sway + fx * far + at.p[0],
        0.03 * Math.sin(t * 0.07) * sway + fy * far + at.p[1],
        -travel + at.p[2],
      ];
      eye = cam;
      const fxT = cfg.reduce ? 1e9 : t,
        /* seconds since the overload began and since it blew; -1 for not yet */
        ov = w.fx.over < 0 ? -1 : fxT - w.fx.over,
        ba = ov < OVER ? -1 : ov - OVER,
        gone = ba > GONE,
        gun = gone ? null : ov < 0 ? weapon(fxT - w.fx.fire) : strain(w.fx.over - w.fx.fire, ov),
        boom = blast(ba);
      const base = w.props.find((p) => p.id === 'battle'),
        gate = w.fx.gate && GATE.uniforms(w.fx.gate, cfg.reduce ? st.since : t);
      const V = { uAxis: axis, uBasis: basis, uTan: tan, uRes: [W, H], uT: t, uNoise: noise };
      const rocks = w.rocks && groups.length,
        ms = rocks ? msaa() : null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, ms ? ms.f : T.scene.f);
      gl.viewport(0, 0, W, H);
      gl.disable(gl.BLEND);
      if (rocks) {
        gl.depthMask(true);
        gl.clearDepth(1);
        gl.clear(gl.DEPTH_BUFFER_BIT);
      }
      const boltSky = w.volume
        ? dark
        : strikes(w.bolt, t, (a, b, c) => nrm([(a * 2 - 1) * 0.72, (b * 2 - 1) * 0.4, -1]));
      use(P.skyDraw, {
        ...V,
        uFl: boltSky,
        uFlC: w.bolt ? w.bolt.c : [0, 0, 0],
        uSky: skyCube.t,
        uStretch: stretch,
        uSkyGain: w.sky.gain * (1 + hump * 0.8),
      });
      full();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      use(P.star, { ...V, uStretch: stretch, uStarGain: w.stars * (1.25 + hump * 1.6) });
      gl.bindVertexArray(starVao);
      gl.drawArraysInstanced(
        gl.TRIANGLE_STRIP,
        0,
        4,
        Math.abs(stretch[0]) + Math.abs(stretch[0] - stretch[1]) > 0.28
          ? Math.min(800, w.starCount)
          : w.starCount,
      );
      if (Math.abs(stretch[0]) + Math.abs(stretch[0] - stretch[1]) < 0.28) {
        use(P.faint, {
          ...V,
          uSky: skyCube.t,
          uStretch: stretch,
          uStarGain: w.stars,
          uBand: [...w.sky.band, w.sky.bandAmt],
          uSeedI: Math.abs(w.sky.seed[0] * 1e6) | 0,
        });
        gl.bindVertexArray(empty);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, FAINT);
      }
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const px = (2 * tan[1]) / H;
      const sun = w.suns[0],
        key = nrm(add(sun.dir, [0, 0.12, sun.dir[2] < -0.3 ? w.key : 0.15]));
      const ahead = (c, r) => toView(c)[2] < r * 1.2;
      if (w.hole) {
        const h = w.hole,
          c = sub(h.pos, cam),
          B = h.r * 11;
        if (ahead(c, B) && len(c) > h.r * 1.5) {
          use(P.hole, {
            ...V,
            uC: c,
            uR: h.r,
            uB: B,
            uN: h.n,
            uHot: h.hot,
            uCool: h.cool,
            uSky: skyCube.t,
          });
          quad();
        }
      }
      const farCam = [cam[0], cam[1], cam[2] * 0.35];
      for (const s of w.suns) {
        const c = sub(s.pos, s.near ? cam : farCam),
          B = s.r * (s.close ? 2.5 : 4);
        if (ahead(c, B)) {
          use(P.sun, {
            ...V,
            uC: c,
            uR: s.r,
            uB: B,
            uPx: px,
            uHot: s.hot,
            uCool: s.cool,
            uGain: s.gain,
            uAct: s.act,
          });
          quad();
        }
      }
      if (w.streams.length && ready(P.stream, true)) {
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.bindVertexArray(stVao);
        for (const s of w.streams) {
          const e = s.fl ? loopAt(s, t) : null;
          if (s.fl && (!e || e.k < 0.01)) continue;
          use(P.stream, {
            ...V,
            uCam: s.far ? farCam : cam,
            uFlow: s.flow,
            uSeed: s.seed,
            uStar: s.fl ? s.fl.star : [0, 0, 0, 0],
            uLift: e ? e.lift : 1,
            uGain: s.gain * (e ? e.k * s.fl.power : 1),
            uHot: s.hot,
            uCool: s.cool,
          });
          gl.bindVertexArray(stVao);
          gl.drawArrays(gl.TRIANGLE_STRIP, s.first, s.n);
        }
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      const rockPass = (front) => {
        if (!rocks) return;
        const a = w.rocks;
        gl.disable(gl.BLEND);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        use(P.rocks, {
          ...V,
          uCam: cam,
          uDrift: a.around ? [0, 0, 0] : [0.012, 0.002, 0.02],
          uL: key,
          uSun: sun.light,
          uAmbC: w.amb,
          uGlow: a.glow || [0, 0, 0],
          uHotRock: a.hot || 0,
          uFogD: 0.006,
          uFogC: w.amb.map((x) => x * 0.35),
        });
        for (const g of groups) {
          if (g.front !== front) continue;
          const m = meshes[g.mesh][g.lod];
          gl.bindVertexArray(m.vao);
          gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
          for (let i = 0; i < 3; i++)
            gl.vertexAttribPointer(2 + i, 4, gl.FLOAT, false, 48, g.first * 48 + i * 16);
          gl.drawElementsInstanced(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0, g.n);
        }
        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
      };
      const order = w.bodies.map((b) => ({ b, c: sub(b.pos, cam) }));
      for (const p of w.props)
        if (!(gone && p === base))
          order.push({ p, b: { r: p.r * p.occ }, c: sub(p.pos, p.far ? farCam : cam) });
      const anchor = w.rocks && w.rocks.around;
      order.forEach((o) => (o.d = len(o.c)));
      order.sort((a, b) => b.d - a.d);
      let did = false;
      for (const { b, c, d, p } of order) {
        if (!did && (anchor ? (p || b).pos === anchor : b.slot === 0 && !b.near)) {
          rockPass(0);
          did = true;
        }
        if (p) {
          const B = p.r * p.B;
          if (!ahead(c, B)) continue;
          let par = p.par;
          if (whirl(p)) {
            const m = mouth(w.fx, fxT);
            if (m.y <= 0 && m.z <= 0) continue;
            par = [1, m.y, m.z, 0];
          } else if (gun && p.id === 'battle') par = [gun.dish, gun.ball, gun.beam, gun.over || 0];
          const L = p.light || (w.trueLight ? nrm(sun.dir) : key);
          if (
            use(propProg(p.id), {
              ...V,
              uC: c,
              uB: B,
              uR: p.r,
              uPx: px,
              uRot: p.dial ? gate.rot : turn(p.n, p.phase + t * p.spin).rot,
              uL: L,
              uSun: sun.light,
              uAmbC: w.amb,
              uGlow: p.glow,
              uPar: par,
              uSeed: p.seed == null ? (w.seed % 97) * 0.37 : p.seed,
              uSky: skyCube.t,
              ...(p.cols ? { uC1: p.cols[0], uC2: p.cols[1], uC3: p.cols[2] } : {}),
              ...(p.dial && gate.body),
            })
          )
            quad();
          /* the water it throws out, in a box of its own: a ball round the middle of it */
          if (p.dial && gate.plume) {
            const { t: age, length, light, torn } = gate.plume,
              mid = length * 0.56;
            if (
              use(propProg('plume'), {
                ...V,
                uC: add(
                  c,
                  gate.front.map((x) => x * mid * p.r),
                ),
                uB: p.r * Math.hypot(0.98, length * 0.62 + 0.06),
                uR: p.r,
                uRot: gate.rot,
                uL: L,
                uPar: [age, length, light, torn],
                uGlow: [mid, w.fx.gate.calm, 0],
                uSeed: (w.fx.gate.seed % 97) * 0.37 + w.fx.gate.calls * 3.1,
              })
            )
              quad();
          }
          continue;
        }
        const ext = b.r * Math.max(1 + b.atmH * 4.6, b.ring ? b.ring.out * 1.01 : 1.002);
        if (!ahead(c, ext) || d < b.r * 1.02) continue;
        const n = b.ring
            ? b.ring.n
            : b.n || nrm([Math.sin(b.tilt[0]), Math.cos(b.tilt[0]), b.tilt[1]]),
          { X, Z, rot } = turn(n, b.phase + t * b.spin * 2);
        /* the key light is pulled toward the camera, or every scene with its sun in shot is a black disc */
        const L = w.trueLight
          ? nrm(sun.dir)
          : sun.close
            ? nrm(add(nrm(sub(sun.pos, b.pos)), [0, 0.1, 0.75]))
            : w.hole
              ? nrm(add(nrm(sub(w.hole.pos, b.pos)), [0, 0.1, 0.6]))
              : key;
        const lg = sun.close ? 1.25 : 1.35;
        let light = sun.light.map((x) => x * lg);
        if (w.suns[1]) light = light.map((x, i) => x * 0.8 + w.suns[1].light[i] * 0.35);
        if (w.hole) light = w.hole.hot.map((x) => x * 1.15);
        /* strikes land on the half of the globe that faces us, given in the planet's own frame */
        const bl = strikes(b.bolt, t, (x, y, z) => {
          const vw = nrm(c),
            m = nrm([
              (x * 2 - 1) * 0.85 - vw[0] - L[0] * 0.75,
              (y * 2 - 1) * 0.85 - vw[1] - L[1] * 0.75,
              (z * 2 - 1) * 0.6 - vw[2] - L[2] * 0.75,
            ]);
          return [dot(X, m), dot(n, m), dot(Z, m)];
        });
        use(P.planet, {
          ...V,
          uFl: bl,
          uFlC: b.bolt ? b.bolt.c : [0, 0, 0],
          uGas: b.gas ? 1 : 0,
          uNear: b.near || 0,
          uC: c,
          uB: ext,
          uR: b.r,
          uPx: px,
          uRot: rot,
          uL: L,
          uSun: light,
          uAtm: b.atm,
          uDusk: b.dusk,
          uGlow: b.glow || [0, 0, 0],
          uAmbC: w.amb,
          uAmb: 1,
          uPop: boom
            ? [
                ...sub(base.pos, cam),
                (boom.flash * 60 + 34 * smooth(0, GONE, ba) * boom.glow * Math.exp(-ba / 7)) *
                  base.r *
                  base.r,
              ]
            : [0, 0, 0, 0],
          uEmis: b.lava ? 1 : b.city ? 2 : 0,
          uCloudRot: t * b.spin * 0.7,
          uAtmH: b.atmH,
          uM0: slots[b.slot][0].t,
          uM1: slots[b.slot][1].t,
          uRing: b.ring ? [b.ring.in, b.ring.out, b.ring.seed, b.ring.op] : [0, 0, 0, 0],
          uRingN: b.ring ? b.ring.n : [0, 1, 0],
          uRingC: b.ring ? b.ring.col : [0, 0, 0],
        });
        quad();
      }
      if (!did) rockPass(0);
      rockPass(1);
      if (gun) {
        const p = base;
        gl.blendFunc(gl.ONE, gl.ONE);
        /* the beam runs out past the camera, so its box is the whole frame */
        if (
          use(propProg('laser'), {
            ...V,
            uC: sub(p.pos, cam),
            uB: 1e4,
            uR: p.r,
            uPx: px,
            uRot: turn(p.n, p.phase + t * p.spin).rot,
            uPar: [gun.eight, gun.ball, gun.beam, gun.reach],
            uGlow: [gun.fade, gun.over || 0, 0],
          })
        )
          quad();
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      const mid = boom && toView(sub(base.pos, cam)),
        rip = mid && mid[2] < -0.1 && ripple(ba),
        calm = cfg.calm ? 0.6 : 1,
        on = 1 - smooth(0.05, 0.4, hump),
        scale = rip && base.r / -mid[2] / tan[1];
      wave =
        rip && (rip.k + rip.well) * on > 0.001
          ? {
              uWave: [
                mid[0] / -mid[2] / tan[1],
                mid[1] / -mid[2] / tan[1],
                rip.r * scale,
                rip.k * calm * on,
              ],
              uWell: [rip.well * calm * on, boom.gas * 1.5 * scale, cfg.calm ? 0 : 1],
            }
          : null;
      if (boom) {
        const p = base,
          b = w.bodies[0],
          X = {
            ...V,
            uC: sub(p.pos, cam),
            uB: 1e4,
            uR: p.r,
            uRot: turn(p.n, p.phase + t * p.spin).rot,
            uPar: [ba, boom.gas, boom.ring, boom.flash],
            uGlow: [boom.glow, 0, 0],
            uSeed: (w.seed % 97) * 0.37,
            uBo: b ? [...sub(b.pos, cam), b.r] : [0, 0, 0, 0],
          };
        if (use(propProg('blast'), X)) quad();
        gl.blendFunc(gl.ONE, gl.ONE);
        if (use(propProg('sparks'), X)) {
          gl.bindVertexArray(empty);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, SPARKS);
        }
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      }
      if (ms) {
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.f);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.scene.f);
        gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
      if (w.volume) {
        const v = w.volume;
        const bolt = strikes(w.bolt, t, (a, b, c) => {
          const z = 13 + c * 20;
          return [(a * 2 - 1) * z * 0.62, (b * 2 - 1) * z * 0.34, -z];
        });
        into(T.vol);
        gl.disable(gl.BLEND);
        use(P.vol, {
          ...V,
          uRes: [T.vol.w, T.vol.h],
          uCam: [cam[0] + v.off[0], cam[1] + v.off[1], cam[2] - t * 0.55 + v.off[2] + 2000],
          uC1: v.c[0],
          uC2: v.c[1],
          uC3: v.c[2],
          uCov: v.cov,
          uL: sun.dir,
          uSun: sun.light,
          uDen: v.den,
          uFl: bolt,
          uFlC: w.bolt ? w.bolt.c : [0, 0, 0],
        });
        full();
        into(T.scene);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        use(P.blit, { uTex: T.vol.t, uRes: [W, H] });
        full();
      }
      /* light shafts, where there is gas to show them and the light is in or near the frame */
      {
        const s = w.suns[0],
          c = sub(s.pos, s.near ? cam : farCam),
          v = toView(c),
          g = w.rays * (1 - clamp(hump * 1.5, 0, 1));
        if (g > 0.02 && v[2] < 0 && !cfg.noRays) {
          const x = v[0] / -v[2] / tan[0],
            y = v[1] / -v[2] / tan[1],
            k = g * smooth(1.7, 1.0, Math.max(Math.abs(x), Math.abs(y)));
          if (k > 0.02) {
            const shell = w.props.find((p) => p.id === 'dyson');
            const bo = new Float32Array(24);
            let n = 0;
            for (const o of order)
              if (n < 6 && o.b.r > 0 && o.d > o.b.r * 1.02 && !(shell && o.d > len(c)))
                bo.set([...o.c, o.b.r], 4 * n++);
            const R = {
                ...V,
                uLn: [x, y],
                uBo: bo,
                uSky: skyCube.t,
                uVol: w.volume ? 1 : 0,
                uShell: shell ? 1 : 0,
              },
              [a, b] = T.ray;
            gl.disable(gl.BLEND);
            into(a);
            if (shell)
              use(P.rayH, {
                ...R,
                uRes: [a.w, a.h],
                uC: c,
                uR: shell.r,
                uRot: turn(shell.n, shell.phase + t * shell.spin).rot,
                uPar: shell.par,
                uSeed: shell.seed,
              });
            else use(P.rayM, { ...R, uRes: [a.w, a.h], uCl: T.vol.t });
            full();
            if (!shell) {
              into(b);
              use(P.rayB, { uTex: a.t, uRes: [a.w, a.h], uLn: [x, y], uLen: 0.094 });
              full();
              into(a);
              use(P.rayB, { uTex: b.t, uRes: [a.w, a.h], uLn: [x, y], uLen: 0.94 });
              full();
            }
            into(T.scene);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.ONE, gl.ONE);
            use(P.rayC, {
              ...R,
              uTex: a.t,
              uSun: shell
                ? shell.glow.map((x) => (x / Math.max(...shell.glow)) * Math.max(...s.light))
                : s.light,
              uGain: k,
            });
            full();
            gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
          }
        }
      }
      /* flares: visibility is solved on the CPU against the same spheres that were just drawn */
      let nf = 0;
      const put = (x, y, s, k, c, g, sx, ex) => {
        if (nf >= FL || g <= 0.001) return;
        flareData.set([x, y, s, k, c[0], c[1], c[2], g, sx || 1, ex || 0], nf++ * 10);
      };
      for (const s of w.suns) {
        const c = sub(s.pos, s.near ? cam : farCam),
          v = toView(c);
        if (v[2] >= 0) continue;
        const x = v[0] / -v[2] / tan[0],
          y = v[1] / -v[2] / tan[1];
        const edge = smooth(1.35, 0.9, Math.max(Math.abs(x), Math.abs(y)));
        if (edge <= 0) continue;
        let vis = edge;
        const sd = nrm(c),
          sa = s.r / len(c);
        for (const o of order) {
          const cd = dot(sd, o.c) / o.d;
          if (cd <= 0 || !o.b.r) continue;
          const an = Math.acos(clamp(cd, -1, 1)),
            pr = Math.asin(clamp(o.b.r / o.d, 0, 1));
          vis *= smooth(pr - sa * 0.8, pr + sa * 1.1, an);
        }
        if (w.hole) {
          const hc = sub(w.hole.pos, cam),
            hd = len(hc),
            cd = dot(sd, hc) / hd;
          if (cd > 0)
            vis *= smooth((w.hole.r * 2) / hd, (w.hole.r * 4) / hd, Math.acos(clamp(cd, -1, 1)));
        }
        const fade = 1 - clamp(hump * 1.6, 0, 1);
        vis *= fade * (w.volume ? 0.55 : 1);
        if (vis < 0.01) continue;
        const k = s.light,
          kc = s.cool,
          m = s.close ? 0.25 : clamp(0.55 + sa * 22, 0.5, 1.1);
        const mix = (a, b, t) => a.map((z, i) => z * (1 - t) + b[i] * t);
        if (!s.close) {
          put(x, y, 0.8 * m, 0, k, 1.0 * vis);
          put(x, y, 0.55 * m, 4, k, 0.75 * vis, 1, t * 0.01 + x);
          put(x, y, 0.17, 3, mix(k, [0.45, 0.65, 1.2], 0.5), 0.5 * vis, 9);
          put(x, y, 0.5, 1, k, 0.01 * vis);
        } else put(x, y, 0.12, 3, kc, 0.25 * vis, 14);
        const gg = vis * m;
        const G = [
          [0.52, 0.045, 2, 0.05],
          [0.3, 0.028, 0, 0.22],
          [-0.22, 0.032, 2, 0.05],
          [-0.46, 0.085, 2, 0.026],
          [-0.62, 0.03, 0, 0.18],
          [-0.95, 0.15, 2, 0.016],
          [-1.25, 0.34, 1, 0.007],
          [1.34, 0.065, 2, 0.025],
        ];
        G.forEach(([f, z, kind, g], i) =>
          put(
            x * f,
            y * f,
            z * (1 + 0.4 * m),
            kind,
            mix([k, [0.4, 0.8, 1], [1, 0.6, 0.35], [0.55, 0.5, 1]][i % 4], k, 0.45),
            g * gg,
            1,
          ),
        );
      }
      for (const k of w.glows) {
        const v = toView(sub(k.pos, cam));
        if (v[2] >= 0) continue;
        put(
          v[0] / -v[2] / tan[0],
          v[1] / -v[2] / tan[1],
          k.size,
          k.kind,
          k.c,
          k.g * (k.of === 'gate' ? gate.light : 1) * (1 - clamp(hump * 1.6, 0, 1)),
          1,
          k.kind === 3 ? 10 : 0,
        );
      }
      /* the flash at a flare's root: a quick rise, a slow fall, and local to the site */
      for (const f of w.flares) {
        const a = flareAge(f, t);
        if (a < 0 || cfg.reduce || hump > 0.2) continue;
        const I =
          smooth(0, 0.35, a) *
          (Math.exp(-Math.max(0, a - 0.35) * 0.85) + 0.18 * (1 - smooth(4, 9, a)));
        if (I < 0.01) continue;
        const c = sub(f.site, farCam),
          v = toView(c);
        if (v[2] >= 0) continue;
        let vis = 1;
        const d = nrm(c);
        for (const o of order) {
          const cd = dot(d, o.c) / o.d;
          if (cd > 0)
            vis *= smooth((o.b.r / o.d) * 0.97, (o.b.r / o.d) * 1.03, Math.acos(clamp(cd, -1, 1)));
        }
        const x = v[0] / -v[2] / tan[0],
          y = v[1] / -v[2] / tan[1],
          z = f.r / -v[2] / tan[1],
          g = I * vis * f.power;
        put(x, y, z * 0.5, 0, mix3(f.hot, [1, 1, 1], 0.45), 2.6 * g);
        put(x, y, z * 0.95, 0, f.hot, 0.55 * g);
        put(x, y, z * 0.1, 3, mix3(f.hot, [1, 1, 1], 0.6), 0.7 * g, 10);
      }
      if (nf) {
        into(T.scene);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        gl.bindBuffer(gl.ARRAY_BUFFER, flareBuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, flareData, 0, nf * 10);
        use(P.flare, { uRes: [W, H] });
        gl.bindVertexArray(flareVao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, nf);
      }
      gl.disable(gl.BLEND);
    }

    /* dim: how bright, 1 but in the calm form. way: seconds of the route flown since full warp, which is age unless that was slower */
    function drawWarp(w, t, age, hue, seed, fl, bend = 1, dim = 1, way = age) {
      const tw = fl ? [fl.tw, fl.roll] : [0, 0],
        v = fl ? fl.v : 1;
      into(T.warp);
      gl.disable(gl.BLEND);
      const hand = handOf(w, fl);
      const fo = focusOf(w, t);
      use(warpP[w.id], {
        uRes: [W, H],
        uFocus: fo,
        uT: t,
        uAge: Math.max(0, age),
        uHue: hue,
        uSeed: seed,
        uTw: tw,
        uHand: hand,
        uDim: dim,
        uNoise: noise,
        ...(w.path ? w.path(t, way, seed, bend) : {}),
      });
      full();
      const k = w.trail;
      if (k && ready(P.trail, true)) {
        /* a tighter spiral needs more pieces to stay a curve */
        const seg = k.twist || tw[0] || tw[1] ? Math.ceil(28 * Math.max(1, Math.abs(tw[0]))) : 1;
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        use(P.trail, {
          uRes: [W, H],
          uT: t,
          uTw: tw,
          uSeg: seg,
          uSpeed: k.speed,
          uLen: k.len * clamp(v, 0.35, 2.6),
          uWidth: k.width,
          uGain: k.gain * (0.75 + 0.25 * v) * dim,
          uSplit: k.split,
          uWind: [hand * k.twist, -hand * k.roll * t],
          uInner: k.inner,
          uMode: k.mode,
          uFocus: fo,
        });
        gl.bindVertexArray(empty);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, seg * 2 + 2, k.n);
        gl.disable(gl.BLEND);
      }
    }

    function finish(src, t, fade) {
      gl.disable(gl.BLEND);
      let s = src;
      T.bloom.forEach((b, i) => {
        into(b);
        use(P.down, { uTex: s.t, uRes: [b.w, b.h], uFirst: i ? 0 : 1 });
        full();
        s = b;
      });
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = T.bloom.length - 2; i >= 0; i--) {
        const a = T.bloom[i + 1],
          b = T.bloom[i];
        into(b);
        use(P.up, { uTex: a.t, uRes: [b.w, b.h], uTexel: [1 / a.w, 1 / a.h], uW: 0.85 });
        full();
      }
      gl.disable(gl.BLEND);
      into(null);
      use(P.post, {
        uTex: src.t,
        uBloom: T.bloom[0].t,
        uRes: [canvas.width, canvas.height],
        uT: t,
        uBl: 0.24,
        uFade: fade,
        uWave: (src !== T.warp && wave && wave.uWave) || [0, 0, 0, 0],
        uWell: (src !== T.warp && wave && wave.uWell) || [0, 1, 0],
      });
      full();
    }

    /* what trench.js draws with */
    const kit = (s) => ({
      gl,
      use,
      full,
      empty,
      msaa,
      noise,
      copy: P.blit,
      prog: propProg,
      T: () => T,
      size: () => [W, H],
      rot: (p) => turn(p.n, p.phase + s.lt * p.spin).rot,
      place: () => drawLocation(s.world, s.lt, s.travel, [0, 0], s.sway),
      key: (w) => nrm(add(w.suns[0].dir, [0, 0.12, w.suns[0].dir[2] < -0.3 ? w.key : 0.15])),
      lens(wide) {
        view(0, 0, 0, wide);
        return tan;
      },
      sky(b, tn) {
        const V = {
          uAxis: [0, 0, -1], // as the camera sees it, not as the world does: see pr() in shaders.js
          uBasis: b,
          uTan: tn,
          uRes: [W, H],
          uT: s.lt,
          uNoise: noise,
          uStretch: [0, 0],
        };
        use(P.skyDraw, {
          ...V,
          uFl: dark,
          uFlC: [0, 0, 0],
          uSky: skyCube.t,
          uSkyGain: s.world.sky.gain,
        });
        full();
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE);
        use(P.star, { ...V, uStarGain: s.world.stars * 1.25 });
        gl.bindVertexArray(starVao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, s.world.starCount);
      },
    });

    /* ---- one frame from explicit state: the director and the tests both go through here ---- */
    function draw(s) {
      size();
      wave = null;
      if (s.phase === 'warp') {
        drawWarp(s.warp, s.wt, s.age, s.hue, s.seed, s.fl, 1, s.dim, s.way);
        finish(T.warp, s.wt, s.fade);
        return;
      }
      if (s.phase === 'loc') {
        if (!s.world.run || cfg.reduce || !WARPRUN.scene(kit(s), s))
          drawLocation(s.world, s.lt, s.travel, [0, 0], s.sway);
        finish(T.scene, s.lt, s.fade);
        return;
      }
      const ex = s.phase === 'exit',
        u = s.u,
        p = ex ? 1 - u : u;
      let st;
      if (ex) {
        const v = (1 - u) * (1 - u);
        st = [-0.7 * v, -3.4 * v];
      } else st = [3.2 * Math.pow(u, 2.3), 3.2 * Math.pow(Math.max(0, u - 0.2), 2.3)];
      const fo = focusOf(s.warp, s.wt);
      const tr = TR[s.trans],
        /* some change from one picture to the other everywhere at once: outside that time only one of them shows */
        [from, to] = tr.swap || [-1, 2];
      if (p < to) drawLocation(s.world, s.lt, s.travel, st, s.sway, fo);
      const hold = ex
          ? Math.log(4 * (Math.hypot(W / H, 1) * 1.08 + Math.hypot(fo[0], fo[1])) + 1)
          : 0,
        fl = ex ? unwind(s.fl, u / (tr.k === 5 ? 0.45 : 0.72), hold) : s.fl;
      if (p > from)
        drawWarp(s.warp, s.wt, s.age, s.hue, s.seed, fl, ex ? smooth(0.5, 0, u) : 1, s.dim, s.way);
      into(T.mix);
      use(mixP[s.trans], {
        uA: T.scene.t,
        uW: T.warp.t,
        uNoise: noise,
        uRes: [W, H],
        uP: p,
        uInv: ex ? 1 : 0,
        uFo: fo,
        uSpin: s.spin || s.warp.spin || 1,
        uTw: fl ? [fl.tw, fl.roll, s.fl.tw] : [0, 0, 0],
        uHold: hold,
        uWind: s.warp.trail ? handOf(s.warp, s.fl) * s.warp.trail.twist : 0,
        uT: s.wt,
        uCalm: s.mild || 0,
        uFlash: opts.flash == null ? 1 : opts.flash,
        uTint: s.warp.tint,
        uB1: BURN[(s.burn || 0) % BURN.length][0],
        uB2: BURN[(s.burn || 0) % BURN.length][1],
      });
      full();
      finish(T.mix, s.wt, s.fade);
    }

    /* ---- director ---- */
    const cfg = {
      hold: 16,
      warpDur: 7,
      warp: 'random',
      enter: 'random',
      exit: 'random',
      kind: 'random',
      speed: 'random' /* steady, build */,
      twist: 'random' /* none, steady, grow */,
      flight: null /* the old list for both: see OLD_FLIGHT */,
      reduce: false,
      /* hold back whatever makes a part of the picture flash more than three times a second, in scenes that have such a form.
         A page may set it here at the start or at any time. Scenes ask calmed(), as reduced motion always wants it too */
      calm: opts.calm === undefined ? CALM : !!opts.calm,
    };
    const calmed = () => cfg.calm || cfg.reduce;
    const R = GEN.rng((Math.random() * 2 ** 32) >>> 0);
    let bag = [],
      recent = [];
    const st = {
      phase: 'boot',
      t: 0,
      world: null,
      warp: null,
      enter: 'snap',
      exit: 'snap',
      hue: 0,
      seed: 0,
      since: 0,
      fade: 1,
      calm: 0,
      mild: 0 /* calm as it was when this way in or out began: these do not change halfway */,
      mark: [0, 0],
    };
    function pickWarp() {
      /* a warp this driver will not link is skipped, also when it was the one asked for */
      const flies = (w) => !warpP[w.id].bad;
      const asked = WARPS.find((w) => w.id === cfg.warp);
      if (asked && flies(asked)) return asked;
      bag = bag.filter(flies);
      if (!bag.length) {
        bag = WARPS.filter(flies);
        for (let i = bag.length - 1; i > 0; i--) {
          const j = Math.floor(R() * (i + 1));
          [bag[i], bag[j]] = [bag[j], bag[i]];
        }
        if (bag.length > 1 && bag[bag.length - 1] === st.warp) bag.unshift(bag.pop());
      }
      return bag.pop();
    }
    function plan() {
      const w = pickWarp();
      if (!w) return fail();
      st.warp = w;
      st.enter = cfg.enter === 'random' ? R.pick((calmed() && w.calmEnter) || w.enter) : cfg.enter;
      st.exit = cfg.exit === 'random' ? R.pick(w.exit) : cfg.exit;
      st.hue = R.r(-w.hue, w.hue);
      st.seed = R.r(0, 40);
      Object.assign(st, planFlight(w, cfg, R, calmed()));
      st.wt = st.seed;
      st.burn = Math.floor(R() * BURN.length);
    }
    const fly = (dt) => {
      const to = calmed() ? 1 : 0,
        flying = st.phase === 'enter' || st.phase === 'warp' || st.phase === 'exit';
      st.calm = flying ? clamp(to, st.calm - dt, st.calm + dt) : to;
      st.rim = Math.log(4 * (Math.hypot(W / H, 1) * 1.08 + 0.4) + 1);
      if (st.fl) flyOn(st, dt);
    };
    function newWorld() {
      let k = cfg.kind === 'random' ? null : cfg.kind,
        w; /* no kind of place comes round again until a dozen others have */
      for (let i = 0; i < 40; i++) {
        w = GEN.generate((R() * 2 ** 32) >>> 0, k);
        if (k || !recent.includes(w.family || w.kind)) break;
      }
      recent.push(w.family || w.kind);
      if (recent.length > 12) recent.shift();
      st.world = w;
      upload(w);
      planBake(w);
    }
    /* nothing can be drawn on this device: stop for good and say so once */
    function fail() {
      if (dead) return;
      dead = true;
      cancelAnimationFrame(raf);
      raf = 0;
      if (opts.onFail) opts.onFail();
    }
    const go = (p) => {
      st.phase = p;
      st.t = 0;
      st.leave = false;
      if (p === 'enter' || p === 'exit') st.mild = quiet(st);
      if (opts.onPhase) opts.onPhase(p, st);
    };
    /* a place is not left while something in it is still going off, nor in the second after. The explosion holds only the
       flight's own timing, for its first two seconds: Engage goes at once. So it does from a gate, which takes its time and
       can be left in the middle of anything */
    const busy = () => (!cfg.reduce || st.world.fx.gate) && st.since < st.world.fx.until;
    function engage() {
      if (st.phase === 'loc') {
        /* a trench run is too long to wait for, and there is no way to jump from inside a trench, nor while the flight back still
           moves the camera: dip to black, then warp */
        if (st.world.run && !st.world.run.rest) go('fadeOut');
        else if (busy() && st.world.fx.over < 0 && !st.world.fx.gate) st.leave = true;
        else if (cfg.reduce) go('fadeOut');
        else {
          plan();
          go('enter');
        }
      } else if (st.phase === 'warp') st.cut = true;
    }
    /* end a jump without the motion: cut to black, then fade in the place it left, or the one it was going to */
    function land() {
      if (st.phase === 'warp') go('fadeWait');
      else if (st.phase === 'enter' || st.phase === 'exit') {
        st.since = 20;
        go('fadeIn');
      }
    }
    /* A tap on the picture, in page coordinates. Four things answer: the battle station fires, once in each place, and blows up
       if tapped again while it charges, and a tap on the groove round its middle starts the trench run; the ringed
       station opens the wormhole beyond it; an open wormhole shuts; a space gate dials, and shuts again. True when the tap landed on one of them, also when it has
       nothing more to give, so the page can tell it from a tap on the sky. With reduced motion only the gate does */
    function tap(px, py) {
      const w = st.world,
        k = canvas.getBoundingClientRect();
      if (dead || (cfg.reduce && !w?.fx?.gate) || st.phase !== 'loc' || !k.width || !k.height)
        return false;
      const x = (((px - k.left) / k.width) * 2 - 1) * tan[0],
        y = (1 - ((py - k.top) / k.height) * 2) * tan[1],
        d = nrm([0, 1, 2].map((i) => basis[i] * x + basis[3 + i] * y - basis[6 + i]));
      /* a finger is wider than a distant thing: give it 22 pixels */
      const slack = (44 / k.height) * tan[1],
        t = st.since,
        fx = w.fx,
        still = t >= fx.at + (fx.open ? OPENS : SHUTS);
      /* on a run nothing answers, so the page brings its button back; Engage and Space leave the run */
      if (w.run && !w.run.rest) return w.run.a < TWICE;
      let best = null,
        at = 1e9;
      for (const o of [...w.bodies, ...w.props]) {
        if (o.far || (whirl(o) && !fx.open && still)) continue;
        if (o.id === 'battle' && fx.over >= 0 && t > fx.over + OVER) continue;
        const c = sub(o.pos, eye),
          l = len(c),
          near = dot(c, d),
          r = o.id ? Math.max(o.r, l * slack) : o.r;
        if (near <= 0 || l * l - near * near > r * r) continue;
        const h = near - Math.sqrt(r * r - l * l + near * near);
        if (h < at) {
          at = h;
          best = o;
        }
      }
      if (!best) return false;
      const wait = (s) => (fx.until = Math.max(fx.until, t + s + 1));
      if (best.id === 'gate') {
        const s = GATE.tap(fx.gate, t);
        if (s) wait(s);
        if (s && fx.gate.mode === 'dial') sizePlume(best);
        return true;
      }
      if (best.id === 'battle') {
        const on = sub(
            add(
              eye,
              d.map((x) => x * at),
            ),
            best.pos,
          ),
          groove =
            Math.abs(dot(on, best.n)) <
            Math.max(best.r * 0.12, len(sub(best.pos, eye)) * slack * 0.5);
        /* not while the weapon is at work, nor in the last of the arrival */
        const idle = fx.over < 0 && t - fx.fire > FIRED && t > 4;
        if (groove && idle && RUN.every((id) => ready(propProg(id)))) {
          const from = { p: [0, 0, -t * 0.012], yaw: 0, pitch: 0, roll: 0 };
          WARPRUN.start(w, best, from, (w.seed % 9973) + 1);
          wait(3);
        } else if (fx.fire < 0) {
          fx.fire = t;
          wait(FIRED);
        } else if (fx.over < 0 && t - fx.fire >= TWICE && t - fx.fire < CHARGE) {
          fx.over = t;
          fx.until = t + OVER + 2;
        }
        return true;
      }
      if (best.id !== 'ringbase' && !whirl(best)) return false;
      const open = best.id === 'ringbase';
      if (still && open !== fx.open) {
        fx.open = open;
        fx.at = t;
        wait(open ? OPENS : SHUTS);
      }
      return true;
    }
    /* Every program there is, and the place's own. From a place the next jump can go through any warp and any transition, so
       nothing may be missing by then: asked for too early, it would hold up the picture */
    const locReady = () => {
      parts(st.world).forEach(propProg);
      return progs.map((p) => ready(p) || p.bad).every(Boolean);
    };
    const essentials = [P.trail, P.down, P.up, P.post];
    const perf = { ms: 16.7, cpu: 0, gpu: null, frames: 0, slow: 0, p95: 0 };
    const hist = new Float32Array(120);
    let hi = 0;
    function advance(dt) {
      st.t += dt;
      st.since += dt;
      fly(dt);
      if ((st.phase === 'loc' || st.phase === 'fadeOut') && st.world.run && !cfg.reduce)
        WARPRUN.step(st.world, dt, st.since, calmed());
      if (st.world?.fx.gate) GATE.step(st.world.fx.gate, st.since, dt, calmed(), cfg.reduce);
      const e = TR[st.enter].dur,
        x = TR[st.exit].dur;
      if (st.phase === 'boot') {
        if (essentials.some((p) => p.bad)) return fail();
        /* the warp is chosen at once, so that its program is among the first */
        if (!st.warp || warpP[st.warp.id].bad) plan();
        if (dead) return;
        const first = cfg.reduce ? essentials : [...essentials, warpP[st.warp.id]];
        if (first.map((p) => ready(p)).every(Boolean)) {
          newWorld();
          go(cfg.reduce ? 'fadeWait' : 'warp');
        }
        return;
      }
      if (st.phase === 'loc' && !st.held && (st.leave || st.t > cfg.hold) && !busy()) engage();
      else if (st.phase === 'enter' && st.t >= e) {
        newWorld();
        st.cut = st.dip = false;
        go('warp');
      } else if (
        st.phase === 'warp' &&
        (st.t >= cfg.warpDur || st.cut) &&
        /* calm, a twist is let out first: the ways out would do it in one second */
        !(st.lull && calmed() && Math.abs(st.fl.tw) > 0.02) &&
        bake.i >= bake.total &&
        locReady()
      ) {
        st.since = 0;
        go('exit');
      } else if (st.phase === 'exit' && st.t >= x) go('loc');
      else if (st.phase === 'fadeOut' && st.t >= 0.8) {
        /* out of a trench run: the warp comes up from black, and hides the building of the next place as ever */
        const run = st.world.run && !cfg.reduce;
        if (run) plan();
        if (dead) return;
        newWorld();
        st.cut = false;
        st.dip = !!run;
        go(run ? 'warp' : 'fadeWait');
      } else if (st.phase === 'fadeWait' && bake.i >= bake.total && locReady()) {
        st.since = 20;
        go('fadeIn');
      } else if (st.phase === 'fadeIn' && st.t >= 0.8) go('loc');
    }
    /* A transition costs several times what comes before it, more than can be noticed in time. So its size is settled as it begins,
       and the old one comes back when the warp takes over, or just before the place stands still */
    const heavy = (w) =>
        (w.volume ? 28 : w.hole ? 16 : 0) +
        w.props.reduce((a, p) => a + (COST[p.id] || (p.id === 'gate' && plume(p))), 0),
      load = (w, warp) => BOTH + (COST[warp.id] || 1) + heavy(w),
      share = () => Math.min(1, TIERS[q.tier]);
    /* a gate that is left while it opens, or just before */
    const plume = (p) => {
      const g = st.world.fx.gate,
        x = g ? st.since - g.at - GATE.DIALED : -9;
      return g?.mode === 'dial' && !g.still && x > -2 && x < GATE.BURST
        ? PLUME * (p.r / len(p.pos) / 0.25) ** 2
        : 0;
    };
    /* A gate's plume lasts three seconds, too short for Auto to find the size for it. So that is settled at the tap, where nobody
       sees it, and the old one comes back when the water has fallen in */
    function sizePlume(p) {
      if (!q.auto || perf.gpu == null) return;
      const was = q.tier,
        more = PLUME * (p.r / len(p.pos) / 0.25) ** 2 * (q.pace ?? 1) * ((W * H) / 2073600),
        part = (i) => (Math.min(1, TIERS[i]) / share()) ** 2;
      let i = was;
      while (i && (perf.gpu + more) * part(i) > 16) i--;
      if (i === was) return;
      q.back ??= was;
      q.low = q.tier = i;
    }
    function sizeJump() {
      const g = q.low != null && st.phase === 'loc' && st.world.fx.gate;
      if (g && (g.mode !== 'dial' || st.since > g.at + GATE.DIALED + GATE.BURST)) {
        /* unless Auto has gone on from there */
        if (q.tier === q.low && q.back != null) {
          q.tier = q.back;
          q.back = null;
          perf.slow = 0;
        }
        q.low = null;
      }
      const on = st.phase === 'enter' || (st.phase === 'exit' && st.t < 0.8 * TR[st.exit].dur);
      if (!tq || !T || on === (q.jump != null)) return;
      if (!on) {
        q.jump = null;
        q.thin = false;
        perf.slow = 0;
        return;
      }
      /* millions of pixels at the full share, over the two in 1920x1080 */
      const all = (W * H) / share() ** 2 / 2073600;
      /* before the first one all there is to go by is the warp */
      if (q.pace == null)
        q.pace = Math.min(
          1.2,
          (perf.gpu || 0) / (2 + (COST[st.warp.id] || 1)) / (all * share() ** 2),
        );
      if (q.auto && st.phase === 'exit') {
        /* the step down for a dear place is made before it is reached, and is over with the next one */
        if (q.back != null) q.tier = q.back;
        q.back = null;
        const dear = heavy(st.world);
        while (dear && q.tier && (6 + dear) * q.pace * all * share() ** 2 > ROOM) {
          q.back ??= q.tier;
          q.tier--;
        }
      }
      let ms = load(st.world, st.warp) * q.pace * all * share() ** 2;
      q.thin = !!lean && ms > ROOM;
      if (q.thin) ms *= 0.8;
      q.jump = q.auto
        ? clamp(Math.floor(Math.sqrt(ROOM / ms) * 10) / 10, Math.min(1, 0.5 / share()), 1)
        : 1;
    }
    function render() {
      const ph = st.phase;
      if (ph === 'boot' || ph === 'fadeWait') {
        into(null);
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return;
      }
      const e = TR[st.enter].dur,
        x = TR[st.exit].dur;
      const o = {
        world: st.world,
        warp: st.warp,
        hue: st.hue,
        seed: st.seed,
        fl: st.fl,
        burn: st.burn,
        spin: st.spin,
        fade: 1,
        sway: 1,
        lt: cfg.reduce ? 20 : st.since,
        travel: 0,
        wt: 0,
        age: 0,
        dim: st.dim,
        mild: st.mild,
      };
      const settle = (s) => -300 * Math.exp(-3 * s);
      if (ph === 'enter') {
        o.phase = 'enter';
        o.u = clamp(st.t / e, 0, 1);
        o.travel = pull(st.t, e, st.mild);
        o.sway = smooth(0, 5, st.since - st.t) * (1 - smooth(0, 0.5, o.u));
        o.wt = st.wt;
        o.age = st.t - e * 0.5;
        o.way = o.age - st.lag;
        o.trans = st.enter;
      } else if (ph === 'warp') {
        o.phase = 'warp';
        if (st.dip) o.fade = clamp(st.t / 0.8, 0, 1);
        o.wt = st.wt;
        o.age = e * 0.5 + st.t;
        o.way = o.age - st.lag;
        st.mark = [o.way, st.wt];
      } else if (ph === 'exit') {
        o.phase = 'exit';
        o.u = clamp(st.t / x, 0, 1);
        o.travel = settle(st.since);
        o.sway = 0;
        o.wt = st.wt;
        o.age = 9;
        o.way = st.lag ? Math.min(9, st.mark[0] + st.wt - st.mark[1]) : 9;
        o.trans = st.exit;
      } else {
        o.phase = 'loc';
        o.travel = cfg.reduce ? 0 : settle(st.since);
        o.sway = cfg.reduce ? 0 : smooth(0, 5, st.since - x);
        if (ph === 'fadeOut') o.fade = 1 - clamp(st.t / 0.8, 0, 1);
        if (ph === 'fadeIn') o.fade = clamp(st.t / 0.8, 0, 1);
      }
      draw(o);
    }

    /* ---- loop, timers and the resolution governor ---- */
    let raf = 0,
      last = 0,
      dead = false,
      paused = false,
      qs = [],
      qa = null,
      calm = 0;
    function timer() {
      while (qs.length) {
        const x = qs[0];
        if (!gl.getQueryParameter(x, gl.QUERY_RESULT_AVAILABLE)) break;
        if (!gl.getParameter(tq.GPU_DISJOINT_EXT)) {
          const m = gl.getQueryParameter(x, gl.QUERY_RESULT) / 1e6;
          perf.gpu = perf.gpu == null ? m : perf.gpu * 0.9 + m * 0.1;
          /* a GPU with time to spare slows its clock, which says nothing about what it can do */
          if (x.load && (m > ROOM || m < x.load * q.pace)) q.pace += (m / x.load - q.pace) * 0.08;
        }
        gl.deleteQuery(x);
        qs.shift();
      }
    }
    function frame(now) {
      raf = 0;
      if (dead) return;
      raf = requestAnimationFrame(frame);
      const raw = now - last;
      last = now;
      if (raw <= 0) return;
      const dt = Math.min(raw, 100) / 1000;
      if (raw < 500) {
        hist[hi++ % 120] = raw;
        perf.ms = perf.ms * 0.94 + raw * 0.06;
        perf.frames++;
      }
      const c0 = performance.now();
      if (!paused) advance(dt);
      if (dead) return;
      buildSome();
      if (tq) timer();
      if (tq && qs.length < 4) {
        qa = gl.createQuery();
        gl.beginQuery(tq.TIME_ELAPSED_EXT, qa);
      }
      if (!paused || opts.redraw) {
        if (
          bake.i < bake.total &&
          (st.phase === 'warp' || st.phase === 'fadeWait' || st.phase === 'boot')
        )
          stepBake(perf.ms < 18 && (perf.gpu == null || perf.gpu < 8) ? 3 : 1);
        sizeJump();
        render();
      }
      if (qa) {
        gl.endQuery(tq.TIME_ELAPSED_EXT);
        /* the middle of a transition is its dearest part, and shows how fast this GPU is */
        const u = q.jump == null ? 0 : st.t / TR[st[st.phase]].dur;
        if (u > 0.3 && u < 0.7)
          qa.load = (load(st.world, st.warp) * (q.thin ? 0.8 : 1) * W * H) / 2073600;
        qs.push(qa);
        qa = null;
      }
      perf.cpu = perf.cpu * 0.94 + (performance.now() - c0) * 0.06;
      if (q.auto && q.jump == null && perf.frames > 90 && bake.i >= bake.total) {
        const over = perf.ms > 18.2 || (perf.gpu != null && perf.gpu > 14.5);
        if (over) {
          calm = 0;
          /* steps above q.top draw the same picture, so step down from the one in use */
          const on = Math.min(q.tier, q.top);
          if (++perf.slow > 40 && on > 0) {
            q.tier = on - 1;
            /* each time a step proves too much, wait twice as long before trying that one again */
            q.wait[on] = q.wait[on] ? Math.min(q.wait[on] * 2, 24000) : 1500;
            perf.slow = 0;
            perf.frames = 30;
          }
        } else {
          perf.slow = Math.max(0, perf.slow - 1);
          const room = perf.gpu != null ? perf.gpu < 9 : perf.ms < 17.2;
          if (room && ++calm > (q.wait[q.tier + 1] || 240) && q.tier < q.top) {
            q.tier++;
            calm = 0;
            perf.frames = 30;
          }
        }
      }
    }
    const api = {
      gl,
      cfg,
      st,
      perf,
      q,
      gpu,
      soft,
      engage,
      land,
      tap,
      draw,
      progs,
      ready,
      start() {
        last = performance.now();
        if (!raf && !dead) raf = requestAnimationFrame(frame);
      },
      stop() {
        cancelAnimationFrame(raf);
        raf = 0;
      },
      pause(v) {
        paused = v;
      },
      get paused() {
        return paused;
      },
      bakeProgress: () => (bake.total ? bake.i / bake.total : 1),
      res: () => [W, H, canvas.width, canvas.height],
      p95() {
        const n = Math.min(hi, 120);
        if (!n) return 0;
        return Array.from(hist.subarray(0, n)).sort((a, b) => a - b)[Math.floor(n * 0.95)];
      },
      setQuality(k) {
        const m = {
          auto: [2073600, true, 6, 4],
          ultra: [SHARP, false, 6, 4],
          high: [2073600, false, 6, 4],
          low: [1040000, false, 3, 0],
        }[k];
        q.maxPx = m[0];
        q.auto = m[1];
        q.tier = m[2];
        q.samples = m[3];
        q.wait = [];
        q.back = null;
        freeAll();
        W = H = 0;
      },
      /* test hooks: synchronous bake and a frame at any point in any phase */
      load(seed, kind) {
        const w = GEN.generate(seed, kind);
        st.world = w;
        upload(w);
        planBake(w);
        stepBake(1e9, true);
        return w;
      },
      destroy() {
        dead = true;
        cancelAnimationFrame(raf);
        raf = 0;
        document.removeEventListener('visibilitychange', shown);
        canvas.removeEventListener('webglcontextlost', lost);
        freeAll();
        const l = gl.getExtension('WEBGL_lose_context');
        if (l) l.loseContext();
      },
    };
    const shown = () => {
      last = performance.now();
    };
    document.addEventListener('visibilitychange', shown);
    /* a lost context takes every GL object with it: stop, say so once, and let the page decide what to do. preventDefault is what allows a restore */
    const lost = (e) => {
      e.preventDefault();
      if (dead) return;
      dead = true;
      T = spare = null; /* their targets went with the context */
      cancelAnimationFrame(raf);
      raf = 0;
      if (opts.onLost) opts.onLost();
    };
    canvas.addEventListener('webglcontextlost', lost);
    return api;
  }
  window.WarpEngine = { create, planFlight, flyOn, pull, OLD_FLIGHT, WOUND, GATE };
})();
