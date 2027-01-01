/* Seeded location generator. Pure data: nothing here touches GL, so it can be unit tested as is.
   Axes: the camera flies down -z. Bodies are placed so the flight axis never intersects one. */
(function () {
  function rng(s) {
    let a = s >>> 0;
    const f = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    f.r = (a, b) => a + (b - a) * f();
    f.pick = (l) => l[Math.floor(f() * l.length)];
    f.chance = (p) => f() < p;
    f.sign = () => (f() < 0.5 ? -1 : 1);
    return f;
  }
  const lin = (h) =>
    [1, 3, 5].map((i) => {
      const v = parseInt(h.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
  const L = (a) => a.map(lin);
  const norm = (v) => {
    const l = Math.hypot(...v) || 1;
    return v.map((x) => x / l);
  };
  const rdir = (R) => {
    const z = R.r(-1, 1),
      a = R.r(0, 6.2832),
      s = Math.sqrt(1 - z * z);
    return [Math.cos(a) * s, z, Math.sin(a) * s];
  };

  const SUNS = {
    blue: {
      name: 'blue giant',
      light: [0.72, 0.86, 1.18],
      hot: [0.78, 0.9, 1.25],
      cool: [0.16, 0.38, 1.1],
      act: 0.25,
    },
    white: {
      name: 'white star',
      light: [1.02, 1.0, 1.0],
      hot: [1.1, 1.08, 1.05],
      cool: [0.62, 0.72, 1.0],
      act: 0.3,
    },
    yellow: {
      name: 'yellow sun',
      light: [1.14, 1.02, 0.84],
      hot: [1.25, 1.02, 0.62],
      cool: [1.1, 0.42, 0.07],
      act: 0.7,
    },
    orange: {
      name: 'orange dwarf',
      light: [1.2, 0.9, 0.62],
      hot: [1.25, 0.74, 0.28],
      cool: [1.05, 0.24, 0.03],
      act: 0.9,
    },
    red: {
      name: 'red giant',
      light: [1.24, 0.66, 0.46],
      hot: [1.2, 0.42, 0.12],
      cool: [0.85, 0.07, 0.015],
      act: 1,
    },
  };
  /* pal: deep, shallow, low, mid, high, ice, alt */
  const WORLDS = {
    ocean: {
      name: 'ocean world',
      pal: [
        ['#04122e', '#0d4a72', '#5d7a3c', '#6d6a45', '#8d8478', '#f2f7fb', '#2f5a2c'],
        ['#07203a', '#16747c', '#8a7a4c', '#6f6a44', '#a49a8c', '#eef6fa', '#3c6b3a'],
        ['#0a0f33', '#2b4fa0', '#7b6f5c', '#5d5a50', '#9a9290', '#f4f6ff', '#4a5a3a'],
      ],
      sea: [-0.08, 0.14],
      ice: [0.76, 0.95],
      cloud: [0.42, 0.62],
      cf: [1.6, 2.4],
      atm: [0.022, [0.24, 0.5, 1.0], [1.0, 0.45, 0.2]],
      bump: 1.2,
      F: [1.1, 1.7],
    },
    jungle: {
      name: 'jungle world',
      pal: [
        ['#062a2e', '#1a7a70', '#2f6b22', '#1e4d1a', '#6b6b4a', '#e8f4ee', '#5a8a2a'],
        ['#1a0f33', '#5a3a90', '#7a2f6b', '#4d1a4a', '#8a6b7a', '#f4e8f4', '#a0407a'],
      ],
      sea: [-0.12, 0.05],
      ice: [0.93, 1.1],
      cloud: [0.4, 0.6],
      cf: [1.8, 2.6],
      atm: [0.026, [0.3, 0.75, 0.8], [1.0, 0.5, 0.25]],
      bump: 1.4,
      F: [1.2, 2],
    },
    desert: {
      name: 'desert world',
      pal: [
        ['#3a1c10', '#5a2d18', '#a4673a', '#c08a55', '#d9b58a', '#f4e6d8', '#8a4a2c'],
        ['#3a2a18', '#6a4a2a', '#c0a070', '#a88050', '#8a5a3a', '#fff4e4', '#d4b484'],
        ['#2a0f0a', '#5a2014', '#94402a', '#b0593a', '#d08a64', '#f0d8cc', '#6a2a1c'],
      ],
      sea: [-0.9, -0.7],
      ice: [0.86, 1.05],
      cloud: [0, 0.14],
      cf: [1.4, 2],
      atm: [0.014, [0.85, 0.55, 0.36], [0.5, 0.55, 0.9]],
      bump: 1.5,
      ridge: 0.45,
      crater: 0.35,
      F: [1.1, 1.8],
    },
    magma: {
      name: 'magma world',
      pal: [
        ['#1a0502', '#0a0302', '#120c0b', '#1d1614', '#342a26', '#3a302c', '#241410'],
        ['#200600', '#0c0402', '#16100e', '#28201c', '#40342e', '#4a3c36', '#2c1812'],
      ],
      sea: [-0.22, -0.05],
      ice: [2, 2],
      cloud: [0, 0.08],
      cf: [1.6, 2.2],
      atm: [0.016, [1.0, 0.34, 0.12], [0.9, 0.15, 0.05]],
      bump: 1.7,
      ridge: 0.35,
      lava: 1,
      glow: ['#ff4a0c', '#ff3206', '#ff7a1c'],
      F: [1.2, 1.9],
    },
    ice: {
      name: 'ice world',
      pal: [
        ['#0a2a44', '#3a7a9a', '#a8c8d8', '#c8dce8', '#eef6fc', '#ffffff', '#88b0c8'],
        ['#1a2440', '#4a6aa0', '#b0b8d8', '#ccd4ea', '#f0f2ff', '#ffffff', '#9aa4d0'],
      ],
      sea: [-0.35, -0.1],
      ice: [0.45, 0.7],
      cloud: [0.15, 0.38],
      cf: [1.5, 2.2],
      atm: [0.016, [0.45, 0.72, 1.0], [0.9, 0.6, 0.6]],
      bump: 1.1,
      ridge: 0.5,
      crack: 0.75,
      F: [1.2, 2],
    },
    barren: {
      name: 'barren world',
      pal: [
        ['#1c1a19', '#2a2725', '#5c5650', '#7a736b', '#a09890', '#b8b2ac', '#4a4440'],
        ['#1a1512', '#2c231c', '#6a5644', '#83705c', '#a8967e', '#b8a894', '#54422f'],
        ['#14161a', '#22262c', '#4c525a', '#6a717a', '#939aa2', '#aab0b6', '#3c4148'],
      ],
      sea: [-2, -2],
      ice: [2, 2],
      cloud: [0, 0],
      cf: [1, 1],
      atm: null,
      bump: 2.1,
      crater: 1,
      F: [1.0, 1.6],
    },
    toxic: {
      name: 'toxic world',
      pal: [
        ['#1c2a06', '#5a7a10', '#4a4a20', '#6a6a28', '#9a9a50', '#d8e890', '#8a7a18'],
        ['#0a2a20', '#10805a', '#2a4a3a', '#3a6a4c', '#80a878', '#c8f0d8', '#1a5a44'],
      ],
      sea: [-0.05, 0.18],
      ice: [2, 2],
      cloud: [0.48, 0.7],
      cf: [1.3, 2],
      atm: [0.032, [0.62, 0.85, 0.22], [0.95, 0.6, 0.1]],
      bump: 1.2,
      F: [1.1, 1.8],
    },
    city: {
      name: 'city world',
      pal: [
        ['#060d1c', '#12304a', '#4a4c4e', '#5c5e60', '#7c7e80', '#dfe6ea', '#3e443c'],
        ['#0a0a18', '#1a2444', '#4e4844', '#64605c', '#8a8682', '#e6e6ea', '#453e38'],
      ],
      sea: [-0.2, 0],
      ice: [0.88, 1.0],
      cloud: [0.22, 0.42],
      cf: [1.8, 2.6],
      atm: [0.02, [0.36, 0.55, 0.95], [1.0, 0.5, 0.25]],
      bump: 0.9,
      city: 1,
      glow: ['#ffb45a', '#ffc880', '#8ad0ff'],
      F: [1.2, 1.8],
    },
  };
  const GAS = {
    jovian: {
      name: 'gas giant',
      pal: [
        ['#6a3a22', '#a8683e', '#d9b48a', '#efe0c4', '#b87a4c', '#c8502c', '#7a6a5c'],
        ['#3a2a44', '#7a4a6a', '#c88a8a', '#f0d0b8', '#a4607a', '#f4c0a0', '#5a4a70'],
        ['#5a4a2c', '#9a8450', '#d8c890', '#f4ecd0', '#b09a60', '#e8a860', '#7a7050'],
      ],
      bands: [9, 17],
      turb: [0.8, 1.5],
      con: [0.9, 1.25],
      storm: [0.7, 1.2],
      atm: [0.018, [0.95, 0.72, 0.48], [1.0, 0.4, 0.2]],
    },
    iceGiant: {
      name: 'ice giant',
      pal: [
        ['#0c3a6a', '#1a62a0', '#3a94c8', '#7cc8e0', '#2474b0', '#d8f4ff', '#0a2c58'],
        ['#0a4a50', '#168088', '#48b8b4', '#98e0d4', '#1c9098', '#e8fffa', '#08383e'],
        ['#1c1a6a', '#3a38a4', '#6a70d0', '#a0b0f0', '#4a4cb8', '#e8ecff', '#14124a'],
      ],
      bands: [4, 8],
      turb: [0.4, 0.9],
      con: [0.55, 0.85],
      storm: [0.3, 0.8],
      atm: [0.024, [0.35, 0.68, 1.0], [0.8, 0.5, 0.6]],
    },
    shrouded: {
      name: 'shrouded world',
      pal: [
        ['#a8884c', '#c8a868', '#dcc48c', '#eedcb0', '#d0b070', '#f4e8c8', '#b89858'],
        ['#8a5a3c', '#b07c54', '#cca078', '#e4c4a0', '#bc8860', '#f0dcc4', '#94684a'],
        ['#6a7a84', '#8c9ca4', '#aebcc2', '#d0dade', '#98a8b0', '#eef4f6', '#78888f'],
      ],
      bands: [2.5, 5],
      turb: [1.6, 2.6],
      con: [0.6, 0.9],
      storm: [0, 0.3],
      atm: [0.034, [0.95, 0.8, 0.52], [1.0, 0.45, 0.2]],
    },
  };
  const NEB = [
    ['#ff3a6a', '#3a5aff', '#ffb060'],
    ['#16c8c0', '#2848e0', '#ff7aa8'],
    ['#ff6a28', '#a01c5c', '#ffd890'],
    ['#7a3cff', '#ff3cb0', '#5ad0ff'],
    ['#28d088', '#1868b0', '#e8f088'],
    ['#ff4438', '#5a1890', '#ff9c50'],
    ['#3c8cff', '#7c28c8', '#90f0ff'],
    ['#d8a040', '#28707c', '#ff6440'],
    ['#ff58c8', '#2c30b8', '#70ffe0'],
  ];

  const KINDS = [
    ['planet', 'Planetfall', 16],
    ['ringed', 'Ringed giant', 13],
    ['twins', 'Twin worlds', 10],
    ['sun', 'Close star', 9],
    ['binary', 'Binary suns', 8],
    ['nebula', 'Nebula vista', 10],
    ['inside', 'Inside a nebula', 11],
    ['belt', 'Asteroid belt', 11],
    ['hole', 'Black hole', 7],
    ['shatter', 'Shattered world', 7],
    ['galaxy', 'Galaxy rise, spiral', 2],
    ['galbar', 'Galaxy rise, barred spiral', 2],
    ['galedge', 'Galaxy rise, edge-on', 2],
    ['galring', 'Galaxy rise, ring', 2],
    ['galpair', 'Galaxy rise, colliding pair', 2],
    ['galburst', 'Galaxy rise, starburst', 2],
    ['galgiant', 'Galaxy rise, giant elliptical', 2],
    /* close to something */
    ['orbit', 'Low orbit', 12],
    ['cloudtops', 'Above a gas giant', 8],
    ['ringplane', 'Ring crossing', 7],
    ['moonrise', 'Moonrise', 8],
    ['eclipse', 'Eclipse', 7],
    ['geyser', 'Geyser moon', 5],
    ['kissing', 'Kissing worlds', 5],
    /* broken */
    ['cracked', 'Cracked moon', 7],
    ['riven', 'Riven world', 5],
    /* stars and stranger */
    ['farhole', 'Distant black hole', 7],
    ['wormhole', 'Wormhole', 6],
    ['pulsar', 'Pulsar', 5],
    ['comet', 'Comet pass', 7],
    ['newborn', 'Newborn system', 6],
    ['remnant', 'Stellar remnant', 6],
    ['cluster', 'Star cluster', 5],
    /* somebody built this. Rarer, so that finding one is an event */
    ['battle', 'Battle station', 4],
    ['starbase', 'Starbase', 6],
    ['gate', 'Space gate', 5],
    ['city', 'City ship', 4],
    ['halo', 'Ringworld', 5],
    ['dyson', 'Dyson shell', 4],
    ['monolith', 'Monolith', 3],
    ['hive', 'Hive cube', 4],
  ];
  const DESC = {
    galbar: 'barred spiral rising',
    galedge: 'edge-on galaxy rising',
    galring: 'ring galaxy rising',
    galpair: 'galaxies colliding',
    galburst: 'starburst galaxy rising',
    galgiant: 'giant elliptical galaxy and its jet',
    orbit: 'low orbit over a',
    cloudtops: 'above a',
    ringplane: 'crossing the rings of a',
    moonrise: 'moonrise',
    eclipse: 'total eclipse',
    geyser: 'geyser moon',
    kissing: 'two worlds sharing an atmosphere',
    cracked: 'cracked moon',
    riven: 'world split to the core',
    farhole: 'distant black hole feeding on a star',
    wormhole: 'wormhole',
    pulsar: 'pulsar',
    comet: 'comet pass',
    newborn: 'newborn system',
    remnant: 'remnant of a dying star',
    cluster: 'star cluster',
    battle: 'battle station',
    starbase: 'starbase',
    gate: 'space gate',
    city: 'city ship',
    halo: 'ringworld',
    dyson: 'unfinished Dyson shell',
    monolith: 'monolith',
    hive: 'hive cube',
  };
  const SY = [
    [
      'Vey',
      'Kor',
      'Ash',
      'Tal',
      'Ori',
      'Zeph',
      'Mar',
      'Ily',
      'Dra',
      'Cae',
      'Sol',
      'Nym',
      'Hel',
      'Bry',
      'Ux',
      'Pel',
    ],
    ['a', 'e', 'i', 'o', 'ae', 'ia', 'u', 'ei'],
    [
      'ra',
      'lon',
      'thys',
      'mir',
      'dan',
      'vex',
      'nor',
      'quil',
      'sar',
      'tis',
      'ren',
      'lune',
      'dor',
      'phos',
      'gar',
      'zin',
    ],
  ];

  function world(R, type, r, pos, o) {
    const gas = GAS[type],
      W = gas || WORLDS[type],
      pal = L(R.pick(W.pal));
    const a = W.atm;
    const b = {
      type,
      label: W.name,
      gas: !!gas,
      r,
      pos,
      seed: [R.r(-40, 40), R.r(-40, 40), R.r(-40, 40)],
      spin: R.r(0.004, 0.011) * R.sign(),
      tilt: [R.r(-0.45, 0.45), R.r(-0.35, 0.35)],
      phase: R.r(0, 6.28),
      atmH: a ? a[0] * R.r(0.8, 1.25) : 0,
      atm: a ? a[1] : [0, 0, 0],
      dusk: a ? a[2] : [0, 0, 0],
      pal,
      ring: null,
    };
    if (gas)
      Object.assign(b, {
        bands: R.r(...W.bands),
        turb: R.r(...W.turb),
        con: R.r(...W.con),
        storm: R.r(...W.storm),
      });
    else
      Object.assign(b, {
        F: R.r(...W.F),
        warp: R.r(0.25, 0.6),
        ridge: (W.ridge || 0) * R.r(0.6, 1.3),
        crater: (W.crater || 0) * R.r(0.7, 1.1),
        sea: R.r(...W.sea),
        ice: R.r(...W.ice),
        bump: W.bump,
        lava: W.lava || 0,
        city: W.city || 0,
        crack: W.crack || 0,
        cloud: [W.cloud[1] > 0 ? R.r(...W.cloud) : 0, R.r(...W.cf) * 1.35, R.r(0.34, 0.6)],
        glow: W.glow ? lin(R.pick(W.glow)) : [0, 0, 0],
      });
    return Object.assign(b, o || {});
  }
  /* off-axis placement: ang is the angle from the axis to the near limb, so a pass never clips */
  function place(R, r, dist, side, limb, el) {
    const lateral = r * 1.0 + Math.tan(limb) * dist;
    const a = el;
    return [Math.cos(a) * lateral * side, Math.sin(a) * lateral, -dist];
  }
  const ring = (R, b) => {
    b.ring = {
      in: R.r(1.25, 1.5),
      out: R.r(2.0, 2.7),
      seed: R.r(0, 9),
      op: R.r(0.75, 1),
      n: norm([R.r(-0.45, 0.45), 1, R.r(0.12, 0.42)]),
      col: lin(R.pick(['#d8c4a4', '#b8c4d8', '#e0b090', '#c8c0b8', '#a8d0d0'])),
    };
    b.tilt = [0, 0];
    return b;
  };

  /* made-up place names: a proper name, a form that suits the kind of place, and a chart reference */
  const REG = [
      'Reach',
      'Expanse',
      'Drift',
      'Shoals',
      'Marches',
      'Verge',
      'Deeps',
      'Traverse',
      'Hollows',
      'Frontier',
      'Narrows',
      'Sweep',
    ],
    ROM = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
  const word = (R) => {
    const a = R.pick(SY[0]),
      c = R.pick(SY[2]);
    return /[aeiou]$/.test(a) || (R.chance(0.3) && /^[aeiou]/.test(c))
      ? a + c
      : a + R.pick(['a', 'e', 'i', 'o', 'u', 'ia', 'a', 'e']) + c;
  };
  const GREEK = [
      'Alpha',
      'Beta',
      'Gamma',
      'Delta',
      'Epsilon',
      'Zeta',
      'Eta',
      'Theta',
      'Iota',
      'Kappa',
      'Lambda',
      'Mu',
      'Nu',
      'Xi',
      'Omicron',
      'Rho',
      'Sigma',
      'Tau',
      'Upsilon',
      'Phi',
      'Chi',
      'Psi',
      'Omega',
    ],
    RANK = [
      'Prime',
      'Major',
      'Minor',
      'Secundus',
      'Tertius',
      'Ultima',
      'Superior',
      'Inferior',
      'Borealis',
      'Australis',
    ];
  /* {n} stem, {g} Greek letter, {c} classifier, {r} roman numeral, {d} small number. Every form holds at
   least one of the last four, the way "Seti Alpha Prime" and "Golfanis 6" do. */
  const FORMS = {
    world: [
      '{n} {d}',
      '{n} {d}',
      '{n} {r}',
      '{n} {g} {r}',
      '{n} {g} {d}',
      '{n} {g} Prime',
      '{n} {g} {c}',
      '{n} {c}',
      '{g} {n} {r}',
      '{n} {c} {r}',
    ],
    star: ['{n} {g}', '{g} {n}', '{n} {g} {c}', 'Proxima {n} {d}', '{n} {c}'],
    binary: ['{n} {g} A and B', '{g} {n} A and B', 'The {n} {g} Binary'],
    twins: ['{n} {d} and {e}', '{n} Alpha and Beta', '{n} Major and Minor', 'The {n} {g} Twins'],
    nebula: [
      'The {n} {g} Nebula',
      'The {n} {c} Nebula',
      '{g} {n} Nebula',
      'The {n} {g} Veil',
      'Nebula {n} {d}',
    ],
    belt: ['The {n} {g} Belt', '{n} {d} Belt', 'The {n} {c} Shoals'],
    hole: ['{n} {g} Singularity', 'The {n} {g} Maw', '{n} X-{d}', '{g} {n} X-{d}'],
    galaxy: ['{n} {g} Rim', '{n} {d} Overlook', '{n} {g} {c}'],
    station: ['Starbase {n} {d}', '{n} {g} Station', 'Deep Station {n} {d}', '{n} {g} Anchorage'],
    gate: ['The {n} {g} Gate', 'Gate {n} {d}', 'The {n} {c} Gate'],
    city: ['The City of {n} {g}', '{n} {g} {c}', '{g} {n}'],
    battle: ['{n} {g} Battle Station', 'Fortress {n} {d}'],
    halo: ['The {n} {g} Ring', 'Ringworld {n} {d}'],
    dyson: ['The {n} {g} Shell', '{n} {d} Foundry'],
    wormhole: ['The {n} {g} Passage', 'The {n} {c} Mouth', 'Threshold {n} {d}'],
    pulsar: ['Pulsar {n} {d}', 'The {n} {g} Beacon'],
    comet: ['Comet {n} {d}', 'Comet {n} {g}'],
    cluster: ['The {n} {g} Cluster', 'Cluster {n} {d}'],
    hive: ['Hive {n} {d}', 'The {n} {g} Collective', 'Grid {n} {d}'],
    monolith: ['{n} {d} Anomaly', 'The {n} {g} Marker'],
    shatter: ['The Ruin of {n} {d}', '{n} {g} Remnant', 'The Ruin of {n} {c}'],
  };
  function placeName(R, w) {
    const k =
        {
          galbar: 'galaxy',
          galedge: 'galaxy',
          galring: 'galaxy',
          galpair: 'galaxy',
          galburst: 'galaxy',
          galgiant: 'galaxy',
          sun: 'star',
          inside: 'nebula',
          remnant: 'nebula',
          newborn: 'star',
          farhole: 'hole',
          starbase: 'station',
          riven: 'shatter',
          cracked: 'shatter',
          kissing: 'twins',
        }[w.kind] || (FORMS[w.kind] ? w.kind : 'world'),
      d = 1 + Math.floor(Math.pow(R(), 1.4) * 11),
      t = { n: word(R), g: R.pick(GREEK), c: R.pick(RANK), r: R.pick(ROM), d: d + 1, e: d + 2 };
    return {
      name: R.pick(FORMS[k]).replace(/\{(\w)\}/g, (_, x) => t[x]),
      region:
        word(R) +
        ' ' +
        R.pick(REG) +
        ', sector ' +
        String(R.r(1, 999) | 0).padStart(3, '0') +
        '.' +
        (R.r(1, 9) | 0),
    };
  }

  /* ---- gas streams ---- arrays of path points: x,y,z,width, along, alpha, heat */
  const V = {
    a: (a, b) => a.map((x, i) => x + b[i]),
    s: (a, b) => a.map((x, i) => x - b[i]),
    m: (a, k) => a.map((x) => x * k),
    x: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    d: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  };
  const bez = (p, t) => {
    const u = 1 - t;
    return [0, 1, 2].map(
      (i) =>
        u * u * u * p[0][i] +
        3 * u * u * t * p[1][i] +
        3 * u * t * t * p[2][i] +
        t * t * t * p[3][i],
    );
  };
  const mixn = (a, b, t) => a + (b - a) * t,
    ss = (a, b, x) => {
      x = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return x * x * (3 - 2 * x);
    };
  /* donor star spilling onto a companion: leaves the surface, crosses, then winds in */
  function feed(a, ra, b, E, S, r0, r1, turns, w0, w1, end) {
    const e = norm(V.s(b, a)),
      L = Math.hypot(...V.s(b, a)),
      P3 = V.a(b, V.m(S, r0)),
      P0 = V.a(a, V.m(e, ra * 0.86)),
      P = [P0, V.a(P0, V.m(e, L * 0.3)), V.s(P3, V.m(E, L * 0.3)), P3],
      out = [];
    for (let i = 0; i <= 70; i++) {
      const t = i / 70;
      out.push([...bez(P, t), mixn(w0, w1, ss(0, 0.55, t)), ss(0, 0.07, t), 0.1 + 0.35 * t]);
    }
    for (let i = 1; i <= 130; i++) {
      const t = i / 130,
        an = t * turns * 6.2832,
        r = mixn(r0, r1, Math.pow(t, 0.8));
      out.push([
        ...V.a(b, V.a(V.m(S, Math.cos(an) * r), V.m(E, Math.sin(an) * r))),
        w1 * mixn(1, 0.55, t),
        1 - (1 - end) * ss(end ? 0.55 : 0.05, 1, t),
        0.45 + 0.55 * t,
      ]);
    }
    return out;
  }
  /* a long plume leaving the star; run its flow backwards and it is infall */
  function plume(c, r, dir, bend, len, w0, w1) {
    const P0 = V.a(c, V.m(dir, r * 0.92)),
      P = [
        P0,
        V.a(P0, V.m(dir, len * 0.35)),
        V.a(V.a(P0, V.m(dir, len * 0.62)), V.m(bend, len * 0.2)),
        V.a(V.a(P0, V.m(dir, len * 0.86)), V.m(bend, len * 0.62)),
      ],
      o = [];
    for (let i = 0; i <= 120; i++) {
      const t = i / 120;
      o.push([
        ...bez(P, t),
        mixn(w0, w1, Math.pow(t, 1.2)),
        ss(0, 0.03, t) * (1 - ss(0.35, 1, t)),
        0.75 * (1 - ss(0, 0.45, t)),
      ]);
    }
    return o;
  }
  function arch(c, r, d1, d2, h, w) {
    const up = norm(V.a(d1, d2)),
      a = V.a(c, V.m(d1, r * 0.97)),
      b = V.a(c, V.m(d2, r * 0.97)),
      k = r * h * 1.33,
      P = [
        a,
        V.a(a, V.m(norm(V.a(d1, V.m(up, 0.6))), k)),
        V.a(b, V.m(norm(V.a(d2, V.m(up, 0.6))), k)),
        b,
      ],
      o = [];
    for (let i = 0; i <= 80; i++) {
      const t = i / 80;
      o.push([
        ...bez(P, t),
        w * (0.7 + 0.6 * Math.sin(t * 3.14)),
        ss(0, 0.05, t) * ss(1, 0.95, t),
        0.5,
      ]);
    }
    return o;
  }

  /* ---- distant galaxies ---- a: arms, winding, bar, ring   b: disc or ellipsoid, disorder, bulge */
  const GALS = {
    spiral: [
      24,
      (R) => ({ a: [2, R.sign() * R.r(2.2, 3.4), 0, 0], b: [1, R.r(0.05, 0.18), R.r(0.6, 1)] }),
    ],
    'open spiral': [
      14,
      (R) => ({
        a: [R.pick([2, 3, 4]), R.sign() * R.r(1.3, 1.9), 0, 0],
        b: [1, R.r(0.12, 0.28), R.r(0.3, 0.55)],
      }),
    ],
    'barred spiral': [
      17,
      (R) => ({
        a: [2, R.sign() * R.r(1.7, 2.6), R.r(0.2, 0.32), 0],
        b: [1, R.r(0.05, 0.16), R.r(0.55, 0.8)],
      }),
    ],
    'edge-on spiral': [
      15,
      (R) => ({
        a: [2, R.sign() * R.r(2, 3), 0, 0],
        b: [1, R.r(0.03, 0.1), R.r(0.7, 1.1)],
        ct: R.r(0.02, 0.14),
      }),
    ],
    lenticular: [8, (R) => ({ a: [0, 0, 0, 0], b: [1, 0.03, R.r(1, 1.3)], ct: R.r(0.15, 0.7) })],
    elliptical: [10, (R) => ({ a: [0, 0, 0, 0], b: [0, 0, 1] })],
    ring: [
      7,
      (R) => ({ a: [0, 0, 0, 1], b: [1, R.r(0.05, 0.16), R.r(0.5, 0.9)], ct: R.r(0.35, 0.95) }),
    ],
    irregular: [
      8,
      (R) => ({ a: [1, R.sign() * R.r(0.5, 1.2), 0, 0], b: [1, R.r(0.6, 0.95), R.r(0.05, 0.2)] }),
    ],
  };
  /* placed on screen, clear of planets and suns; the tilt is any direction at all, from face-on to edge-on */
  /* the newer destinations */
  function special(kind, { R, w, sky, side, sk, sun, moon, rocky, any, litAz }) {
    const phi = () =>
      R.chance(0.62) ? R.r(-28, 28) : R.chance(0.75) ? side * R.r(55, 100) : 180 + R.r(-25, 25);
    const at = (az, el, d) => V.m(dirAE(az, el), d),
      tilt = (a, b) => norm([R.r(-a, a), 1, R.r(-b, b)]);
    const globe = (type, r, az, el, d) => {
      const b = world(R, type, r, at(az, el, d));
      w.bodies.push(b);
      return b;
    };
    const low = (type, r, A, gap, p, s) => {
      const b = orbit(world(R, type, r, [0, 0, -9]), A, gap, p, s);
      w.bodies.push(b);
      return b;
    };
    const COOL = [0.2, 0.45, 1.2],
      EMB = [1.3, 0.42, 0.1];
    if (kind.startsWith('gal')) {
      /* one galaxy (or two) filling a good part of the sky, with a world in front for scale */
      const dir = dirAE(-side * R.r(5, 14), R.r(4, 12)),
        H = [],
        V1 = R.sign();
      const put = (dir, size, c, a, b, lum, q) => {
        const h = norm(V.x(dir, [0, 1, 0])),
          u = V.x(h, dir),
          s = Math.sqrt(1 - c * c);
        if (q === undefined) q = R.r(0, 6.2832);
        H.push({
          type: kind,
          dir,
          size,
          lum,
          a,
          b: [...b, R.r(-40, 40)],
          n: norm(V.a(V.m(dir, -c), V.a(V.m(h, Math.cos(q) * s), V.m(u, Math.sin(q) * s)))),
        });
      };
      const by = (d, dx, dy) => norm(V.a(d, [dx, dy, 0]));
      if (kind === 'galbar')
        put(
          dir,
          R.r(0.66, 0.86),
          R.r(0.5, 0.95),
          [2, V1 * R.r(1.7, 2.4), R.r(0.24, 0.34), 0],
          [1, R.r(0.05, 0.12), R.r(0.55, 0.75)],
          R.r(0.95, 1.15),
        );
      else if (kind === 'galedge') {
        put(
          dir,
          R.r(0.78, 1.0),
          R.r(0.05, 0.15),
          [2, V1 * 2.4, 0, 0],
          [1, 0.05, R.r(0.8, 1.3)],
          R.r(1, 1.25),
          R.sign() * R.r(0.9, 1.5) + (R.chance(0.5) ? 3.1416 : 0),
        );
        if (R.chance(0.5))
          put(
            by(dir, side * R.r(0.15, 0.3), -R.r(0.12, 0.2)),
            0.07,
            0.7,
            [0, 0, 0, 0],
            [0, 0, 1],
            0.6,
          );
      } else if (kind === 'galring') {
        put(
          dir,
          R.r(0.52, 0.66),
          R.r(0.45, 0.92),
          [0, 0, 0, 1],
          [1, R.r(0.06, 0.14), R.r(0.55, 0.9)],
          R.r(1.25, 1.5),
        );
        put(
          by(dir, R.sign() * R.r(0.42, 0.52), R.r(-0.12, 0.12)),
          R.r(0.07, 0.11),
          R.r(0.3, 0.9),
          [R.pick([0, 2]), 2.2, 0, 0],
          [1, 0.1, 0.8],
          0.8,
        );
      } else if (kind === 'galpair') {
        const z = R.r(0.52, 0.64),
          q = R.r(-0.7, 0.7),
          x = R.sign(),
          o = z * R.r(0.62, 0.76);
        put(
          by(dir, -x * o * 0.35 * Math.cos(q), -o * 0.35 * Math.sin(q)),
          z,
          R.r(0.45, 0.85),
          [2, V1 * R.r(1.5, 2.0), 0, -1],
          [1, R.r(0.05, 0.11), R.r(0.6, 0.8)],
          R.r(1.05, 1.25),
        );
        put(
          by(dir, x * o * 0.65 * Math.cos(q), o * 0.65 * Math.sin(q)),
          z * R.r(0.6, 0.78),
          R.r(0.35, 0.8),
          [2, V1 * R.r(1.4, 1.9), 0, -1],
          [1, R.r(0.05, 0.12), R.r(0.6, 0.85)],
          R.r(1.0, 1.2),
        );
      } else if (kind === 'galburst')
        put(
          dir,
          R.r(0.62, 0.8),
          R.r(0.35, 0.9),
          [1, V1 * R.r(0.5, 1.1), 0, 0],
          [1, R.r(0.38, 0.6), R.r(0.12, 0.25)],
          R.r(1.3, 1.5),
        );
      else if (kind === 'galgiant') {
        put(dir, R.r(0.62, 0.8), R.r(0.45, 0.9), [0, 0, 0, 0], [0, 0, 1], R.r(0.85, 1.0));
        const c0 = V.m(dir, 600),
          j = norm(V.a(V.m(norm(V.x(dir, [0, 1, 0])), R.sign()), [0, R.r(-0.9, 0.9), 0]));
        for (let i = 0; i < 2; i++)
          w.streams.push({
            far: true,
            p: plume(
              c0,
              1.5,
              j,
              V.m([0, 1, 0], 0.1 * (i ? 1 : -1)),
              600 * R.r(0.28, 0.38),
              3,
              i ? 20 : 13,
            ),
            hot: [0.75, 0.9, 1.35],
            cool: [0.25, 0.45, 1.25],
            flow: 2.0,
            gain: i ? 0.45 : 0.8,
            seed: R(),
          });
        for (let i = 0; i < 2; i++) {
          const a = R.r(0, 6.28),
            l = R.r(0.24, 0.36);
          put(
            by(dir, Math.cos(a) * l, Math.sin(a) * l * 0.7),
            R.r(0.05, 0.09),
            R.r(0.2, 0.9),
            [2, V1 * 2.4, 0, 0],
            [1, 0.1, 0.8],
            0.7,
          );
        }
      }
      w.heroes = H;
      w.family = 'galaxy';
      sun(sk, side * R.r(60, 110), R.r(8, 22), R.r(0.4, 0.8));
      Object.assign(sky, { cover: R.r(0.03, 0.2), bandAmt: 0.1 });
      w.amb = [0.03, 0.034, 0.045];
      if (R.chance(0.5))
        low(
          R.pick(['ice', 'ocean', 'barren', 'desert', 'jungle', 'city']),
          12,
          R.r(44, 60),
          R.r(11, 15),
          R.r(-20, 20),
          0.0014,
        );
      else {
        const r = R.r(1.4, 2.0),
          p = world(
            R,
            R.pick(['ice', 'ocean', 'barren', 'desert', 'jungle', 'iceGiant']),
            r,
            place(R, r, R.r(4, 5.2), side, R.r(0.12, 0.22), R.r(-0.7, -0.35)),
          );
        w.bodies.push(p);
        if (R.chance(0.6)) w.bodies.push(moon(p));
      }
    } else if (kind === 'orbit') {
      const p = phi();
      sun(sk, R.chance(0.6) ? litAz() : -side * R.r(50, 90), R.r(4, 17), R.r(0.4, 0.8));
      low(
        R.pick(['ocean', 'ocean', 'jungle', 'desert', 'magma', 'ice', 'toxic', 'city', 'city']),
        12,
        R.r(44, 63),
        R.r(4, 11),
        p,
        R.r(0.0016, 0.003),
      );
      if (R.chance(0.55))
        globe(
          R.pick(['barren', 'ice', 'magma', 'desert']),
          R.r(0.8, 1.7),
          -side * R.r(12, 28),
          Math.abs(p) > 120 ? -R.r(4, 14) : R.r(5, 15),
          R.r(20, 30),
        );
    } else if (kind === 'cloudtops') {
      const p = phi();
      sun(sk, litAz(), R.r(5, 17), R.r(0.3, 0.6));
      const b = low(
        R.pick(['jovian', 'jovian', 'iceGiant', 'shrouded']),
        14,
        R.r(50, 66),
        R.r(4, 10),
        p,
        R.r(0.0016, 0.0028),
      );
      b.turb *= 1.35;
      if (R.chance(0.8))
        globe(
          R.pick(['ice', 'magma', 'barren', 'ocean']),
          R.r(0.9, 1.7),
          side * R.r(-26, 26),
          Math.abs(p) > 120 ? -R.r(4, 14) : R.r(6, 16),
          R.r(20, 30),
        );
    } else if (kind === 'ringplane') {
      sun(sk, litAz(), R.r(7, 18), R.r(0.35, 0.7));
      const r = 5,
        b = world(R, R.pick(['jovian', 'jovian', 'iceGiant', 'shrouded']), r, [0, 0, 0]);
      ring(R, b);
      b.ring.in = R.r(1.25, 1.4);
      b.ring.out = R.r(2.9, 3.3);
      b.ring.op = 1;
      /* we sit just off the plane, inside the outer edge, looking across the rings at the planet */
      const n = norm([side * R.r(0.03, 0.2), 1, R.r(-0.02, 0.07)]),
        d = dirAE(side * R.r(27, 31), 0),
        flat = norm(V.s(d, V.m(n, V.d(d, n)))),
        h = R.r(0.4, 0.72);
      b.ring.n = n;
      b.pos = V.a(V.m(flat, r * R.r(2.45, 2.8)), V.m(n, -h));
      w.bodies.push(b);
      w.rocks = {
        n: 420,
        plane: { n, h },
        spread: [15, 0.1, 34],
        size: [0.008, 0.075],
        hot: 0,
        tint: R.pick([
          [0.3, 0.28, 0.26],
          [0.26, 0.28, 0.32],
          [0.32, 0.25, 0.19],
        ]),
      };
      if (R.chance(0.7)) globe('ice', R.r(0.7, 1.1), -side * R.r(10, 24), R.r(6, 15), R.r(20, 28));
    } else if (kind === 'moonrise') {
      sun(sk, -side * R.r(32, 75), R.r(8, 20), R.r(0.4, 0.8));
      low(
        R.pick(['barren', 'barren', 'ice', 'desert']),
        12,
        R.r(60, 70),
        R.r(6, 9),
        R.r(-14, 14),
        0.001,
      );
      const d = R.r(24, 30),
        b = globe(
          R.pick(['ocean', 'ocean', 'jungle', 'jovian', 'toxic', 'city', 'iceGiant', 'magma']),
          d * Math.tan((R.r(9, 14) * Math.PI) / 180),
          side * R.r(17, 22),
          R.r(-1, 7),
          d,
        );
      if (b.gas && R.chance(0.6)) ring(R, b);
    } else if (kind === 'eclipse') {
      const a = R.r(8, 10.5),
        az = side * R.r(16, 21),
        el = R.r(-2, 6),
        d = 9,
        g = Math.PI / 180;
      const s = sun(
        R.pick(['yellow', 'white', 'orange', 'blue']),
        az - side * R.r(0.4, 0.9),
        el + R.r(0.3, 0.9),
        a * 0.955,
        { gain: 2.4, close: true },
      );
      w.trueLight = true;
      const b = globe(
        R.pick(['ocean', 'jungle', 'desert', 'toxic', 'shrouded', 'ice']),
        d * Math.sin(a * g),
        az,
        el,
        d,
      );
      b.atmH = Math.max(b.atmH, 0.024) * 1.25;
      w.amb = [0.01, 0.012, 0.018];
      s.cool = s.cool.map((x) => x * 0.8);
      /* the last bead of sunlight, on the limb where the star pokes out */
      const q = norm(V.s(s.dir, norm(b.pos)));
      w.glows.push(
        { pos: V.a(b.pos, V.m(q, b.r * 1.004)), size: 0.75, g: 1.5, c: s.light, kind: 0 },
        { pos: V.a(b.pos, V.m(q, b.r * 1.004)), size: 0.5, g: 0.9, c: s.light, kind: 4 },
        { pos: V.a(b.pos, V.m(q, b.r * 1.004)), size: 0.3, g: 0.5, c: s.light, kind: 3 },
      );
      if (R.chance(0.7))
        globe('barren', R.r(0.22, 0.4), -side * R.r(8, 22), R.r(-8, 10), R.r(8, 11));
    } else if (kind === 'geyser') {
      sun(R.pick(['white', 'yellow', 'blue']), litAz(), R.r(6, 16), R.r(0.3, 0.6));
      const p = side * R.r(10, 50),
        A = R.r(38, 48),
        b = low('ice', 9, A, R.r(5, 9), p, 0.0008);
      b.crack = 1;
      const d = norm(b.pos),
        e0 = norm(V.s([0, 0, -1], V.m(d, -d[2]))),
        e1 = V.x(d, e0),
        sA = Math.sin((A * Math.PI) / 180),
        cA = Math.cos((A * Math.PI) / 180),
        n = R.pick([3, 4, 5]);
      for (let i = 0; i < n; i++) {
        const t = (i - (n - 1) / 2) * R.r(0.16, 0.24) + R.r(-0.04, 0.04),
          e = V.a(V.m(e0, Math.cos(t)), V.m(e1, Math.sin(t))),
          u = norm(V.a(V.m(d, -sA + 0.05), V.m(e, cA)));
        const ln = b.r * R.r(0.5, 0.9),
          lean = R.r(-0.16, 0.16);
        for (let j = 0; j < 5; j++)
          w.streams.push({
            far: false,
            p: plume(
              b.pos,
              b.r,
              norm(V.a(u, V.m(e1, lean + (j - 2) * 0.012))),
              V.m(e1, (j - 2) * 0.16),
              ln * (1 - 0.09 * Math.abs(j - 2)),
              b.r * 0.004,
              b.r * (0.085 + 0.02 * (j % 2)),
            ),
            hot: [0.62, 0.8, 1.05],
            cool: [0.34, 0.52, 0.9],
            flow: 1.9,
            gain: 0.36,
            seed: R(),
          });
      }
      const G = globe(
        R.pick(['jovian', 'jovian', 'iceGiant']),
        5,
        -side * R.r(17, 24),
        R.r(3, 10),
        R.r(22, 27),
      );
      if (R.chance(0.8)) ring(R, G);
    } else if (kind === 'kissing') {
      sun(sk, -side * R.r(30, 70), R.r(6, 18), R.r(0.4, 0.8));
      const c = at(side * R.r(20, 23), R.r(-3, 3), R.r(6.2, 7.4)),
        ax = norm([side * R.r(0.35, 0.8), R.r(0.55, 1), R.r(-0.25, 0.25)]),
        r1 = R.r(1.15, 1.4),
        r2 = r1 * R.r(0.72, 0.95),
        gp = r1 * R.r(0.3, 0.42),
        a = world(
          R,
          R.pick(['ocean', 'jungle', 'toxic', 'desert']),
          r1,
          V.s(c, V.m(ax, r1 + gp / 2)),
        ),
        b = world(
          R,
          R.pick(['ice', 'magma', 'shrouded', 'jungle', 'city']),
          r2,
          V.a(c, V.m(ax, r2 + gp / 2)),
        );
      w.bodies.push(a, b);
      a.atmH = Math.max(a.atmH, 0.02);
      b.atmH = Math.max(b.atmH, 0.02);
      const S = norm(V.x(ax, [0, 0, 1])),
        k = norm(V.a(a.atm, [0.25, 0.25, 0.25]));
      for (let i = 0; i < 9; i++) {
        const o = V.m(S, (i - 4) * r2 * 0.095),
          P = V.a(a.pos, V.a(V.m(ax, r1 * 0.9), V.m(o, 1.35))),
          Q = V.a(b.pos, V.a(V.m(ax, -r2 * 0.9), V.m(o, 1.2))),
          m = V.a(V.m(V.a(P, Q), 0.5), V.m(o, -0.55)),
          l = [];
        for (let j = 0; j <= 50; j++) {
          const t = j / 50,
            u = 1 - t;
          l.push([
            ...[0, 1, 2].map((q) => u * u * P[q] + 2 * u * t * m[q] + t * t * Q[q]),
            r2 * (0.24 - 0.08 * Math.sin(t * 3.14)),
            ss(0, 0.12, t) * ss(1, 0.88, t),
            0.5,
          ]);
        }
        w.streams.push({
          far: false,
          p: l,
          hot: k.map((x) => x * x * 1.5),
          cool: k.map((x, q) => x * (q === 2 ? 1 : 0.75)),
          flow: (i % 2 ? 1 : -1) * 0.8,
          gain: 0.15,
          seed: R(),
        });
      }
    } else if (kind === 'cracked') {
      sun(sk, litAz(), R.r(5, 16), R.r(0.4, 0.8));
      const p = at(side * R.r(13, 19), R.r(-2, 8), R.r(6.5, 8.5)),
        r = R.r(1.15, 1.5),
        n = tilt(0.4, 0.3);
      w.props.push(
        prop('broken', p, r, {
          n,
          B: 1.75,
          phase: face(n, [0.66, 0.42, 0.62], norm([-side * 0.75, -0.15, 0.75])),
          spin: 0.0012,
          par: [0, R.pick([0, 0.5, 1]), R.r(0, 0.5), R.r(0.52, 0.7)],
          glow: R.pick([
            [1.0, 0.4, 0.12],
            [0.3, 0.65, 1.1],
            [0.85, 0.6, 0.45],
          ]),
          occ: 0.95,
        }),
      );
      w.rocks = {
        n: 300,
        around: p,
        ar: [r * 1.05, r * 2.9],
        size: [0.012, 0.13],
        hot: 0,
        tint: [0.2, 0.18, 0.165],
      };
      if (R.chance(0.8)) low(rocky(), 12, R.r(44, 56), R.r(8, 13), R.r(-22, 22), 0.0016);
      else globe(any(), R.r(2.5, 4), -side * R.r(20, 30), R.r(-8, 8), R.r(18, 24));
    } else if (kind === 'riven') {
      sun(
        R.pick(['yellow', 'white', 'blue', 'orange']),
        -side * R.r(28, 60),
        R.r(5, 15),
        R.r(0.4, 0.8),
      );
      const p = at(side * R.r(13, 17), R.r(-3, 4), R.r(7.5, 9.5)),
        r = R.r(1.45, 1.8),
        g = R.r(0.27, 0.42),
        n = norm([R.r(-0.7, 0.7), R.r(0.4, 1), R.r(-0.2, 0.2)]);
      w.props.push(
        prop('broken', p, r, {
          n,
          B: 1.32 + g,
          phase: face(n, [0.16, 0, 1], norm(V.m(p, -1))),
          spin: 0.0008,
          par: [g, 1.25, R.r(0.4, 1), 0],
          glow: R.pick([
            [0.42, 0.3, 0.2],
            [0.22, 0.32, 0.42],
            [0.4, 0.22, 0.16],
            [0.26, 0.36, 0.22],
          ]),
          occ: 0.8,
        }),
      );
      w.glows.push({ pos: p, size: ((0.55 * r) / 8) * 2.2, g: 0.3, c: [1.4, 0.45, 0.1], kind: 0 });
      w.rocks = {
        n: 380,
        around: p,
        ar: [r * 1.1, r * 3.2],
        size: [0.016, 0.19],
        hot: 0.7,
        glow: [1.0, 0.28, 0.05],
        tint: [0.13, 0.1, 0.09],
      };
      if (R.chance(0.6))
        globe('barren', R.r(0.35, 0.6), -side * R.r(12, 24), R.r(-6, 10), R.r(8, 12));
    } else if (kind === 'farhole') {
      const d = R.r(24, 30),
        x = side * R.r(11, 17),
        y = R.r(1, 8),
        r = R.r(0.82, 1.05);
      w.hole = {
        pos: at(x, y, d),
        r,
        n: norm([R.r(-0.55, 0.55), 1, R.r(0.18, 0.45)]),
        hot: R.pick([
          [1.0, 0.82, 0.58],
          [0.8, 0.9, 1.15],
        ]),
        cool: R.pick([
          [1.0, 0.28, 0.05],
          [0.95, 0.2, 0.1],
          [0.3, 0.45, 1.1],
        ]),
      };
      sun(R.pick(['white', 'blue']), -side * R.r(70, 110), 14, 0.4);
      Object.assign(sky, { cover: R.r(0.45, 0.75), bright: R.r(0.7, 1.05) });
      /* the disc is tipped toward us by a set amount, wherever in the view the hole landed */
      {
        const h = w.hole,
          v = norm(h.pos),
          k = R.r(0.2, 0.42),
          e = norm(V.s(h.n, V.m(v, V.d(h.n, v))));
        h.n = norm(V.a(V.m(e, Math.sqrt(1 - k * k)), V.m(v, -k)));
      }
      const h = w.hole,
        t = R.pick(['red', 'orange', 'blue', 'yellow']),
        sr = R.r(2.2, 3.2),
        pos = V.a(h.pos, [-side * R.r(12, 15), R.r(-6, 6.5), -R.r(0, 5)]);
      w.suns.push({
        type: t,
        ...SUNS[t],
        pos,
        r: sr,
        dir: norm(pos),
        gain: 1.7,
        close: true,
        near: true,
      });
      const flat = (v) => norm(V.s(v, V.m(h.n, V.d(v, h.n)))),
        E = flat(V.s(h.pos, pos));
      let S = V.x(h.n, E);
      if (S[2] < 0) S = V.m(S, -1);
      w.streams.push({
        far: false,
        p: feed(pos, sr, h.pos, E, S, r * 8.6, r * 4.0, 0.5, sr * 0.3, r * 0.5, 0),
        hot: h.hot,
        cool: SUNS[t].cool,
        flow: 1.2,
        gain: 0.85,
        seed: R(),
      });
      w.streams.push({
        far: false,
        p: feed(pos, sr, h.pos, E, S, r * 9.4, r * 5.0, 0.7, sr * 0.12, r * 0.34, 0),
        hot: h.hot,
        cool: SUNS[t].cool,
        flow: 1.6,
        gain: 0.45,
        seed: R(),
      });
      if (R.chance(0.65))
        low(
          R.pick(['barren', 'ice', 'desert', 'magma']),
          12,
          R.r(46, 60),
          R.r(10, 14),
          R.r(-20, 20),
          0.0012,
        );
      else
        globe(
          R.pick(['barren', 'ice', 'desert']),
          R.r(0.4, 0.8),
          -side * R.r(18, 28),
          -R.r(6, 14),
          R.r(4.5, 6),
        );
    } else if (kind === 'wormhole') {
      sun(sk, -side * R.r(30, 80), R.r(6, 18), R.r(0.35, 0.7));
      const fun = R.chance(0.55),
        d = R.r(8, 12),
        p = at(side * R.r(12, 19), R.r(-3, 7), d),
        r = d * (fun ? R.r(0.24, 0.32) : R.r(0.13, 0.19)),
        n = norm(V.a(V.m(p, -1 / d), [R.r(-0.55, 0.55), R.r(-0.45, 0.45), 0]));
      w.props.push(
        prop('wormhole', p, r, {
          n,
          B: fun ? 1.45 : 2.6,
          par: [fun ? 1 : 0, 0, 0, 0],
          glow: R.pick([
            [0.25, 0.45, 1.3],
            [0.55, 0.25, 1.25],
            [0.15, 0.8, 1.0],
            [1.1, 0.45, 0.2],
          ]),
          seed: R.r(0, 300),
        }),
      );
      Object.assign(sky, { cover: R.r(0.4, 0.8), bright: R.r(0.9, 1.4) });
      if (R.chance(0.5)) globe(any(), R.r(1.6, 2.6), -side * R.r(20, 28), R.r(-10, 4), R.r(9, 12));
      else
        w.rocks = {
          n: 260,
          spread: [20, 7, 70],
          size: [0.04, 0.55],
          hot: 0,
          tint: [0.17, 0.165, 0.17],
        };
    } else if (kind === 'pulsar') {
      const az = side * R.r(11, 17),
        el = R.r(0, 8),
        s = sun('blue', az, el, 0.32, { gain: 6 });
      w.props.push(
        prop('beams', s.pos, 600 * Math.tan((R.r(24, 30) * Math.PI) / 180), {
          far: true,
          n: norm([R.r(-0.6, 0.6), 1, R.r(0.25, 0.6)]),
          B: 1.02,
          spin: R.sign() * R.r(0.28, 0.42),
          phase: R.r(0, 6),
          glow: R.pick([
            [0.3, 0.55, 1.3],
            [0.6, 0.35, 1.3],
            [0.25, 0.9, 1.1],
          ]),
        }),
      );
      Object.assign(sky, { cover: R.r(0.3, 0.6), bright: R.r(0.6, 1.0) });
      globe(
        R.pick(['barren', 'ice', 'magma']),
        R.r(1.0, 1.6),
        -side * R.r(24, 32),
        -R.r(4, 14),
        R.r(5, 7),
      );
    } else if (kind === 'comet') {
      const saz = -side * R.r(22, 34),
        s = sun(R.pick(['white', 'yellow', 'blue']), saz, R.r(8, 17), R.r(0.35, 0.6)),
        d = R.r(7, 10),
        p = at(side * R.r(2, 8) + side * 7, -R.r(0, 7), d),
        away = norm(V.a(V.s(p, V.m(s.dir, d * 1.1)), [side * 1.5, -0.5, 2.2])),
        up = norm(V.x(away, [0, 0, 1])),
        L = d * R.r(1.1, 1.5);
      w.streams.push({
        far: false,
        p: plume(p, 0.02, away, V.m(up, 0.04), L * 1.15, 0.05, 0.34),
        hot: [0.45, 0.75, 1.3],
        cool: [0.12, 0.3, 1.1],
        flow: 2.4,
        gain: 1.3,
        seed: R(),
      });
      for (let i = 0; i < 6; i++)
        w.streams.push({
          far: false,
          p: plume(
            p,
            0.02,
            norm(V.a(away, V.m(up, 0.05 + 0.035 * i))),
            V.m(up, 0.45 + 0.13 * i),
            L * (0.95 - 0.06 * i),
            0.06,
            0.55 + 0.08 * i,
          ),
          hot: [1.05, 0.9, 0.7],
          cool: [0.62, 0.46, 0.32],
          flow: 1.0 - 0.08 * i,
          gain: 0.3,
          seed: R(),
        });
      w.glows.push(
        { pos: p, size: 0.5, g: 0.55, c: [0.45, 0.85, 1.0], kind: 0 },
        { pos: p, size: 0.16, g: 1.6, c: [1, 1, 1], kind: 0 },
      );
      if (R.chance(0.75)) globe(any(), R.r(1.5, 2.4), -side * R.r(24, 32), -R.r(4, 13), R.r(6, 8));
      if (R.chance(0.4))
        w.rocks = {
          n: 200,
          spread: [18, 6, 60],
          size: [0.03, 0.3],
          hot: 0,
          tint: [0.17, 0.17, 0.18],
        };
    } else if (kind === 'newborn') {
      const az = side * R.r(9, 15),
        el = R.r(0, 6),
        s = sun(R.pick(['orange', 'yellow', 'red']), az, el, 0.3, { gain: 0.9 }),
        n = norm([R.r(-0.55, 0.55), 1, R.r(0.2, 0.52)]),
        r = 600 * Math.tan((R.r(26, 34) * Math.PI) / 180);
      w.props.push(
        prop('disc', s.pos, r, {
          far: true,
          n,
          B: 1.0,
          par: [R.r(0.28, 0.42), R.r(0.56, 0.74), 0, 0],
          glow: s.hot,
        }),
      );
      for (const q of [1, -1])
        w.streams.push({
          far: true,
          p: plume(
            s.pos,
            s.r,
            V.m(n, q),
            V.m([1, 0, 0], 0.25 * q),
            r * R.r(0.62, 0.8),
            s.r * 0.35,
            s.r * R.r(1.6, 2.4),
          ),
          hot: [0.75, 0.85, 1.3],
          cool: [0.35, 0.35, 1.1],
          flow: 2.2,
          gain: 0.9,
          seed: R(),
        });
      Object.assign(sky, { cover: R.r(0.45, 0.8), bright: R.r(0.8, 1.2) });
      if (R.chance(0.6))
        w.rocks = {
          n: 300,
          spread: [22, 7, 80],
          size: [0.04, 0.6],
          hot: 0,
          tint: [0.2, 0.15, 0.12],
        };
      else globe('magma', R.r(1.2, 1.8), -side * R.r(24, 32), -R.r(4, 12), R.r(5.5, 7.5));
    } else if (kind === 'remnant') {
      const az = side * R.r(6, 13),
        el = R.r(-2, 6),
        s = sun(R.pick(['blue', 'white']), az, el, 0.16, { gain: 5 }),
        c = R.pick([
          [
            [1.0, 0.16, 0.1],
            [0.06, 0.65, 0.62],
            [1.0, 0.62, 0.25],
          ],
          [
            [0.95, 0.12, 0.32],
            [0.12, 0.42, 1.1],
            [1.0, 0.7, 0.35],
          ],
          [
            [1.05, 0.34, 0.06],
            [0.1, 0.75, 0.4],
            [1.0, 0.85, 0.45],
          ],
          [
            [0.62, 0.18, 1.0],
            [0.08, 0.68, 0.9],
            [1.0, 0.35, 0.55],
          ],
        ]);
      w.props.push(
        prop('shell', s.pos, 600 * Math.tan((R.r(17, 24) * Math.PI) / 180), {
          far: true,
          n: norm([R.r(-1, 1), 1, R.r(-0.5, 0.7)]),
          B: 1.0,
          spin: 0.0006,
          par: [R.chance(0.55) ? R.r(0.6, 1) : R.r(0, 0.3), R.r(0.62, 0.74), R.r(0.34, 0.62), 0],
          cols: c,
        }),
      );
      Object.assign(sky, { cover: R.r(0.1, 0.35), bright: R.r(0.6, 0.9) });
      if (R.chance(0.7))
        globe(
          R.pick(['barren', 'ice', 'desert', 'shrouded']),
          R.r(1.0, 1.7),
          -side * R.r(24, 33),
          -R.r(4, 13),
          R.r(5.5, 7.5),
        );
    } else if (kind === 'cluster') {
      const az = side * R.r(6, 13),
        el = R.r(1, 8);
      sun(sk, -side * R.r(55, 100), R.r(5, 18), R.r(0.4, 0.7));
      w.cluster = { dir: dirAE(az, el), size: R.r(0.06, 0.095) };
      w.stars *= 1.25;
      Object.assign(sky, { cover: R.r(0.1, 0.4), bright: R.r(0.5, 0.9) });
      const p = at(az, el, 400);
      w.glows.push(
        { pos: p, size: 0.95, g: 0.34, c: [1.1, 0.92, 0.72], kind: 0 },
        { pos: p, size: 0.4, g: 0.42, c: [1.1, 0.98, 0.85], kind: 0 },
      );
      const p1 = phi();
      if (R.chance(0.6))
        low(
          rocky(),
          12,
          R.r(46, 60),
          R.r(7, 12),
          Math.abs(p1) > 120 ? 0 : p1 * (p1 * side > 40 ? -1 : 1),
          0.0018,
        );
      else globe(any(), R.r(1.6, 2.4), -side * R.r(22, 30), -R.r(2, 12), R.r(6.5, 8.5));
    } else if (kind === 'battle') {
      sun(sk, litAz(), R.r(6, 18), R.r(0.4, 0.8));
      const d = R.r(9, 14),
        p = at(side * R.r(13, 19), R.r(2, 9), d),
        r = d * Math.sin((R.r(8, 11.5) * Math.PI) / 180),
        n = tilt(0.18, 0.12);
      w.props.push(
        prop('battle', p, r, {
          n,
          B: 1.02,
          phase: face(n, [0.6, 0.53, 0.6], norm([-side * 0.55, 0.35, 0.75])),
          occ: 1,
        }),
      );
      low(
        R.pick(['jungle', 'jungle', 'ocean', 'desert', 'ice', 'jovian']),
        12,
        R.r(42, 56),
        R.r(8, 13),
        R.r(-24, 24),
        0.0014,
      );
    } else if (kind === 'starbase') {
      sun(sk, litAz(), R.r(6, 18), R.r(0.35, 0.7));
      const dock = R.chance(0.42),
        d = R.r(4.6, 6.6),
        p = at(side * R.r(10, 16), R.r(-1, 5), d),
        r = d * (dock ? R.r(0.17, 0.22) : R.r(0.19, 0.25)),
        n = norm([R.r(-0.22, 0.22), 1, dock ? R.r(-0.18, 0.14) : R.r(0.22, 0.46)]);
      w.props.push(
        prop(dock ? 'dock' : 'ringbase', p, r, {
          n,
          B: dock ? 1.05 : 1.12,
          phase: R.r(0, 6),
          spin: R.sign() * (dock ? 0.006 : 0.01),
          occ: 0,
          seed: R.r(0, 50),
        }),
      );
      if (!dock) {
        /* always there, but in most of these places it is shut until someone taps the station */
        const open = R.chance(0.4),
          q = at(-side * R.r(14, 22), R.r(4, 10), 30);
        w.props.push(
          prop('wormhole', q, 30 * R.r(0.15, 0.21), {
            n: norm(V.a(V.m(q, -1 / 30), [R.r(-0.4, 0.4), R.r(-0.3, 0.3), 0])),
            B: 1.45,
            par: [1, 0, 0, 0],
            glow: [0.28, 0.42, 1.3],
            seed: R.r(0, 300),
            shut: !open,
          }),
        );
        if (open) w.desc2 = 'starbase beside a wormhole';
      }
      if (R.chance(0.7)) low(any(), 12, R.r(42, 54), R.r(10, 15), R.r(-22, 22), 0.0014);
      else
        /* behind the station when there is a wormhole to see on the other side */
        globe(any(), R.r(3, 4.5), (dock ? -side : side) * R.r(24, 30), -R.r(2, 10), R.r(14, 18));
    } else if (kind === 'gate') {
      sun(sk, litAz(), R.r(6, 18), R.r(0.35, 0.7));
      const d = R.r(5, 7.5),
        p = at(side * R.r(11, 16), R.r(-2, 5), d),
        r = d * R.r(0.18, 0.25),
        way = R.sign(),
        lean = R.r(0.25, 0.75),
        tip = R.r(-0.25, 0.25);
      /* how it turns in space and what it dials are worked out from these: see the space gate in engine.js */
      w.props.push(prop('gate', p, r, { B: 1.28, dial: { way, lean, tip, seed: w.seed } }));
      /* the light of its surface, which is not there until someone dials */
      w.glows.push({
        pos: p,
        size: (r / d) * 2.6,
        g: 0.16,
        c: [0.3, 0.62, 1.2],
        kind: 0,
        of: 'gate',
      });
      if (R.chance(0.7)) low(rocky(), 12, R.r(42, 55), R.r(10, 14), R.r(-22, 22), 0.0014);
      else globe(any(), R.r(1.8, 2.8), -side * R.r(22, 30), R.r(-8, 6), R.r(9, 12));
    } else if (kind === 'city') {
      sun(sk, litAz(), R.r(7, 18), R.r(0.35, 0.7));
      const d = R.r(4.8, 6.5),
        p = at(side * R.r(10, 15), -R.r(1, 5), d),
        r = d * R.r(0.26, 0.33),
        n = norm([R.r(-0.16, 0.16), 1, R.r(0.24, 0.46)]);
      w.props.push(
        prop('city', p, r, {
          light: norm([(w.suns[0].dir[0] < 0 ? -1 : 1) * 0.85, R.r(0.34, 0.5), R.r(0.12, 0.34)]),
          n,
          B: 1.1,
          phase: R.r(0, 6),
          spin: R.sign() * 0.003,
          glow: [0.2, 0.6, 1.1],
        }),
      );
      low(
        R.pick(['ocean', 'ocean', 'ice', 'jungle']),
        12,
        R.r(40, 50),
        R.r(13, 17),
        R.r(-20, 20),
        0.0014,
      );
    } else if (kind === 'halo') {
      sun(R.pick(['yellow', 'white', 'yellow', 'blue']), litAz(), R.r(8, 19), R.r(0.4, 0.8));
      const d = R.r(22, 30),
        p = at(side * R.r(11, 16), R.r(-2, 4), d),
        r = d * R.r(0.27, 0.4),
        v = V.m(p, 1 / d),
        k = R.r(0.34, 0.68),
        e = norm(V.x(v, norm([R.r(0.3, 1), R.r(-0.8, 0.8), 0]))),
        n = V.a(V.m(e, Math.sqrt(1 - k * k)), V.m(v, -k));
      w.props.push(
        prop('halo', p, r, {
          n,
          B: 1.03,
          spin: R.sign() * 0.003,
          par: [R.r(0.085, 0.15), 0, 0, 0],
          seed: R.r(-9, 9),
        }),
      );
      if (R.chance(0.75))
        globe(
          any(),
          d * R.r(0.1, 0.17),
          side * R.r(7, 15) * (R.chance(0.5) ? 1 : -1.8),
          R.r(-6, 8),
          d * R.r(1.5, 2.1),
        );
    } else if (kind === 'dyson') {
      const az = side * R.r(13, 19),
        el = R.r(-2, 6),
        a = R.r(12, 16),
        k = R.r(0.34, 0.46),
        s = sun(R.pick(['yellow', 'orange', 'white', 'red']), az, el, a * k, {
          gain: 1.5,
          close: true,
        });
      w.props.push(
        prop('dyson', s.pos, s.r / k, {
          far: true,
          n: tilt(0.5, 0.4),
          B: 1.0,
          spin: R.sign() * 0.002,
          par: [R.r(0.4, 0.62), k, 0, 0],
          glow: s.hot,
          seed: R.r(0, 90),
        }),
      );
      const b = globe(
        R.pick(['barren', 'desert', 'magma', 'city']),
        R.r(0.5, 0.9),
        -side * R.r(12, 24),
        -R.r(2, 12),
        R.r(4, 5.5),
      );
      w.amb = [0.03, 0.027, 0.026];
    } else if (kind === 'hive') {
      sun(sk, litAz(), R.r(6, 18), R.r(0.35, 0.7));
      const d = R.r(6, 9),
        p = at(side * R.r(12, 17), R.r(-1, 7), d),
        r = d * R.r(0.24, 0.33),
        n = norm([R.r(-0.55, 0.55), 1, R.r(0.15, 0.6)]);
      w.props.push(
        prop('hive', p, r, {
          n,
          B: 0.9,
          phase: R.r(0, 6),
          spin: R.sign() * 0.006,
          occ: 0.5,
          seed: R.r(0, 60),
        }),
      );
      w.glows.push({ pos: p, size: (r / d) * 2.2, g: 0.07, c: [0.2, 1.1, 0.4], kind: 0 });
      if (R.chance(0.35)) {
        const q = at(-side * R.r(8, 20), R.r(5, 13), 40);
        w.props.push(
          prop('hive', q, 40 * R.r(0.05, 0.09), {
            n: norm([R.r(-0.5, 0.5), 1, R.r(0.1, 0.6)]),
            B: 0.9,
            phase: R.r(0, 6),
            spin: 0.004,
            occ: 0.5,
            seed: R.r(0, 60),
          }),
        );
      }
      Object.assign(sky, { cover: R.r(0.4, 0.8), bright: R.r(0.8, 1.2) });
      if (R.chance(0.65))
        low(
          R.pick(['ocean', 'jungle', 'city', 'desert', 'barren']),
          12,
          R.r(42, 55),
          R.r(10, 14),
          R.r(-22, 22),
          0.0014,
        );
      else
        w.rocks = {
          n: 220,
          spread: [20, 7, 70],
          size: [0.03, 0.35],
          hot: 0,
          tint: [0.15, 0.16, 0.155],
        };
    } else if (kind === 'monolith') {
      const s = sun('white', side * R.r(9, 13), R.r(12, 17), R.r(0.3, 0.45)),
        p = at(-side * R.r(11, 14), -R.r(0, 2), 5.5),
        n = norm([R.r(-0.06, 0.06), 1, R.r(-0.05, 0.05)]);
      w.props.push(
        prop('monolith', p, R.r(0.72, 0.92), {
          n,
          B: 1.12,
          phase: face(n, [0, 0, 1], norm([-side * 0.55, 0, 0.8])),
          spin: 0.001,
        }),
      );
      const b = globe('jovian', R.r(5, 6.5), -side * R.r(25, 29), -R.r(1, 5), R.r(15, 17));
      if (R.chance(0.4)) ring(R, b);
      /* the moons line up, naturally */
      for (let i = 0; i < 2; i++)
        globe(
          ['ice', 'magma'][i],
          0.42 - 0.1 * i,
          side * (11 + R.r(-0.5, 0.5)),
          -6 + 7.5 * i,
          9 + 3 * i,
        );
    }
  }
  function distantGalaxies(w, seed, force) {
    if (w.heroes && !force) return w.heroes;
    const R = rng(seed ^ 0x3c6ef372),
      out = [];
    if (
      !force &&
      (['inside', 'galaxy', 'cluster', 'remnant', 'halo'].includes(w.kind) ||
        !R.chance(w.kind === 'nebula' ? 0.2 : 0.38))
    )
      return out;
    const n = R.chance(0.2) ? R.pick([2, 2, 3]) : 1,
      names = Object.keys(GALS),
      tot = names.reduce((s, k) => s + GALS[k][0], 0);
    const near = n > 1 && R.chance(0.5);
    for (let i = 0; i < n; i++) {
      let t = R() * tot,
        k = names[0];
      for (const q of names) {
        t -= GALS[q][0];
        if (t <= 0) {
          k = q;
          break;
        }
      }
      if (force && GALS[force] && !i) k = force;
      const size = i
        ? out.length
          ? out[0].size * R.r(0.3, 0.65)
          : 0.08
        : Math.exp(R.r(Math.log(0.085), Math.log(0.22)));
      let dir = null;
      for (let j = 0; j < 24 && !dir; j++) {
        const o = near && out.length ? out[0] : null,
          az = o ? Math.atan2(o.dir[0], -o.dir[2]) + R.r(-1, 1) * o.size * 1.9 : R.r(-0.52, 0.52),
          el = o ? Math.asin(o.dir[1]) + R.r(-1, 1) * o.size * 1.6 : R.r(-0.24, 0.28),
          d = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
        const clear = (p, r, pad) => {
          const L = Math.hypot(...p);
          return (
            Math.acos(Math.min(1, Math.max(-1, V.d(d, p) / L))) >
            Math.asin(Math.min(1, r / L)) + pad
          );
        };
        if (
          w.bodies.every((b) => clear(b.pos, b.r * (b.ring ? b.ring.out * 0.8 : 1), size * 0.55)) &&
          w.suns.every((s) => clear(s.pos, s.r, s.close ? 0.42 : 0.12 + size * 0.4)) &&
          (!w.hole || clear(w.hole.pos, w.hole.r * 5, size * 0.5)) &&
          w.props.every((p) =>
            clear(
              p.pos,
              Math.min(p.r * Math.min(p.B, 1.3), Math.hypot(...p.pos) * 0.9),
              size * 0.4,
            ),
          ) &&
          out.every((g) => Math.acos(Math.min(1, V.d(d, g.dir))) > (g.size + size) * 0.55)
        )
          dir = d;
      }
      if (!dir) continue;
      const f = GALS[k][1](R),
        c = f.ct !== undefined ? f.ct : R.r(0.16, 1);
      /* normal = part along the line of sight (c) + the rest at any roll angle */
      const h = norm(V.x(dir, [0, 1, 0])),
        u = V.x(h, dir),
        q = R.r(0, 6.2832),
        s = Math.sqrt(1 - c * c),
        N = norm(V.a(V.m(dir, -c), V.a(V.m(h, Math.cos(q) * s), V.m(u, Math.sin(q) * s))));
      out.push({
        type: k,
        dir,
        size,
        n: N,
        lum: R.r(0.55, 0.95) * (i ? 0.75 : 1),
        a: f.a,
        b: [...f.b, R.r(-40, 40)],
      });
    }
    return out;
  }

  /* ---- set pieces ---- a prop is drawn by the program of the same name in objects.js. r is its size in the world, B how
   far beyond that it reaches, n its axis, occ how much of it can hide a sun */
  const prop = (id, pos, r, o) =>
    Object.assign(
      {
        id,
        pos,
        r,
        B: 1.1,
        n: [0, 1, 0],
        phase: 0,
        spin: 0,
        par: [0, 0, 0, 0],
        glow: [1, 1, 1],
        occ: 0,
        far: false,
        light: null,
      },
      o || {},
    );
  /* the turn about n that brings the object-space direction q round to face the world direction to */
  function face(n, q, to) {
    n = norm(n);
    const e = norm([n[1], -n[0], 0]),
      f = V.x(n, e);
    let best = -9,
      ph = 0;
    for (let i = 0; i < 180; i++) {
      const a = (i / 180) * 6.28319,
        c = Math.cos(a),
        s = Math.sin(a),
        X = V.a(V.m(e, c), V.m(f, s)),
        Z = V.a(V.m(e, -s), V.m(f, c));
      const d = V.d(V.a(V.a(V.m(X, q[0]), V.m(n, q[1])), V.m(Z, q[2])), to);
      if (d > best) {
        best = d;
        ph = a;
      }
    }
    return ph;
  }
  /* in orbit: the globe fills the view on one side and its limb passes gap degrees from the axis. phi 0 is underneath, 90 to the right.
   It turns so that the ground comes toward us */
  function orbit(b, A, gap, phi, spin) {
    const g = Math.PI / 180,
      a = (A + gap) * g,
      p = phi * g,
      d = [Math.sin(a) * Math.sin(p), -Math.sin(a) * Math.cos(p), -Math.cos(a)],
      D = b.r / Math.sin(A * g);
    b.pos = V.m(d, D);
    b.near = 1;
    b.ring = null;
    let n = norm(V.x(d, [0, 0, -1]));
    if (V.x(n, V.m(d, -1))[2] < 0) n = V.m(n, -1);
    b.n = n;
    b.spin = spin;
    b.tilt = [0, 0];
    return b;
  }
  const dirAE = (az, el) => {
    const g = Math.PI / 180;
    return [
      Math.sin(az * g) * Math.cos(el * g),
      Math.sin(el * g),
      -Math.cos(az * g) * Math.cos(el * g),
    ];
  };

  function generate(seed, force) {
    const R = rng(seed);
    let kind = force;
    if (!kind) {
      let t = R() * KINDS.reduce((s, k) => s + k[2], 0);
      for (const k of KINDS) {
        t -= k[2];
        if (t <= 0) {
          kind = k[0];
          break;
        }
      }
      kind = kind || 'planet';
    }
    const side = R.sign(),
      sk = R.pick(['blue', 'white', 'yellow', 'yellow', 'orange', 'red']);
    const w = {
      seed,
      kind,
      kindName: KINDS.find((k) => k[0] === kind)[1],
      suns: [],
      bodies: [],
      rocks: null,
      volume: null,
      props: [],
      glows: [],
      cluster: null,
      trueLight: false,
      hole: null,
      name: '',
      region: '',
      streams: [],
      flares: [],
      bolt: null,
      stars: R.r(0.75, 1.25),
      key: R.r(0.72, 1.12),
    };
    const rocky = () =>
        R.pick([
          'ocean',
          'ocean',
          'jungle',
          'desert',
          'magma',
          'ice',
          'toxic',
          'city',
          'barren',
          'shrouded',
        ]),
      any = () =>
        R.pick([
          'ocean',
          'jungle',
          'desert',
          'magma',
          'ice',
          'toxic',
          'city',
          'jovian',
          'iceGiant',
          'shrouded',
        ]);
    /* sun direction as azimuth/elevation from the view axis; az beyond ~42 degrees is off screen */
    const sun = (type, az, el, ang, o) => {
      const D = 600,
        e = (el * Math.PI) / 180,
        z = (az * Math.PI) / 180;
      const d = [Math.sin(z) * Math.cos(e), Math.sin(e), -Math.cos(z) * Math.cos(e)];
      const s = Object.assign(
        {
          type,
          ...SUNS[type],
          pos: d.map((x) => x * D),
          r: D * Math.tan((ang * Math.PI) / 180),
          dir: d,
          gain: 7,
          close: false,
        },
        o || {},
      );
      w.suns.push(s);
      return s;
    };
    const cols = L(R.pick(NEB));
    const sky = {
      c: R.chance(0.5) ? cols : [cols[1], cols[0], cols[2]],
      cover: R.r(0.15, 0.5),
      scale: R.r(1.1, 1.9),
      bright: R.r(0.7, 1.3),
      band: norm(rdir(R)),
      bandAmt: R.r(0.5, 1.3),
      seed: [R.r(-50, 50), R.r(-50, 50), R.r(-50, 50)],
      gal: null,
      gain: 1,
    };
    w.sky = sky;
    w.amb = [0.02, 0.024, 0.034];
    const moon = (p, k) => {
      const r = p.r * R.r(0.1, 0.26);
      const a = R.r(0, 6.28),
        d = p.r * R.r(1.9, 3.1);
      let x = p.pos[0] + Math.cos(a) * d,
        y = p.pos[1] + Math.sin(a) * d * 0.55,
        z = p.pos[2] + R.r(-1.5, 2) * p.r;
      const lat = Math.hypot(x, y),
        mn = r * 1.6 + Math.abs(z) * 0.05;
      if (lat < mn) {
        x *= mn / (lat || 1);
        y *= mn / (lat || 1);
      }
      return world(R, k || R.pick(['barren', 'barren', 'ice', 'magma', 'desert']), r, [
        x,
        y,
        Math.min(z, -1.2),
      ]);
    };
    const litAz = () => -side * R.r(18, 38);
    if (kind === 'planet') {
      sun(sk, R.chance(0.55) ? litAz() : -side * R.r(60, 115), R.r(2, 17), R.r(0.5, 1.1));
      const r = R.r(1.5, 2.3);
      const p = world(
        R,
        rocky(),
        r,
        place(R, r, R.r(4.2, 6), side, R.r(0.06, 0.2), R.r(-0.42, 0.32)),
      );
      if (R.chance(0.16) && !p.gas) ring(R, p);
      w.bodies.push(p);
      const n = R.pick([0, 1, 1, 2]);
      for (let i = 0; i < n; i++) w.bodies.push(moon(p));
    } else if (kind === 'ringed') {
      sun(sk, R.chance(0.4) ? litAz() : -side * R.r(50, 95), R.r(6, 20), R.r(0.4, 0.9));
      const r = R.r(1.5, 2.1);
      const p = ring(
        R,
        world(
          R,
          R.pick(['jovian', 'jovian', 'iceGiant', 'shrouded']),
          r,
          place(R, r, R.r(6.5, 8.5), side, R.r(0.1, 0.2), R.r(-0.35, 0.3)),
        ),
      );
      w.bodies.push(p, moon(p));
      if (R.chance(0.5)) w.bodies.push(moon(p));
    } else if (kind === 'twins') {
      sun(sk, -side * R.r(45, 100), R.r(5, 22), R.r(0.5, 0.9));
      const r = R.r(1.3, 1.8);
      const p = world(
        R,
        any(),
        r,
        place(R, r, R.r(4, 5.2), side, R.r(0.08, 0.18), R.r(-0.4, -0.05)),
      );
      const r2 = R.r(1.5, 2.6);
      const q = world(
        R,
        any(),
        r2,
        place(R, r2, R.r(11, 16), -side, R.r(0.14, 0.26), R.r(0.1, 0.5)),
      );
      if (q.gas && R.chance(0.5)) ring(R, q);
      w.bodies.push(p, q);
      if (R.chance(0.5)) w.bodies.push(moon(p));
    } else if (kind === 'sun') {
      sun(
        R.pick(['yellow', 'orange', 'red', 'blue', 'red']),
        side * R.r(22, 29),
        R.r(-8, 8),
        R.r(12, 18),
        { gain: 1.7, close: true },
      );
      const r = R.r(0.35, 0.6);
      w.bodies.push(
        world(
          R,
          R.pick(['magma', 'barren', 'desert']),
          r,
          place(R, r, R.r(3.2, 4.4), -side, R.r(0.18, 0.34), R.r(-0.4, 0.4)),
        ),
      );
      sky.bright *= 0.7;
      w.amb = [0.03, 0.026, 0.03];
    } else if (kind === 'binary') {
      const e = R.r(4, 14),
        z = -side * R.r(20, 30);
      sun(R.pick(['blue', 'white']), z, e, R.r(0.9, 1.4), { gain: 5 });
      sun(R.pick(['red', 'orange']), z + side * R.r(7, 12), e - R.r(3, 8), R.r(2.4, 4.2), {
        gain: 2.6,
      });
      const r = R.r(1.3, 2);
      w.bodies.push(
        world(
          R,
          R.pick(['desert', 'desert', 'ocean', 'ice', 'jungle']),
          r,
          place(R, r, R.r(4, 5.5), side, R.r(0.08, 0.18), R.r(-0.45, 0.1)),
        ),
      );
      if (R.chance(0.6)) w.bodies.push(moon(w.bodies[0]));
    } else if (kind === 'nebula') {
      Object.assign(sky, { cover: R.r(0.72, 0.95), bright: R.r(1.7, 2.3), scale: R.r(0.9, 1.4) });
      const back = R.chance(0.45);
      /* half the time the world stands just off the star, so its shadow cuts through the lit gas */
      if (back) {
        const el = R.r(1, 8),
          d = 9,
          a = R.r(6.5, 10),
          az = side * (a + R.r(2, 6)),
          q = R.r(0, 6.28),
          g = a * R.r(0.96, 1.18);
        sun(sk, az + Math.cos(q) * g, el + Math.sin(q) * g, R.r(0.35, 0.6), { gain: 5 });
        const K = Math.PI / 180;
        w.bodies.push(
          world(
            R,
            R.pick(['ocean', 'jungle', 'desert', 'toxic', 'shrouded', 'ice', 'jovian', 'barren']),
            d * Math.sin(a * K),
            [
              Math.sin(az * K) * Math.cos(el * K) * d,
              Math.sin(el * K) * d,
              -Math.cos(az * K) * Math.cos(el * K) * d,
            ],
          ),
        );
        w.trueLight = true;
      } else sun(sk, -side * R.r(24, 36), R.r(5, 16), R.r(0.25, 0.5), { gain: 5 });
      if (!back && R.chance(0.7)) {
        const r = R.r(0.7, 1.1);
        w.bodies.push(
          world(R, any(), r, place(R, r, R.r(5, 7), side, R.r(0.22, 0.36), R.r(-0.5, 0.1))),
        );
      }
      w.amb = [0.05, 0.05, 0.07];
    } else if (kind === 'inside') {
      Object.assign(sky, { cover: R.r(0.7, 0.95), bright: R.r(0.55, 0.8) });
      sun(
        R.pick(['blue', 'white', 'yellow', 'orange']),
        -side * R.r(12, 30),
        R.r(2, 14),
        R.r(0.5, 0.9),
        { gain: 5 },
      );
      w.volume = {
        c: sky.c,
        den: R.r(0.5, 0.75),
        cov: R.r(0.22, 0.42),
        off: [R.r(0, 900), R.r(0, 900), R.r(0, 900)],
      };
      w.stars *= 0.8;
      w.amb = [0.06, 0.05, 0.08];
    } else if (kind === 'belt') {
      sun(sk, R.chance(0.65) ? litAz() : -side * R.r(50, 80), R.r(3, 15), R.r(0.5, 1));
      w.rocks = {
        n: 420,
        spread: [26, 8.5, 95],
        size: [0.06, 1.05],
        hot: 0,
        tint: R.pick([
          [0.2, 0.17, 0.145],
          [0.15, 0.155, 0.17],
          [0.23, 0.15, 0.105],
        ]),
      };
      const r = R.r(1.8, 2.8);
      const p = world(R, any(), r, place(R, r, R.r(9, 13), side, R.r(0.14, 0.26), R.r(-0.1, 0.45)));
      if (p.gas && R.chance(0.6)) ring(R, p);
      w.bodies.push(p);
    } else if (kind === 'hole') {
      const d = R.r(11, 14),
        x = side * R.r(3.4, 4.8);
      w.hole = {
        pos: [x, R.r(-0.8, 1.6), -d],
        r: R.r(0.62, 0.8),
        n: norm([R.r(-0.45, 0.45), 1, R.r(0.1, 0.3)]),
        hot: R.pick([
          [1.0, 0.82, 0.58],
          [0.8, 0.9, 1.15],
        ]),
        cool: R.pick([
          [1.0, 0.28, 0.05],
          [0.95, 0.2, 0.1],
          [0.3, 0.45, 1.1],
        ]),
      };
      sun(R.pick(['white', 'blue']), -side * R.r(70, 110), 14, 0.4);
      Object.assign(sky, { cover: R.r(0.5, 0.75), bright: R.r(0.7, 1.0) });
      if (R.chance(0.6)) {
        const r = R.r(0.5, 0.8);
        w.bodies.push(
          world(
            R,
            R.pick(['barren', 'ice', 'desert']),
            r,
            place(R, r, R.r(4, 5), -side, R.r(0.24, 0.36), R.r(-0.6, -0.2)),
          ),
        );
      }
    } else if (kind === 'shatter') {
      sun(
        R.pick(['orange', 'red', 'yellow', 'blue']),
        -side * R.r(22, 60),
        R.r(3, 14),
        R.r(0.5, 1),
      );
      const r = R.r(1.6, 2.1);
      const p = world(
        R,
        'magma',
        r,
        place(R, r, R.r(5.5, 7), side, R.r(0.1, 0.18), R.r(-0.3, 0.25)),
      );
      p.sea = R.r(-0.08, 0.06);
      p.bump = 2.4;
      w.bodies.push(p);
      w.rocks = {
        n: 360,
        around: p.pos,
        ar: [r * 1.25, r * 3.6],
        size: [0.025, 0.24],
        hot: 0.9,
        glow: p.glow,
        tint: [0.1, 0.082, 0.075],
      };
    } else if (DESC[kind]) {
      special(kind, { R, w, sky, side, sk, sun, moon, rocky, any, litAz });
      /* nothing solid may touch a planet or sit across the flight path. Positions are changed in place, so debris and glows follow */
      for (let k = 0; k < 6; k++)
        for (const p of w.props) {
          if (p.far || p.id === 'halo' || p.id === 'wormhole') continue;
          const q = p.pos,
            rr = p.r * Math.min(p.B, 1);
          for (const b of w.bodies) {
            const o = V.s(q, b.pos),
              d = Math.hypot(...o),
              m = b.r + rr * 1.12;
            if (d < m) for (let i = 0; i < 3; i++) q[i] = b.pos[i] + (o[i] / d) * m;
          }
          const l = Math.hypot(q[0], q[1]),
            m = rr * 1.1;
          if (l < m) {
            q[0] *= m / l;
            q[1] *= m / l;
          }
        }
    } else {
      sun(sk, side * R.r(60, 110), R.r(8, 22), R.r(0.4, 0.8));
      const a = (-side * R.r(9, 20) * Math.PI) / 180,
        e = (R.r(3, 14) * Math.PI) / 180;
      const g = norm([Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)]);
      const n = norm([R.r(-0.6, 0.6), R.r(0.4, 0.9), R.r(0.7, 1.2)]);
      sky.gal = { dir: g, size: R.r(0.62, 0.85), n };
      sky.cover = R.r(0.05, 0.25);
      sky.bandAmt = 0.15;
      const r = R.r(1.4, 2.0);
      const p = world(
        R,
        R.pick(['ice', 'ocean', 'barren', 'desert', 'jungle']),
        r,
        place(R, r, R.r(4, 5.2), side, R.r(0.12, 0.22), R.r(-0.7, -0.35)),
      );
      w.bodies.push(p);
      if (R.chance(0.6)) w.bodies.push(moon(p));
    }
    /* extras draw from their own stream of numbers, so adding one never reshuffles the scene itself */
    const X = rng(seed ^ 0x5bd1e995);
    if (kind === 'binary' && X.chance(0.72)) {
      /* the big cool star spills onto the small hot one */
      const b = w.suns[0],
        a = w.suns[1];
      a.r *= 1.25;
      b.r *= 0.72;
      const e = norm(V.s(b.pos, a.pos)),
        up = norm(V.x(e, b.dir)),
        S = norm(V.a(V.m(up, 0.42 * X.sign()), V.m(b.dir, -0.9)));
      const E = norm(V.s(e, V.m(S, V.d(e, S))));
      const Ld = Math.hypot(...V.s(b.pos, a.pos)),
        r0 = Math.min(Ld * 0.3, b.r * 4.2);
      w.streams.push({
        far: true,
        p: feed(a.pos, a.r, b.pos, E, S, r0, b.r * 1.15, 1.7, a.r * 0.3, b.r * 0.42, 0.5),
        hot: b.hot,
        cool: a.cool,
        flow: 1,
        gain: 1.5,
        seed: X(),
      });
      w.desc2 = 'star feeding its companion';
    } else if (kind === 'sun' && X.chance(0.6)) {
      const s = w.suns[0],
        c = s.dir,
        l = norm(V.s([0, 0, -1], V.m(c, -c[2]))),
        u = V.x(l, c),
        r = s.r,
        at = (a, f) => norm(V.a(V.a(V.m(l, Math.cos(a)), V.m(u, Math.sin(a))), V.m(c, -f)));
      const a0 = X.r(-0.5, 0.5),
        sg = X.sign(),
        infall = X.chance(0.45),
        dir = at(a0, 0.12),
        bend = norm(V.a(V.m(u, sg), V.m(c, -0.25)));
      w.streams.push({
        far: true,
        p: plume(s.pos, r, dir, bend, r * X.r(2.6, 3.4), r * 0.1, r * X.r(0.24, 0.34)),
        hot: s.hot,
        cool: s.cool,
        flow: infall ? -1.2 : 1,
        gain: 1.25,
        seed: X(),
      });
      const a1 = a0 + sg * X.r(0.75, 1.05);
      w.streams.push({
        far: true,
        p: arch(s.pos, r, at(a1 - 0.16, 0.1), at(a1 + 0.17, 0.1), X.r(0.42, 0.7), r * 0.055),
        hot: s.hot,
        cool: s.cool,
        flow: 0.8,
        gain: 1.5,
        seed: X(),
      });
      w.desc2 = infall ? 'gas falling into a star' : 'star throwing off gas';
    } else if (kind === 'hole' && X.chance(0.6)) {
      /* a companion star being pulled apart; the stream lands on the near side of the disc */
      const h = w.hole,
        t = X.pick(['red', 'orange', 'blue']),
        r = X.r(1.0, 1.4),
        pos = V.a(h.pos, [-side * X.r(6, 7), X.r(3.1, 3.9), -X.r(0.5, 2.5)]);
      const s = { type: t, ...SUNS[t], pos, r, dir: norm(pos), gain: 1.7, close: true, near: true };
      w.suns.push(s);
      const flat = (v) => norm(V.s(v, V.m(h.n, V.d(v, h.n)))),
        E = flat(V.s(h.pos, pos));
      let S = V.x(h.n, E);
      if (S[2] < 0) S = V.m(S, -1);
      w.streams.push({
        far: false,
        p: feed(pos, r, h.pos, E, S, h.r * 6.0, h.r * 4.4, 0.25, r * 0.26, h.r * 0.36, 0),
        hot: h.hot,
        cool: s.cool,
        flow: 1.3,
        gain: 1.0,
        seed: X(),
      });
      w.desc2 = 'black hole feeding on a star';
    }
    /* solar flares: about a third of close stars, so roughly one stop in forty. One or two active sites near the
    limb; each erupts as nested loops that climb and fade, plus a strand thrown clear. */
    if (kind === 'sun' && X.chance(0.34)) {
      const s = w.suns[0],
        c = s.dir,
        l = norm(V.s([0, 0, -1], V.m(c, -c[2]))),
        u = V.x(l, c),
        r = s.r,
        at = (a, f) => norm(V.a(V.a(V.m(l, Math.cos(a)), V.m(u, Math.sin(a))), V.m(c, -f)));
      const sites = X.chance(0.35) ? 2 : 1,
        g = X.sign();
      for (let k = 0; k < sites; k++) {
        const a = k ? -g * X.r(0.7, 1.15) : g * X.r(0.35, 0.95),
          f = X.r(0.12, 0.34),
          t0 = X.r(2.5, 4.5) + k * X.r(3, 5),
          fl = {
            site: V.a(s.pos, V.m(at(a, f), r * 0.985)),
            r,
            star: [...s.pos, r],
            t0,
            every: X.r(15, 22),
            hot: s.hot,
            power: X.r(0.75, 1.15),
          };
        w.flares.push(fl);
        for (let i = 0; i < 4; i++) {
          const wd = (0.1 + 0.058 * i) * X.r(0.8, 1.25),
            tl = X.r(-0.2, 0.2),
            a1 = a + X.r(-0.06, 0.06);
          w.streams.push({
            far: true,
            fl,
            delay: i * 0.32,
            up: 1,
            p: arch(
              s.pos,
              r,
              at(a1 - wd, f + tl),
              at(a1 + wd, f - tl),
              (0.1 + 0.085 * i) * X.r(0.7, 1.35),
              r * (0.0085 + 0.0022 * i),
            ),
            hot: s.hot,
            cool: s.cool,
            flow: 1.6,
            gain: 1.75 - 0.2 * i,
            seed: X(),
          });
        }
        w.streams.push({
          far: true,
          fl,
          delay: 0.5,
          up: 2.3,
          p: arch(s.pos, r, at(a - 0.26, f), at(a + 0.28, f), 0.36, r * 0.034),
          hot: s.hot,
          cool: s.cool,
          flow: 1.2,
          gain: 0.85,
          seed: X(),
        });
      }
      w.desc2 = w.desc2 ? w.desc2 + ', flaring' : s.name + ', flaring';
    }
    /* lightning: inside nebulas, and in worlds that are mostly cloud */
    const BC = [
      [0.62, 0.74, 1.25],
      [0.78, 0.62, 1.25],
      [1.0, 0.92, 1.15],
      [0.55, 1.05, 1.15],
    ];
    if ((kind === 'nebula' && X.chance(0.6)) || (kind === 'inside' && X.chance(0.65)))
      w.bolt = { c: X.pick(BC), seed: X.r(0, 999) | 0, p: X.r(2.6, 3.8) };
    for (const b of w.bodies)
      if (['jovian', 'shrouded', 'toxic', 'iceGiant'].includes(b.type) && X.chance(0.5))
        b.bolt = { c: X.pick(BC), seed: X.r(0, 999) | 0, p: X.r(2.2, 3.4) };
    w.bodies = w.bodies.slice(0, 3);
    w.bodies.sort((a, b) => b.r - a.r);
    w.bodies.forEach((b, i) => (b.slot = i));
    const main = w.bodies[0];
    w.desc =
      w.hole && kind === 'hole'
        ? 'black hole'
        : kind === 'sun'
          ? w.suns[0].name
          : kind === 'nebula'
            ? 'nebula vista'
            : kind === 'inside'
              ? 'inside a nebula'
              : kind === 'galaxy'
                ? 'galaxy rise'
                : kind === 'belt'
                  ? 'asteroid belt'
                  : kind === 'shatter'
                    ? 'shattered world'
                    : DESC[kind]
                      ? DESC[kind] + (/ a$| of a$/.test(DESC[kind]) ? ' ' + main.label : '')
                      : (main.ring ? 'ringed ' : '') +
                        main.label +
                        (kind === 'binary' ? ', binary suns' : '');
    if (w.desc2) w.desc = w.desc2;
    if (w.bolt) w.desc += ', electrical storm';
    else if (main && main.bolt && !w.hole && (!DESC[kind] || kind === 'cloudtops'))
      w.desc += ', storms';
    w.desc = w.desc.replace(/\ba (?=[aeiou])/g, 'an ');
    Object.assign(w, placeName(X, w));
    /* ribbon vertices: position+width, tangent+distance along (in widths), side+alpha+heat */
    for (const s of w.streams) {
      const P = s.p,
        D = new Float32Array(P.length * 22);
      let u = 0;
      for (let i = 0; i < P.length; i++) {
        const a = P[Math.max(0, i - 1)],
          b = P[Math.min(P.length - 1, i + 1)],
          t = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        if (i) u += Math.hypot(P[i][0] - a[0], P[i][1] - a[1], P[i][2] - a[2]) / P[i][3];
        for (let k = 0; k < 2; k++)
          D.set(
            [
              P[i][0],
              P[i][1],
              P[i][2],
              P[i][3],
              t[0],
              t[1],
              t[2],
              u,
              k * 2 - 1,
              P[i][5] === undefined ? 1 : P[i][4],
              P[i][5] || 0,
            ],
            (i * 2 + k) * 11,
          );
      }
      s.data = D;
      s.n = P.length * 2;
    }
    /* stars as directions, biased toward the band */
    const n = 2600,
      S = new Float32Array(n * 8);
    const B = sky.band;
    for (let i = 0; i < n; i++) {
      let d = rdir(R);
      /* a globular cluster is just stars that agree on where to be */
      if (w.cluster && i < n * 0.62) {
        const c = w.cluster,
          q = rdir(R),
          k = (c.size * Math.pow(R(), 1.5)) / (1 - 0.72 * R());
        d = norm(V.a(c.dir, V.m(q, Math.min(k, c.size * 5))));
      } else if (R() < 0.38 * sky.bandAmt) {
        const k = (d[0] * B[0] + d[1] * B[1] + d[2] * B[2]) * 0.86;
        d = norm(d.map((x, j) => x - B[j] * k));
      }
      const m = Math.pow(R(), 7),
        t = R(),
        c =
          t < 0.24
            ? [0.62, 0.76, 1.2]
            : t < 0.62
              ? [0.95, 0.97, 1.05]
              : t < 0.84
                ? [1.12, 0.92, 0.68]
                : [1.2, 0.62, 0.38];
      S.set([d[0], d[1], d[2], 0.055 + 1.0 * m, c[0], c[1], c[2], R()], i * 8);
    }
    w.gals = distantGalaxies(w, seed);
    /* how much gas there is to catch light shafts: full inside or beside a nebula, a little in a cloudy sky, none in clear space.
       A Dyson shell always has them: they come out of its openings, and the engine draws them its own way */
    w.rays =
      w.kind === 'dyson'
        ? 1
        : w.kind === 'nebula'
          ? 1
          : w.volume
            ? 0.8
            : Math.max(0, Math.min(1, (w.sky.cover * Math.min(1.3, w.sky.bright) - 0.3) / 0.4)) *
              0.85;
    w.starData = S;
    w.starCount = n;
    if (w.rocks) {
      const k = w.rocks,
        D = new Float32Array(k.n * 12);
      for (let i = 0; i < k.n; i++) {
        let p,
          s = k.size[0] + (k.size[1] - k.size[0]) * Math.pow(R(), 4);
        if (k.around) {
          const d = rdir(R),
            q = k.ar[0] + (k.ar[1] - k.ar[0]) * Math.pow(R(), 1.6);
          p = [k.around[0] + d[0] * q, k.around[1] + d[1] * q * 0.62, k.around[2] + d[2] * q];
          s *= 1.25 - (0.7 * (q - k.ar[0])) / (k.ar[1] - k.ar[0]);
        } else
          p = [
            R.r(-1, 1) * k.spread[0],
            ((R() + R() + R() - 1.5) / 1.5) * k.spread[1] - 1.0,
            -1.5 - Math.pow(R(), 1.25) * k.spread[2],
          ];
        if (k.plane) {
          const q = k.plane;
          p[1] = -(q.n[0] * p[0] + q.n[2] * p[2] + q.h) / q.n[1] + (R() + R() - 1) * k.spread[1];
        }
        const lat = Math.hypot(p[0], p[1]),
          mn = k.plane ? s * 1.5 + 0.12 : s * 1.5 + 0.55;
        if (lat < mn) {
          const f = mn / (lat || 0.01);
          p[0] *= f;
          p[1] *= f;
        }
        const v = R.r(0.65, 1.3),
          ax = rdir(R);
        D.set(
          [
            p[0],
            p[1],
            p[2],
            s,
            ax[0],
            ax[1],
            ax[2],
            R.r(-0.28, 0.28),
            k.tint[0] * v,
            k.tint[1] * v,
            k.tint[2] * v,
            R(),
          ],
          i * 12,
        );
      }
      k.data = D;
    }
    return w;
  }
  window.WORLDGEN = { distantGalaxies, GALS, generate, rng, KINDS };
})();
