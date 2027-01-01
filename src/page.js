/* The page around the engine: menus, labels, timings and keys. Nothing here knows how a scene is drawn. */
(function () {
  const $ = (i) => document.getElementById(i);
  const fill = (el, l) => {
    for (const [v, t] of [['random', 'Random'], ...l]) {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      el.append(o);
    }
  };
  fill(
    $('warp'),
    WARPS.map((w) => [w.id, w.name]),
  );
  for (const k of ['enter', 'exit'])
    fill(
      $(k),
      Object.entries(TRANSITIONS).map(([k, v]) => [k, v.name]),
    );
  fill(
    $('kind'),
    WORLDGEN.KINDS.map((k) => [k[0], k[1]]),
  );
  for (const w of WARPS)
    if (w.credit) {
      const p = document.createElement('p'),
        a = document.createElement('a');
      a.href = w.credit.url;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = w.credit.what;
      p.append(a);
      $('cr').append(p);
    }
  /* the line about flashing light: up from the start, gone six seconds after the flight begins, or sooner when a place is named
     or the controls open */
  const hush = () => $('note').classList.add('off');
  let flying = false;
  const label = (w) => {
    hush();
    $('pn').textContent = w.name;
    $('pr').textContent = w.region;
    $('pd').textContent = w.desc[0].toUpperCase() + w.desc.slice(1);
    $('place').classList.add('on');
  };
  /* the warp's name, upper left. The same corner carries the messages of the page, which no switch hides */
  let warping = null;
  const say = () => {
    const w = $('tw').checked && warping;
    $('fn').textContent = w ? w[0] : '';
    $('fa').textContent = w ? w[1] : '';
  };
  const test = /[#]test$/.test(location.hash);
  const sorry = (text) => {
    hush();
    $('dock').hidden = true;
    $('place').hidden = true;
    const m = document.createElement('div');
    m.className = 'msg';
    m.textContent = text;
    document.body.append(m);
  };
  const E = WarpEngine.create($('c'), {
    full: test,
    onLost() {
      $('fn').textContent = 'Graphics were reset';
      $('fa').textContent = 'Reloading when the browser allows it';
      $('c').addEventListener('webglcontextrestored', () => location.reload(), { once: true });
    },
    onFail() {
      $('fn').textContent = '';
      $('fa').textContent = '';
      sorry('This device could not build the scene shaders, so there is nothing to show.');
    },
    onPhase(p, s) {
      if (!flying) {
        flying = true;
        setTimeout(hush, 6000);
      }
      if (p === 'warp' || p === 'enter') {
        warping = [
          s.warp.name +
            { none: '', steady: ', twisting', grow: ', twist tightening' }[s.style.twist] +
            (s.style.speed === 'build' ? ', building speed' : ''),
          'after ' + s.warp.after,
        ];
        say();
      }
      if (p === 'enter' || p === 'warp' || p === 'fadeOut') $('place').classList.remove('on');
      /* named on arrival: once the way out has mostly cleared, not over the streaks */
      if (p === 'loc' || p === 'fadeIn') {
        label(s.world);
        if (p === 'loc') {
          warping = null;
          say();
        }
      }
    },
  });
  if (!E) {
    sorry('This page needs WebGL 2, which this browser or device does not offer.');
    return;
  }
  window.warp = E;
  window.warpLabel = label;
  new ResizeObserver(() =>
    document.documentElement.style.setProperty('--dock', $('dock').offsetHeight + 'px'),
  ).observe($('dock'));
  const rm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const apply = () => {
    for (const k of ['warp', 'enter', 'exit', 'speed', 'twist', 'kind']) E.cfg[k] = $(k).value;
    E.cfg.hold = +$('hold').value;
  };
  /* Reduce flashing: scenes that flash go into their calm form at once. Reduced motion always has it, so the box is then ticked
     and locked, and afterwards it is as it was */
  let calm = E.cfg.calm;
  const flashing = () => {
    E.cfg.calm = calm;
    $('rf').checked = calm || E.cfg.reduce;
    $('rf').disabled = E.cfg.reduce;
    if ($('rf').checked) $('note').hidden = true;
  };
  $('rf').addEventListener('change', () => {
    calm = $('rf').checked;
    flashing();
  });
  const motion = (v) => {
    E.cfg.reduce = v;
    flashing();
    if (v) E.land();
    $('tm').setAttribute('aria-pressed', v);
    const s = E.st;
    if (s.phase === 'enter' || s.phase === 'exit') s.phase = 'loc';
  };
  motion(rm);
  for (const k of ['warp', 'enter', 'exit', 'speed', 'twist', 'kind', 'hold'])
    $(k).addEventListener('change', apply);
  $('qual').addEventListener('change', () => E.setQuality($('qual').value));
  $('dock').addEventListener('submit', (e) => {
    e.preventDefault();
    E.engage();
  });
  const tog = (b, el) => {
    const v = $(el).hidden;
    $(el).hidden = !v;
    $(b).setAttribute('aria-pressed', v);
  };
  $('th').onclick = () => tog('th', 'hud');
  $('tm').onclick = () => motion(!E.cfg.reduce);
  /* Full screen. iPhone gives it to video only, so the button is hidden there: the page already fills the window, and
     opened from the Home Screen it has no browser bars. */
  const root = document.documentElement,
    ask =
      (document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
      (root.requestFullscreen || root.webkitRequestFullscreen),
    isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  const full = () => {
    if (!ask) return;
    const r = isFull()
      ? (document.exitFullscreen || document.webkitExitFullscreen).call(document)
      : ask.call(root, { navigationUI: 'hide' });
    if (r) r.catch(() => {});
  };
  $('fs').hidden = !ask;
  $('fs').onclick = full;
  for (const e of ['fullscreenchange', 'webkitfullscreenchange'])
    document.addEventListener(e, () => {
      $('fs').setAttribute('aria-pressed', isFull());
      $('fs').title = (isFull() ? 'Leave full screen' : 'Full screen') + ' (F)';
    });
  let idle;
  const wake = () => {
    document.body.classList.remove('idle');
    clearTimeout(idle);
    idle = setTimeout(() => {
      if ($('dock').hidden) document.body.classList.add('idle');
    }, 4500);
  };
  /* The controls open from their button, or C, and from nothing else */
  const panel = (v) => {
    $('dock').hidden = !v;
    if (v) hush();
    $('gear').setAttribute('aria-expanded', v);
    wake();
  };
  $('gear').onclick = () => panel($('dock').hidden);
  /* A finger on the picture brings the buttons back only when it lands on nothing that answers */
  for (const e of ['pointermove', 'pointerdown', 'keydown'])
    addEventListener(e, (v) => {
      if (v.target !== $('c') || !v.pointerType || v.pointerType === 'mouse') wake();
    });
  $('c').addEventListener('click', (e) => {
    if (!E.tap(e.clientX, e.clientY)) wake();
  });
  wake();
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('dock').hidden) {
      const inside = $('dock').contains(document.activeElement);
      panel(false);
      if (inside) $('gear').focus();
      return;
    }
    if (e.target.closest && e.target.closest('select,button,input')) return;
    if (e.code === 'Space') {
      e.preventDefault();
      E.engage();
    } else if (e.key === 't') tog('th', 'hud');
    else if (e.key === 'c' && !e.ctrlKey && !e.metaKey) panel($('dock').hidden);
    else if (e.key === 'f' && !e.ctrlKey && !e.metaKey) full();
  });
  setInterval(() => {
    if ($('hud').hidden) return;
    const p = E.perf,
      r = E.res();
    $('hud').replaceChildren();
    const b = document.createElement('b');
    b.textContent = (1000 / p.ms).toFixed(0) + ' fps';
    $('hud').append(b);
    for (const t of [
      'frame ' + p.ms.toFixed(1) + ' ms, p95 ' + E.p95().toFixed(1),
      'GPU ' +
        (p.gpu == null ? 'timer not available' : p.gpu.toFixed(1) + ' ms') +
        ', CPU ' +
        p.cpu.toFixed(1) +
        ' ms',
      'rendering ' + r[0] + ' x ' + r[1] + ' to ' + r[2] + ' x ' + r[3],
      E.soft ? 'software renderer: timings are not representative' : E.gpu,
    ]) {
      const d = document.createElement('div');
      d.textContent = t;
      $('hud').append(d);
    }
  }, 400);
  /* the choices are kept in this browser only. A stored value that no longer exists is ignored */
  const ids = ['warp', 'enter', 'exit', 'kind', 'hold', 'qual', 'speed', 'twist'],
    checks = ['tw', 'tl'],
    KEY = 'warp-speed';
  const titles = () => {
    if (warping) say();
    $('place').hidden = !$('tl').checked;
  };
  for (const k of checks) $(k).addEventListener('change', titles);
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');
    /* speed and twist were one list, called flight */
    const old = WarpEngine.OLD_FLIGHT[v.flight];
    if (old && !v.speed && !v.twist) [v.speed, v.twist] = old;
    for (const k of ids) if ([...$(k).options].some((o) => o.value === v[k])) $(k).value = v[k];
    for (const k of checks) if (typeof v[k] === 'boolean') $(k).checked = v[k];
    if (typeof v.rf === 'boolean') calm = v.rf;
  } catch {}
  titles();
  flashing();
  for (const k of [...ids, ...checks, 'rf'])
    $(k).addEventListener('change', () => {
      try {
        localStorage.setItem(
          KEY,
          JSON.stringify({
            ...Object.fromEntries(ids.map((k) => [k, $(k).value])),
            ...Object.fromEntries(checks.map((k) => [k, $(k).checked])),
            rf: calm,
          }),
        );
      } catch {}
    });
  apply();
  if ($('qual').value !== 'auto') E.setQuality($('qual').value);
  if (!test) {
    $('note').hidden = $('rf').checked;
    E.start();
  }
})();
