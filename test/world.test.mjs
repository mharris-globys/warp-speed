import test from 'node:test';
import assert from 'node:assert/strict';
import { exportAll } from '../tools/export-esm.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Loads the exported modules rather than the classic scripts, so the exporter is tested as well.
const dir = mkdtempSync(join(tmpdir(), 'warp-speed-'));
for (const [name, text] of Object.entries(exportAll())) writeFileSync(join(dir, name), text);
const load = (name) => import(pathToFileURL(join(dir, name)).href);
const { WORLDGEN } = await load('world.mjs');
const { WARPS, TRANSITIONS } = await load('warps.mjs');
const { WARP_OBJECTS } = await load('objects.mjs');
const { WARP_SHADERS } = await load('shaders.mjs');
const { WARPRUN } = await load('trench.mjs');
const { WarpEngine } = await load('engine.mjs');
test.after(() => rmSync(dir, { recursive: true, force: true }));

/** Every number reachable from a world, with the path to it. */
function* numbers(value, path = 'world') {
  if (typeof value === 'number') yield [path, value];
  else if (ArrayBuffer.isView(value)) for (const v of value) yield [path, v];
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) yield* numbers(v, path + '.' + k);
}

test('every kind of destination generates finite numbers, a name and a description', () => {
  for (const [kind] of WORLDGEN.KINDS)
    for (let seed = 1; seed <= 12; seed++) {
      const world = WORLDGEN.generate(seed * 7919, kind);
      for (const [path, n] of numbers(world))
        if (!Number.isFinite(n))
          assert.fail(kind + ' seed ' + seed * 7919 + ': ' + path + ' is ' + n);
      assert.ok(world.name && world.region && world.desc, kind + ' has no label');
    }
});

test('a seed always gives the same place', () => {
  const [a, b] = [WORLDGEN.generate(4242), WORLDGEN.generate(4242)];
  assert.equal(a.name, b.name);
  assert.deepEqual(a.bodies, b.bodies);
});

test('names rarely repeat', () => {
  const names = new Set();
  for (let seed = 0; seed < 600; seed++) names.add(WORLDGEN.generate(seed * 104729).name);
  assert.ok(names.size > 570, names.size + ' different names in 600');
});

test('every set piece a destination places has a program', () => {
  for (const [kind] of WORLDGEN.KINDS)
    for (let seed = 1; seed <= 12; seed++)
      for (const prop of WORLDGEN.generate(seed * 31, kind).props)
        assert.ok(WARP_OBJECTS[prop.id], kind + ' places unknown object ' + prop.id);
});

test('the taps have something to set off', () => {
  for (const id of ['laser', 'blast', 'sparks', 'surface', 'trench', 'bolts', 'ember'])
    assert.ok(WARP_OBJECTS[id], 'the battle station has no ' + id);
  assert.ok(WARP_OBJECTS.sparks.vs, 'the sparks need a vertex shader of their own');
  for (let seed = 1; seed <= 40; seed++) {
    const { props } = WORLDGEN.generate(seed * 31, 'starbase');
    if (!props.some((p) => p.id === 'ringbase')) continue;
    const hole = props.find((p) => p.id === 'wormhole');
    assert.ok(
      hole && hole.par[0] === 1,
      'no wormhole beyond the ringed station, seed ' + seed * 31,
    );
    assert.equal(typeof hole.shut, 'boolean');
  }
});

test('every warp names transitions that exist, and ids are unique', () => {
  assert.equal(new Set(WARPS.map((w) => w.id)).size, WARPS.length);
  for (const w of WARPS)
    for (const t of [...w.enter, ...w.exit]) assert.ok(TRANSITIONS[t], w.id + ' uses ' + t);
});

test('a Dyson shell always has light shafts', () => {
  for (let seed = 1; seed <= 40; seed++) assert.equal(WORLDGEN.generate(seed, 'dyson').rays, 1);
});

test('Event stream flies one speed and is straight at both ends of the jump', () => {
  const { path } = WARPS.find((w) => w.id === 'eventstream');
  assert.ok(path(9, 6, 3, 0).uWay.every((x) => Math.abs(x) < 1e-6));
  assert.ok(
    path(1, 0, 3, 1)
      .uWay.slice(0, 20)
      .every((x) => Math.abs(x) < 1e-3),
  );
  assert.ok(path(15, 10, 3, 1).uWay.some((x) => Math.abs(x) > 1));
  const run = (t) => path(t, t, 3, 1).uRun[0];
  assert.ok(Math.abs(run(8) - run(7) - (run(20) - run(19))) < 1e-9);
});

test('the adapted work keeps its licence and its credit', () => {
  const shaders = exportAll()['shaders.mjs'];
  assert.match(shaders, /Copyright \(c\) 2026 ckorhonen/);
  assert.match(shaders, /Permission is hereby granted/);
  assert.ok(WARPS.some((w) => w.credit?.url.includes('ckorhonen/warp-drive')));
});

test('the exported engine has its entry points', () => {
  assert.equal(typeof WarpEngine.create, 'function');
  for (const [name, s] of Object.entries(WARP_SHADERS)) {
    const text = name === 'FS_MIX' ? s(0) : s;
    assert.ok(typeof text === 'string' && text.length > 0, name);
  }
});

/** An engine on a WebGL that draws nothing. frame() is one step of the loop. The rest of its options go to the engine.
 *  slow: a program is ready that many frames after it was asked for, and early holds every one the engine waited for instead.
 *  gpuMs: what its GPU timer says about every frame; without it there is no timer.
 *  chance: what Math.random gives while the engine is made.
 *  sets is every uniform handed to it, in order: [name, value]. */
function fakeEngine({ slow = 0, gpuMs = 0, chance, ...options } = {}) {
  const shaders = new Map(),
    made = [],
    used = [],
    early = [],
    sets = [];
  let frames = 0;
  const unfinished = () => made.filter((p) => frames < p.due);
  const note = (at, ...v) => sets.push([at, v.at(-1)?.length ? [...v.at(-1)] : v.at(-1)]);
  const uniformsOf = (p) =>
    (p.uniforms ??= [...p.text.matchAll(/^.*$/gm)]
      .flatMap(([line]) => [...line.matchAll(/\buniform (?:highp |mediump )?(\w+) ([^;]+);/g)])
      .flatMap(([, type, names]) => names.split(',').map((n) => ({ name: n.trim(), type })))
      .map(({ name, type }) => ({
        name,
        type: type.replace(/^vec/, 'FLOAT_VEC').replace(/^mat/, 'FLOAT_MAT').toUpperCase(),
      })));
  const calls = {
    getExtension: (name) => {
      if (slow && name === 'KHR_parallel_shader_compile') return { COMPLETION_STATUS_KHR: 'DONE' };
      if (gpuMs && name === 'EXT_disjoint_timer_query_webgl2')
        return { TIME_ELAPSED_EXT: 'TIME_ELAPSED_EXT', GPU_DISJOINT_EXT: 'GPU_DISJOINT_EXT' };
      return null;
    },
    isContextLost: () => false,
    createShader: () => ({}),
    shaderSource: (shader, text) => shaders.set(shader, text),
    createProgram: () => {
      const p = { text: '' };
      made.push(p);
      return p;
    },
    attachShader: (p, shader) => (p.text += shaders.get(shader)),
    linkProgram: (p) => (p.due = frames + slow),
    getProgramParameter: (p, what) => {
      if (what === 'DONE') return frames >= p.due;
      if (what === 'LINK_STATUS' && frames < p.due) early.push(p);
      return what === 'ACTIVE_UNIFORMS' ? uniformsOf(p).length : true;
    },
    getParameter: (what) => what !== 'GPU_DISJOINT_EXT' && 8192,
    getQueryParameter: (_, what) => what !== 'QUERY_RESULT' || gpuMs * 1e6,
    getActiveUniform: (p, i) => uniformsOf(p)[i],
    getUniformLocation: (p, name) => name,
    uniform1f: note,
    uniform2fv: note,
    uniform3fv: note,
    uniform4fv: note,
    uniformMatrix3fv: note,
    checkFramebufferStatus: () => 'FRAMEBUFFER_COMPLETE',
    useProgram: (p) => used.push(p),
  };
  /* constants are their own names, every other call does nothing */
  const gl = new Proxy(calls, {
    get: (o, k) => o[k] ?? (/^[A-Z]/.test(k) ? k : () => ({})),
  });
  const canvas = {
    width: 1920,
    height: 1080,
    getContext: () => gl,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1920, height: 1080 }),
    addEventListener() {},
    removeEventListener() {},
  };
  let step = null,
    now = 1000;
  Object.assign(globalThis, {
    document: { addEventListener() {}, removeEventListener() {} },
    requestAnimationFrame: (f) => ((step = f), 1),
    cancelAnimationFrame() {},
    devicePixelRatio: 1,
  });
  globalThis.window ??= globalThis;
  /* the engine starts its clock itself, and its chances from one number */
  const { random } = Math,
    clock = performance.now;
  Math.random = () => chance ?? random();
  const engine = WarpEngine.create(canvas, options);
  Math.random = random;
  const { start } = engine;
  engine.start = () => {
    performance.now = () => now;
    start();
    performance.now = clock;
  };
  const frame = () => (frames++, step((now += 1000 / 60)));
  return { engine, made, used, early, unfinished, sets, frame };
}

test('every transition is a program of its own, and none is missing when a jump needs it', () => {
  const kinds = Object.entries(TRANSITIONS);
  for (const [id, { k }] of kinds) {
    const text = WARP_SHADERS.FS_MIX(k);
    assert.ok(text.includes('const int uKind=' + k + ';'), id);
    assert.doesNotMatch(text, /uniform int uKind/, id + ' still chooses at every pixel');
    /* in a branch, a read without a named mip level makes an integrated GPU work out the other branches too */
    assert.doesNotMatch(text, /\btexture\(/, id + ' reads a texture without naming its mip level');
  }
  const { engine, made, used, frame } = fakeEngine();
  const kindOf = (p) => p.text.match(/const int uKind=(\d)/)?.[1],
    mixes = () => made.filter(kindOf).map(kindOf);
  Object.assign(engine.cfg, { warpDur: 0.1, hold: 0.1 });
  engine.start();
  const seen = new Set();
  for (let i = 0; i < 4000 && seen.size < 2; i++) {
    used.length = 0;
    const before = engine.st.phase;
    frame();
    const { phase } = engine.st;
    if (phase === 'exit' && before !== 'exit') {
      assert.deepEqual(mixes().sort(), kinds.map(([, t]) => String(t.k)).sort());
    }
    if (phase === 'enter' || phase === 'exit') {
      seen.add(phase);
      const k = String(TRANSITIONS[engine.st[phase]].k);
      assert.ok(
        used.some((p) => kindOf(p) === k),
        phase + ' is drawn with another program',
      );
    }
  }
  assert.deepEqual([...seen].sort(), ['enter', 'exit'], 'no whole jump flown');
  assert.equal(mixes().length, kinds.length);
});

test('shaders are compiled a few at a time, the first picture waits for five, and no frame waits for one', () => {
  for (const reduce of [false, true]) {
    const { engine, made, early, unfinished, frame } = fakeEngine({ slow: 7 });
    assert.equal(made.length, 0, 'compiled before the first frame');
    Object.assign(engine.cfg, { warpDur: 0.1, hold: 0.1, reduce });
    engine.start();
    let places = 0,
      most = 0;
    for (let i = 0; i < 6000 && places < 3; i++) {
      const before = engine.st.phase,
        had = made.length;
      frame();
      const { phase } = engine.st;
      if (phase !== 'boot') most = Math.max(most, unfinished().length);
      if (before === 'boot' && phase === 'warp') assert.equal(had, 5);
      if (phase === 'loc' && before !== 'loc') {
        places++;
        assert.ok(
          engine.progs.every((p) => p.ok),
          'a place with programs still missing',
        );
      }
    }
    assert.equal(places, 3);
    assert.ok(most <= 2, most + ' at once');
    assert.deepEqual(early, [], 'a frame waited for a program');
  }
});

test('a slow GPU gets smaller transitions, a fast one the same, and Auto does not step down in one', () => {
  for (const [ms, smaller] of [
    [40, true],
    [1, false],
  ]) {
    const { engine, frame } = fakeEngine({ gpuMs: ms });
    /* what the picture measures is in res() only after it has been drawn */
    const lines = () => engine.res()[1];
    Object.assign(engine.cfg, { warpDur: 2, hold: 1, kind: 'ringed', warp: 'starlines' });
    engine.start();
    let jumps = 0,
      at = null,
      tier = 0;
    for (let i = 0; i < 4000 && jumps < 3; i++) {
      const before = engine.st.phase;
      if (before === 'loc') at = lines();
      frame();
      const { phase } = engine.st;
      if (phase === 'enter') {
        if (before !== 'enter') tier = engine.q.tier;
        assert.equal(engine.q.tier, tier, 'stepped down in a transition');
        if (smaller) assert.ok(lines() < at, 'the usual size at ' + ms + ' ms');
        else assert.equal(lines(), at);
      } else if (before === 'enter') jumps++;
      if (phase === 'warp' || phase === 'loc') assert.equal(engine.q.jump, null, phase);
    }
    assert.equal(jumps, 3);
  }
});

test('Auto steps down for a dear place on the way there, and is back at the next one', () => {
  const { engine, frame } = fakeEngine({ gpuMs: 12 });
  Object.assign(engine.cfg, { warpDur: 1, hold: 0.5, kind: 'ringed', warp: 'starlines' });
  engine.start();
  const tiers = [];
  for (let i = 0; i < 4000 && tiers.length < 3; i++) {
    const before = engine.st.phase;
    frame();
    if (engine.st.phase !== 'loc' || before === 'loc') continue;
    tiers.push(engine.q.tier);
    engine.cfg.kind = tiers.length === 1 ? 'inside' : 'ringed';
  }
  assert.ok(tiers[1] < tiers[0], String(tiers));
  assert.equal(tiers[2], tiers[0]);
});

test('a picture is left out of a transition only while nothing of it shows', () => {
  const short = (n) => String(n).replace(/^0/, '');
  for (const [id, { k, swap }] of Object.entries(TRANSITIONS)) {
    const part = WARP_SHADERS.FS_MIX(k).split('if(uKind==' + k + ')')[1];
    const m = part?.match(/^\{.*?float m=smoothstep\(([.\d]+),([.\d]+),p\)/);
    assert.deepEqual(swap?.map(short), m ? [m[1], m[2]] : undefined, id);
  }
});

/** Jumps for so many seconds, and everything that was drawn with. act is called before each frame. */
function flySeconds(seconds, chance, cfg, act = () => {}) {
  const { engine, sets, frame } = fakeEngine({ chance });
  Object.assign(engine.cfg, { hold: 1 }, cfg);
  engine.start();
  const places = new Set(),
    jumps = new Set();
  for (let i = 0; i < seconds * 60; i++) {
    act(engine, i);
    frame();
    const { st } = engine;
    /* the first place is made once the first programs are ready */
    if (!st.world) continue;
    places.add(st.world.name);
    jumps.add([st.warp.id, st.enter, st.exit, st.hue, st.seed, st.v0].join(' '));
  }
  const all = (name) => sets.filter(([k]) => k === name).map(([, v]) => v);
  return { engine, sets, all, places: [...places], jumps: [...jumps] };
}

test('every warp has a calm form, and it is never faster or brighter than the full one', () => {
  for (const { id, calm } of WARPS) {
    assert.equal(calm?.length, 2, id);
    assert.ok(
      calm.every((x) => x > 0 && x <= 1),
      id,
    );
  }
  assert.deepEqual(WARPS.find((w) => w.id === 'jumpspace').calm, [1, 1]);
});

test('with Reduce flashing off, nothing drawn knows of the calm form', () => {
  for (const chance of [0.11, 0.52, 0.83]) {
    const cfg = { speed: 'build', twist: 'grow' },
      full = flySeconds(40, chance, cfg);
    assert.ok(full.all('uDim').length > 500 && full.all('uDim').every((x) => x === 1));
    assert.ok(full.all('uCalm').length > 100 && full.all('uCalm').every((x) => x === 0));
    /* on and off again while no warp is in sight leaves no trace */
    const touched = flySeconds(40, chance, cfg, ({ st, cfg }) => {
      cfg.calm = st.phase === 'loc' && st.t > 0.2 && st.t < 0.6;
    });
    const same = (a, b) => a.every(([k, v], i) => k === b[i][0] && String(v) === String(b[i][1]));
    assert.equal(touched.sets.length, full.sets.length);
    assert.ok(same(full.sets, touched.sets), 'another picture, chance ' + chance);
  }
});

test('calm, the same jumps to the same places are flown straight, at one speed and held back', () => {
  for (const chance of [0.11, 0.52, 0.83]) {
    const cfg = { speed: 'build', twist: 'grow' },
      full = flySeconds(40, chance, cfg),
      calm = flySeconds(40, chance, { ...cfg, calm: true }, ({ st }) => {
        if (!st.fl || !st.warp) return;
        assert.deepEqual(st.style, { speed: 'steady', twist: 'none' });
        if (st.phase === 'boot' || st.phase === 'loc' || st.t === 0) return;
        assert.ok(Math.abs(st.fl.v - Math.min(st.v0, st.warp.calm[0])) < 1e-9, st.warp.id);
        assert.ok(Math.abs(st.dim - st.warp.calm[1]) < 1e-9, st.warp.id);
      });
    assert.deepEqual(calm.places, full.places);
    assert.deepEqual(calm.jumps, full.jumps);
    assert.ok(calm.all('uTw').every((v) => v.every((x) => x === 0)));
    assert.ok(calm.all('uCalm').every((x) => x === 1));
  }
});

test('calm, chance never picks the vortex into Event stream, and one chosen by hand stays', () => {
  const ways = (calm, enter = 'random') => {
    const seen = new Set(),
      rest = [];
    for (let i = 0; i < 24; i++) {
      const { engine } = flySeconds(4, (i + 0.5) / 24, { warp: 'eventstream', calm, enter }),
        { st } = engine;
      assert.equal(st.warp.id, 'eventstream');
      seen.add(st.enter);
      rest.push([st.exit, st.hue, st.seed, st.v0]);
    }
    return { seen: [...seen].sort(), rest };
  };
  const full = ways(false),
    calm = ways(true);
  assert.deepEqual(full.seen, ['dissolve', 'vortex']);
  assert.deepEqual(calm.seen, ['dissolve']);
  assert.deepEqual(calm.rest, full.rest, 'another jump');
  assert.deepEqual(ways(true, 'vortex').seen, ['vortex']);
});

test('Reduce flashing in the middle of a flight: no jump, and nothing turns back', () => {
  const ways = new Set(),
    lean = (fl, r) => fl.tw * Math.log(4 * r + 1) + fl.roll;
  for (const twist of ['steady', 'grow', 'none'])
    for (const chance of [0.05, 0.37, 0.52, 0.83])
      for (const [on, off] of [
        [60, 1e9],
        [150, 240],
        [390, 1e9],
      ]) {
        const name = twist + ' ' + chance + ' ' + on;
        let was = null,
          frames = 0,
          calmed = false;
        flySeconds(
          18,
          chance,
          { speed: 'build', twist, hold: 1e9, warp: 'starlines' },
          ({ st, cfg }) => {
            if (st.phase === 'warp') {
              if (st.twist) ways.add(st.spin);
              frames++;
              cfg.calm = frames >= on && frames < off;
              calmed ||= cfg.calm;
            }
            const now = {
              v: st.fl?.v,
              dim: st.dim,
              tw: st.fl?.tw,
              fl: { ...st.fl },
              phase: st.phase,
            };
            if (was && st.phase === 'warp' && was.phase === 'warp') {
              assert.ok(Math.abs(now.v - was.v) < 0.09, name + ': speed jumps');
              assert.ok(Math.abs(now.dim - was.dim) < 0.02, name + ': brightness jumps');
              assert.ok(Math.abs(now.tw - was.tw) < 0.03, name + ': the twist jumps');
              for (const r of [0, 0.3, 1, 2])
                assert.ok(
                  (lean(now.fl, r) - lean(was.fl, r)) * st.spin > -1e-9,
                  name + ': turns back',
                );
              if (calmed && frames > on + 120)
                assert.ok(Math.abs(now.tw) <= Math.abs(was.tw), name + ': winds again');
            }
            if (st.phase === 'exit' && was.phase === 'warp' && cfg.calm)
              assert.ok(Math.abs(st.fl.tw) <= 0.02, name + ': the way out gets the twist');
            was = now;
          },
        );
        assert.ok(frames > 400, name);
      }
  assert.equal(ways.size, 2, 'both ways round');
});

test('the way out of a place only ever goes on, and calm it pulls less', () => {
  const { pull } = WarpEngine;
  for (const mild of [0, 0.4, 1])
    for (let t = 0, was = -1; t < 2; t += 0.02) {
      const at = pull(t, 2, mild);
      assert.ok(at > was && at <= pull(t, 2, 0));
      was = at;
    }
});

test('the warp-drive licence is in a comment that minifiers keep', () => {
  assert.match(
    exportAll()['shaders.mjs'],
    /\/\*! [^]*?github\.com\/ckorhonen\/warp-drive[^]*?Permission is hereby granted/,
  );
});

/** Flies one jump's plan without a picture, as the director does. look gets the state after every step. */
function flyPlan(warp, cfg, seed, { dt = 1 / 60, dur = 7, exit = 2 } = {}, look = () => {}) {
  const st = WarpEngine.planFlight(warp, { warpDur: 7, ...cfg }, WORLDGEN.rng(seed));
  st.wt = 0;
  for (const [phase, seconds] of [
    ['enter', 2.4],
    ['warp', dur],
    ['exit', exit],
  ])
    for (st.phase = phase, st.t = 0; st.t < seconds;) {
      st.t += dt;
      WarpEngine.flyOn(st, dt);
      look(st, phase);
    }
  return st;
}
const BOTH = { flight: 'both' };

test('speed and twist are chosen apart: all six combinations', () => {
  for (const speed of ['steady', 'build'])
    for (const twist of ['none', 'steady', 'grow'])
      for (let seed = 1; seed <= 20; seed++) {
        const st = flyPlan(BOTH, { speed, twist }, seed),
          name = speed + ' ' + twist + ' ' + seed;
        assert.deepEqual(st.style, { speed, twist }, name);
        assert.equal(st.fl.v > st.v0, speed === 'build', name);
        assert.equal(st.fl.tw !== 0, twist !== 'none', name);
        if (twist === 'grow')
          assert.ok(Math.abs(st.fl.tw) > 2.1, name + ': no tighter than steady');
      }
});

test('a twist never turns back: twist, roll, tunnel and vortex keep one sign', () => {
  for (const twist of ['steady', 'grow']) {
    const signs = new Set();
    for (const dt of [1 / 60, 1 / 12])
      for (const dur of [0.5, 3, 7, 40])
        for (let seed = 1; seed <= 20; seed++) {
          let tw = 0,
            roll = 0;
          const st = flyPlan(BOTH, { twist }, seed, { dt, dur }, ({ fl, spin }) => {
            assert.ok(fl.tw * spin >= tw && fl.roll * spin >= roll, twist + ' turns back');
            assert.equal(fl.hand, spin);
            tw = fl.tw * spin;
            roll = fl.roll * spin;
          });
          signs.add(st.spin);
          assert.ok(tw <= WarpEngine.WOUND, 'past the limit: ' + tw);
        }
    assert.equal(signs.size, 2, 'both ways round');
  }
});

test('a growing twist winds at one rate, without a jerk, over as long as the warp lasts', () => {
  for (const warpDur of [7, 20])
    for (let seed = 1; seed <= 20; seed++) {
      const at = [];
      const st = flyPlan(
        BOTH,
        { twist: 'grow', warpDur },
        seed,
        { dur: warpDur },
        ({ fl }, phase) => {
          if (phase === 'warp') at.push(Math.abs(fl.tw));
        },
      );
      const rate = at.map((x, i) => (x - (at[i - 1] || 0)) * 60),
        full = Math.abs(st.twS);
      assert.ok(Math.abs(at.at(-1) - Math.abs(st.twA)) < 0.05, 'reaches ' + at.at(-1));
      for (const r of rate.slice(60, -1)) assert.ok(Math.abs(r - full) < 1e-6, 'rate ' + r);
      for (let i = 1; i < rate.length; i++)
        assert.ok(Math.abs(rate[i] - rate[i - 1]) <= full / 50, 'a jerk');
    }
});

test('chance: a third of the jumps twist, half of those ever tighter, half of all build speed', () => {
  const R = WORLDGEN.rng(7),
    n = { none: 0, steady: 0, grow: 0, build: 0 };
  for (let i = 0; i < 6000; i++) {
    const { style } = WarpEngine.planFlight(
      BOTH,
      { warpDur: 7, speed: 'random', twist: 'random' },
      R,
    );
    n[style.twist]++;
    if (style.speed === 'build') n.build++;
  }
  for (const [k, share] of Object.entries({ none: 0.68, steady: 0.16, grow: 0.16, build: 0.5 }))
    assert.ok(Math.abs(n[k] / 6000 - share) < 0.03, k + ' ' + n[k] / 6000);
});

test('a warp only flies the way it can', () => {
  const ask = { speed: 'build', twist: 'grow' };
  assert.deepEqual(flyPlan({ flight: 'speed' }, ask, 1).style, { speed: 'build', twist: 'none' });
  const fixed = flyPlan({}, ask, 1);
  assert.deepEqual(fixed.style, { speed: 'steady', twist: 'none' });
  assert.equal(fixed.fl.v, 1);
});

test('the old single flight setting still works', () => {
  for (const [flight, speed, twist] of [
    ['steady', 'steady', 'none'],
    ['build', 'build', 'none'],
    ['twist', 'steady', 'steady'],
    ['both', 'build', 'steady'],
  ]) {
    const st = flyPlan(BOTH, { flight, speed: 'random', twist: 'random' }, 3);
    assert.deepEqual(st.style, { speed, twist });
    assert.equal(st.flight, flight);
  }
  const { style } = flyPlan(BOTH, { flight: 'random', speed: 'build', twist: 'grow' }, 3);
  assert.deepEqual(style, { speed: 'build', twist: 'grow' });
});

/** Seconds between the overload and the station blowing up: OVER in engine.js. */
const BLOW = 1.4;

/** A whole trench run without a picture, dt seconds a step: calls look after every step until the station blows up. */
function flyTrench(seed, dt, look, calm) {
  const world = WORLDGEN.generate(seed * 7919, 'battle'),
    station = world.props.find((p) => p.id === 'battle');
  world.fx = { fire: -1e9, over: -1, until: 0 };
  WARPRUN.start(world, station, { p: [0, 0, -0.1], yaw: 0, pitch: 0, roll: 0 }, seed);
  let t = 8;
  while ((world.fx.over < 0 || t < world.fx.over + BLOW) && t < 160) {
    t += dt;
    WARPRUN.step(world, dt, t, calm);
    look(world.run, WARPRUN.pose(world), t);
  }
  return { world, seconds: t - 8 };
}

test('the trench run gets through, whatever the frame rate, and ends where it began', () => {
  for (const dt of [1 / 60, 1 / 20, 1 / 10])
    for (let seed = 1; seed <= 25; seed++) {
      const name = 'seed ' + seed + ' at ' + Math.round(1 / dt) + ' fps';
      const stages = new Set();
      let last;
      const { world, seconds } = flyTrench(seed, dt, (run, pose) => {
        stages.add(run.stage);
        last = pose;
        assert.ok(
          [...pose.p, pose.yaw, pose.pitch, pose.roll].every(Number.isFinite),
          name + ': the camera is lost',
        );
      });
      assert.deepEqual([...stages], ['in', 'trench', 'end', 'out'], name);
      assert.ok(world.fx.over >= 0 && seconds > 50 && seconds < 110, name + ': took ' + seconds);
      assert.ok(Math.hypot(last.p[0], last.p[1], last.p[2] + 0.1) < 0.3, name + ': ends elsewhere');
      assert.ok(Math.abs(last.yaw) + Math.abs(last.pitch) < 1e-6, name + ': looks elsewhere');
    }
});

test('the weapon charges on the way back, and the station blows up as the camera comes to rest', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const at = [];
    let fire = null;
    const { world } = flyTrench(seed, 1 / 60, (run, pose, t) => {
      if (fire === null && run.fired) fire = t;
      if (run.stage === 'out') at.push([t, ...pose.p]);
    });
    const speed = (i) =>
      Math.hypot(...[1, 2, 3].map((k) => at[i][k] - at[i - 1][k])) / (at[i][0] - at[i - 1][0]);
    const top = Math.max(...at.slice(1).map((_, i) => speed(i + 1)));
    const lit = at.findIndex((q) => q[0] >= fire);
    assert.ok(world.fx.over - fire > 3.2, 'seed ' + seed + ': the beam never stands');
    assert.ok(speed(lit) > 0.1 * top, 'seed ' + seed + ': charges with the camera at rest');
    assert.ok(speed(at.length - 1) < 0.05 * top, 'seed ' + seed + ': blows up in full flight');
  }
});

test('the wingmen fly smoothly', () => {
  const dt = 1 / 60;
  for (let seed = 1; seed <= 25; seed++) {
    const was = [[], [], []];
    flyTrench(seed, dt, (run) => {
      if (run.stage !== 'trench' && run.stage !== 'end') return;
      run.fleet.forEach((f, i) => {
        const w = was[i];
        if (f.z > 2) w.length = 0;
        else w.push([f.x + (f.side || 0), f.y + (f.up || 0)]);
        if (w.length < 3) return;
        const [a, b, c] = w.slice(-3);
        const pull = Math.hypot(a[0] - 2 * b[0] + c[0], a[1] - 2 * b[1] + c[1]) / (dt * dt);
        assert.ok(pull < 8, 'wingman ' + i + ', seed ' + seed + ': jerks, ' + pull);
      });
    });
  }
});

test('reduced flashing changes the lights of a trench run, not the flight', () => {
  const dt = 1 / 60;
  for (let seed = 1; seed <= 10; seed++) {
    const [full, calm, mixed] = [() => false, () => true, (n) => n % 200 < 100].map((form) => {
      const path = [];
      let shots = 0,
        n = 0,
        fired = new Set();
      const world = WORLDGEN.generate(seed * 7919, 'battle'),
        station = world.props.find((p) => p.id === 'battle');
      world.fx = { fire: -1e9, over: -1, until: 0 };
      WARPRUN.start(world, station, { p: [0, 0, -0.1], yaw: 0, pitch: 0, roll: 0 }, seed);
      for (let t = 8; world.run.stage !== 'out' && t < 120; t += dt) {
        WARPRUN.step(world, dt, t, form(n++));
        path.push(...WARPRUN.pose(world).p, ...world.run.fleet.map((f) => f.x));
        for (const s of world.run.shots) if (!s.torp && !fired.has(s)) (fired.add(s), shots++);
      }
      return { path, shots };
    });
    assert.deepEqual(calm.path, full.path, 'seed ' + seed);
    assert.deepEqual(mixed.path, full.path, 'seed ' + seed + ': switched on the way');
    assert.ok(calm.shots < full.shots, 'seed ' + seed + ': ' + calm.shots + ' of ' + full.shots);
  }
});

test('nobody flies into anything in the trench', () => {
  /* how far x, y is inside the free space of each kind of obstacle, and half its length */
  const room = {
    1: (x, y) => Math.min(-0.565 - y, y + 1.36),
    2: (x, y) => Math.min(y + 0.97, 0.78 - Math.abs(x)),
    3: (x) => x,
    4: (x) => -x,
    5: (x, y) => {
      let m = 9;
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        m = Math.min(m, 0.58 - ((y + 0.86) * Math.cos(a) - x * Math.sin(a)));
      }
      return m;
    },
    6: (x, y) => Math.min(y + 1.18, -0.63 - y, 0.68 - Math.abs(x)),
  };
  const half = { 1: 0.22, 2: 0.34, 3: 0.32, 4: 0.32, 5: 0.11, 6: 0.22 };
  for (const dt of [1 / 60, 1 / 20, 1 / 10])
    for (let seed = 1; seed <= 25; seed++)
      flyTrench(seed, dt, (run) => {
        if (run.stage === 'out') return;
        const craft = [['the camera', run.x0, run.y, run.D, 0]];
        if (run.ships > 0)
          run.fleet.forEach((f, i) => {
            if (f.z < 2)
              craft.push([
                'wingman ' + i,
                f.x + (f.side || 0),
                f.y + (f.up || 0),
                run.D - f.z,
                0.13,
              ]);
          });
        for (const [who, x, y, s, wide] of craft) {
          const where = who + ', seed ' + seed + ', step ' + dt.toFixed(3);
          const rem = run.end - s;
          assert.ok(!(rem < 0.8 && rem > -1 && y < 0.12), where + ': hit the end wall');
          if (y > 0) continue;
          assert.ok(Math.abs(x) < 0.84 && y > -1.36, where + ': hit the trench itself');
          for (const o of run.slots)
            if (o.k && Math.abs(o.s - s) < half[o.k] + 0.12)
              assert.ok(
                Math.min(room[o.k](x - wide, y), room[o.k](x + wide, y)) > 0.03,
                where + ': hit an obstacle of kind ' + o.k,
              );
        }
      });
});
