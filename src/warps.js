/* The warp catalogue. Each entry is one fragment function plus an optional trail layer.
   flight says how a jump may vary: 'both' can twist and change speed, 'speed' only changes speed.
   Add an effect by adding an object: the engine compiles, schedules and lists it by itself.
   p is centred on the vanishing point with y in [-1,1]; age is seconds since full warp.
   calm is its form with flashing reduced: the speed it is held to (1 is normal) and its brightness. Then it never twists.
   calmEnter, if there is one, is what chance then picks the way in from, for a way in that flashes too much with this warp.
   spin is which way the tunnel itself turns; the vortex transition and any corkscrew turn with it.
   Direction: we fly forward, so everything must grow outward. In depth terms (z ~ 1/r) that is z*k+uT;
   in log-radius terms (lr) it is lr*k-uT. */
(function () {
  const PRE =
    WARP_SHADERS.HEAD +
    `
uniform vec2 uRes,uFocus,uTw;uniform float uT,uAge,uHue,uSeed,uHand,uDim;uniform sampler3D uNoise;out vec4 o;
float N(vec3 p){return texture(uNoise,p).r;}
float F(vec3 p){vec4 a=texture(uNoise,p),b=texture(uNoise,p*2.07+.37);return a.r*.6+b.g*.28+texture(uNoise,p*4.3+.11).a*.12;}
vec3 hue(float h){return clamp(abs(fract(h+vec3(0.,.667,.333))*6.-3.)-1.,0.,1.);}
vec3 shift(vec3 c,float a){vec3 k=vec3(.57735);float s=sin(a),q=cos(a);return max(c*q+cross(k,c)*s+k*dot(k,c)*(1.-q),0.);}
mat2 rot(float a){float s=sin(a),c=cos(a);return mat2(c,s,-s,c);}
/* A tunnel wall wound by k per unit of depth and rolling at w. Whatever rushes past turns the same way as the roll, and
   uHand is that way: 1 clockwise on screen, -1 the other. The streaks use the same rule, see twist and roll below */
mat2 wind(float z,float k,float w){return rot(uHand*(uT*w-z*k));}
`;
  const POST = `
void main(){vec2 p=((gl_FragCoord.xy/uRes)*2.-1.)*vec2(uRes.x/uRes.y,1.)-uFocus;
 /* corkscrew: turn by angle against log radius, so straight streaks become spirals. x twist, y roll. The eye stays
    still, so while the twist builds up nothing turns backwards */
 if(uTw!=vec2(0.))p=rot(uTw.x*log(length(p)*4.+1.)+uTw.y)*p;vec3 c=max(shift(warp(p),uHue),0.);float l=max(c.r,max(c.g,c.b));o=vec4(c*l/(l+.20)*.92*uDim,1.);}
`;
  /* twist and roll wind the streaks like the wall behind them: twist is the wall's k times the R of its z = R/(r + e) */
  const T = (mode, n, speed, len, width, gain, extra) =>
    Object.assign(
      { mode, n, speed, len, width, gain, split: 0, twist: 0, roll: 0, inner: 0.1 },
      extra || {},
    );

  /* Event stream's route: a course laid out in space and flown at one speed. Returns where the tube's centre is at each
     depth ahead, measured from the way we are facing, plus the distance flown and how far we lean into the bend.
     The course starts straight where the jump begins (age 0), and bend eases it straight again for the way out */
  const WAY = { n: 28, z: 0.4, k: 1.175, light: 25 };
  function ride(t, age, seed, bend) {
    const V = 5.5,
      s0 = t * V,
      from = s0 - Math.max(0, age) * V + 3;
    const at = (s) => {
      const e = Math.min(1, Math.max(0, (s - from) / 18)),
        w = e * e * (3 - 2 * e) * bend;
      return [
        w * (3.0 * Math.sin(s * 0.19 + seed) + 0.9 * Math.sin(s * 0.43 + seed * 1.7)),
        w * (2.3 * Math.sin(s * 0.155 + seed * 2.3) + 0.8 * Math.sin(s * 0.37 + 1)),
      ];
    };
    const o = at(s0),
      a = at(s0 - 0.5),
      b = at(s0 + 0.5),
      way = new Float32Array(WAY.n * 2);
    for (let i = 0, z = WAY.z; i < WAY.n; i++, z *= WAY.k) {
      const c = at(s0 + z);
      way[i * 2] = c[0] - o[0] - (b[0] - a[0]) * z;
      way[i * 2 + 1] = c[1] - o[1] - (b[1] - a[1]) * z;
    }
    const lean = (a[0] + b[0] - 2 * o[0]) * 4 * 2.4;
    return { uWay: way, uRun: [s0, -Math.max(-0.5, Math.min(0.5, lean))] };
  }

  const LIST = [
    {
      id: 'starlines',
      flight: 'both',
      name: 'Starlines',
      after: 'The Next Generation, Voyager',
      hue: 0.12,
      trail: T(0, 620, 0.3, 0.34, 0.004, 2.0, { inner: 0.2 }),
      tint: [0.75, 0.88, 1],
      calm: [1, 1],
      enter: ['snap', 'snap', 'prism'],
      exit: ['snap', 'shock'],
      src: `vec3 warp(vec2 p){float r=length(p);vec2 d=p/max(r,1e-3);float lr=log(r+.02);
  float a=pow(N(vec3(d*2.6,lr*.22-uT*.10)),5.)*2.2;float b=pow(texture(uNoise,vec3(d*7.,lr*.3-uT*.18)).g,6.)*1.6;
  vec3 c=vec3(.004,.008,.02)+vec3(.05,.11,.26)*a*smoothstep(.02,.8,r)+vec3(.16,.13,.20)*b*smoothstep(.1,1.,r);
  return c+vec3(.10,.17,.34)*exp(-r*5.)*.3;}`,
    },

    {
      id: 'horizon',
      flight: 'speed',
      name: 'White horizon',
      after: 'Discovery',
      credit: {
        what: 'White horizon warp: adapted from warp-drive by ckorhonen (MIT licence)',
        url: 'https://github.com/ckorhonen/warp-drive',
      },
      hue: 0.2,
      focus: [0, 0.2],
      trail: T(1, 1700, 0.5, 0.13, 0.0036, 2.7, { split: 0.055, inner: 0.08 }),
      tint: [0.6, 0.88, 1],
      calm: [0.85, 1],
      enter: ['fold', 'fold', 'snap'],
      exit: ['fold', 'shock'],
      src: `vec3 warp(vec2 p){float sd=p.y<0.?-1.:1.;vec2 c=p+vec2(0.,.06*sd);float r=length(c);vec2 d=c/max(r,1e-3);float D=abs(p.y);float lr=log(r+.02);
  float fog=N(vec3(d*.8,lr*.30-uT*.30)),ve=texture(uNoise,vec3(d*2.4,lr*.34-uT*.62)).g,du=texture(uNoise,vec3(d*8.,lr*.5-uT*1.0)).g;
  vec3 top=mix(vec3(.022,.20,.46),vec3(.004,.085,.27),smoothstep(-1.5,1.6,p.x));vec3 deep=vec3(.004,.022,.055);
  vec3 g=mix(top,deep,sd<0.?smoothstep(.04,.8,D):smoothstep(.25,1.5,D));
  float v=(fog-.5)*1.7+(ve-.5)*1.5+(du-.5)*.8;g*=max(1.+v*1.5*smoothstep(.06,.3,D),.08);
  g+=vec3(.0,.10,.42)*pow(clamp(ve+.45*(fog-.3),0.,1.),6.)*2.4*smoothstep(.1,.25,D);
  float y=p.y+.016*sin(p.x*2.6+uT*1.1)+.009*sin(p.x*6.7-uT*1.9)+(N(vec3(p.x*.22,uT*.07,.3))-.5)*.13;
  float n1=N(vec3(p.x*.30-uT*.10,.7,uT*.05)),n2=texture(uNoise,vec3(p.x*.55+uT*.12,y*1.6,uT*.09)).g;
  float w=.018+.050*n1*n1;float core=exp(-pow(abs(y)/w,2.4));float halo=exp(-abs(y+.02*(n2-.5))*(10.+9.*n2));
  g=mix(g,g*.35,exp(-pow(abs(y)*13.-1.3,2.))*.5);
  return g+vec3(.80,.97,1.)*core*2.6+vec3(.02,.26,1.)*halo*(.35+1.5*n2*n2)*1.1;}`,
    },

    {
      id: 'prism',
      flight: 'both',
      name: 'Prism',
      after: 'The Motion Picture',
      hue: 0.5,
      trail: T(3, 520, 0.42, 0.5, 0.006, 1.25, { inner: 0.1 }),
      tint: [1, 0.92, 0.85],
      calm: [1, 1],
      enter: ['prism'],
      exit: ['prism', 'snap'],
      src: `vec3 warp(vec2 p){float r=length(p);vec2 d=p/max(r,1e-3);float lr=log(r+.015);vec3 c=vec3(0.);
  float w=N(vec3(d*.5,uT*.07))*2.;for(int i=0;i<6;i++){float f=float(i)/6.;float s=texture(uNoise,vec3(d*(1.5+w*.10),lr*.30-uT*.34+f*.13)).r;float s2=texture(uNoise,vec3(d*5.5,lr*.22-uT*.5+f*.07)).g;
   float v=pow(clamp(s*1.05+s2*.42-.18,0.,1.2),6.);c+=(.5+.5*cos(TAU*(f*.9+vec3(0.,.33,.67))))*v*1.1;}
  float cl=dot(c,vec3(.33));c=max(mix(vec3(cl),c,1.55),0.);c*=smoothstep(.0,.7,r)*(.40+.45*r);float ring=pow(.5+.5*sin(lr*7.-uT*4.2+N(vec3(d*.8,uT*.1))*7.),8.);
  c+=hue(lr*.35-uT*.21)*ring*.30*smoothstep(.05,.7,r);return c*1.25+vec3(1.,.95,.88)*(exp(-r*16.)*1.4+exp(-r*4.)*.08);}`,
    },

    {
      id: 'spectrum',
      flight: 'both',
      name: 'Spectrum',
      after: 'light through a prism',
      hue: 0,
      trail: T(3, 320, 0.3, 0.8, 0.003, 1.0, { inner: 0.15 }),
      tint: [0.86, 0.9, 1],
      calm: [1, 1],
      enter: ['prism'],
      exit: ['prism', 'dissolve'],
      src: `float p7(float a){float b=a*a;return b*b*b*a;}
  vec3 warp(vec2 p){float r=length(p),lr=log(r+.03);vec2 d=p/max(r,1e-3),n=vec2(-d.y,d.x);vec4 s=fract(uSeed*vec4(.618,.377,1.13,.83));
  float x=uT-uSeed-2.4,y=clamp(x,0.,9.4),v=lr-uT*1.3,fan=mix(.17,.32,s.y),k=d.x+d.y;
  /* the middling streaks are the light trails of the prism smear in FS_MIX, lane for lane, so the way in runs on into the warp.
     Red, green and blue are read one after the other along the streak: where they overlap it is white, and its ends fan out.
     The noise repeats, so opposite each other, close to straight up, down and sideways, the same streak would show twice.
     k moves the two apart, slowly */
  float st=smoothstep(.27,.73,texture(uNoise,vec3(d*3.6,.31)).a),w=texture(uNoise,vec3(d*4.18+.3,v*.18+.2+fan*.18+k*.35)).a*.62-.08;vec3 m,b;
  for(int i=0;i<3;i++)m[i]=p7(clamp(texture(uNoise,vec3(d*2.2,(v+fan*float(i))*.30+.2+y*k*.025)).g*.75+w,0.,1.3));
  /* wide soft ones, near us: their colours lie side by side as well */
  vec3 q=vec3(d*.9+s.xz,lr*.15-uT*.16);b.r=texture(uNoise,q-vec3(n*.09,0.)).r;b.b=texture(uNoise,q+vec3(n*.09,fan*.6)).r;b.g=.5*(b.r+b.b)+.03;
  b*=1.25;b*=b;b*=b;b*=b;b=max(mix(vec3(dot(b,vec3(.33))),b,1.7),0.);b/=1.+.9*max(b.r,max(b.g,b.b));
  /* and hair-thin ones, far off and slower */
  float f=texture(uNoise,vec3(d*7.+s.yw,lr*.13-uT*.10)).g*1.2;f*=f;f*=f*f*f*f;
  vec3 h=.5+.5*cos(TAU*(vec3(0.,.33,.67)+r*.7+st*.35-1.5-x*.08));
  vec3 c=(m*mix(.92,1.2,s.w)+b*mix(.25,1.1,s.x)+f*.6)*mix(vec3(1.),h*(.25+1.5*st)*1.4,.62)*(.82+.22*cos(TAU*(vec3(0.,.33,.67)+s.w)));
  c=c*mat3(1.,.06,.15, .06,.93,.05, .01,.12,1.);
  /* the eye takes most of its light from green. Levelling that out lets a streak change colour as it passes without flashing */
  c*=mix(1.,dot(c,vec3(.33))/(dot(c,vec3(.21,.72,.07))+1e-4),.3)*smoothstep(.02,.5,r)*(.62+.35*r);
  float l=max(c.r,max(c.g,c.b));c=mix(c,vec3(l),.6*smoothstep(1.2,3.6,l));
  return c+vec3(.74,.82,1.)*(exp(-r*19.)*1.6+exp(-r*4.5)*.10);}`,
    },

    {
      id: 'ribbons',
      flight: 'both',
      name: 'Pastel ribbons',
      after: 'The Wrath of Khan era films',
      hue: 0.15,
      trail: T(2, 230, 0.3, 0.75, 0.02, 0.95, { inner: 0.2 }),
      tint: [0.9, 0.9, 1],
      calm: [1, 1],
      enter: ['prism', 'snap'],
      exit: ['prism', 'dissolve'],
      src: `vec3 warp(vec2 p){float r=length(p);vec2 d=p/max(r,1e-3);float lr=log(r+.03);float a=N(vec3(d*1.1,lr*.14-uT*.09)),b=texture(uNoise,vec3(d*2.1,lr*.12-uT*.13)).g;
  vec3 c=vec3(.004,.005,.014);float m=smoothstep(.05,.9,r);c+=vec3(.55,.08,.14)*pow(a,7.)*3.2*m;c+=vec3(.05,.12,.55)*pow(1.-a,6.)*2.0*m;c+=vec3(.5,.52,.6)*pow(b,9.)*2.2*m;
  return c+vec3(.3,.3,.5)*exp(-r*7.)*.4;}`,
    },

    {
      id: 'kelvin',
      spin: 1,
      flight: 'both',
      name: 'Contrail tunnel',
      after: 'Star Trek Into Darkness',
      hue: 0.22,
      trail: T(5, 700, 1.25, 0.22, 0.004, 1.8, { twist: 0.144, roll: 0.12, inner: 0.06 }),
      tint: [0.6, 0.82, 1],
      calm: [0.5, 1],
      enter: ['snap', 'tunnel'],
      exit: ['snap', 'tunnel'],
      src: `vec3 warp(vec2 p){float r=length(p);float z=.32/(r+.03);vec2 d=wind(z,.45,.12)*(p/max(r,1e-3));
  float a=N(vec3(d*1.2,z*.35+uT*.75)),b=texture(uNoise,vec3(d*4.2,z*.16+uT*.95)).g,c0=texture(uNoise,vec3(d*11.,z*.08+uT*.8)).g;
  float f=pow(clamp(a*.75+b*.48-.12,0.,1.2),3.4),h=pow(clamp(b*.5+c0*.62,0.,1.2),7.);float m=smoothstep(.02,.35,r);
  vec3 c=vec3(.003,.020,.08)*(.4+a)+vec3(.02,.20,.85)*f*1.15*m+vec3(.50,.80,1.)*h*1.9*m;
  c*=.45+.75*smoothstep(0.,1.2,r);return c+vec3(.70,.88,1.)*(exp(-r*11.)*2.0+exp(-r*3.4)*.18);}`,
    },

    {
      id: 'cloudrush',
      flight: 'speed',
      vmin: 1.3,
      name: 'Cloud rush',
      after: 'Star Trek (2009)',
      hue: 0.1,
      focus: [-0.34, -0.08],
      trail: T(5, 170, 3.2, 0.9, 0.004, 0.6, { inner: 0.1 }),
      tint: [0.72, 0.9, 1],
      calm: [0.5, 1],
      enter: ['snap', 'snap', 'tunnel'],
      exit: ['snap', 'tunnel'],
      /* pale fog torn into rays. The speed comes from stretch and rate together: rays run almost the full radius,
    puffs cross the frame in about half a second, and one side burns out to white while the other stays deep blue */
      src: `vec3 warp(vec2 p){float r=length(p);vec2 d=p/max(r,1e-3);float lr=log(r+.06);
  vec3 w=texture(uNoise,vec3(d*.8,lr*.21-uT*.78)).rga-.5;vec2 e=d+w.xy*.035*smoothstep(0.,.5,r);
  float a=N(vec3(e*.75,lr*.085-uT*.62)),b=texture(uNoise,vec3(e*1.35,lr*.098-uT*.85)).r,c0=texture(uNoise,vec3(e*3.4,lr*.072-uT*.62)).g,c1=texture(uNoise,vec3(e*8.,lr*.058-uT*.50)).a;
  /* rate and k scale together: same speed on screen, but slow enough per frame that 60fps does not strobe */
  float puff=N(vec3(d*1.25,lr*0.55-uT*1.50)),wisp=texture(uNoise,vec3(e*2.1,lr*0.9-uT*2.00)).r;
  /* the lit side leans toward open frame and drifts slowly */
  float la=.18+.30*sin(uT*.17+uSeed);float side=dot(d,vec2(cos(la),sin(la)));float lit=smoothstep(-.75,.95,side*(.45+.55*smoothstep(0.,.9,r))+(a-.5)*1.1+(b-.5)*.5);
  float ray=(b-.5)*.95+(c0-.5)*.55+(c1-.5)*.24;float v=clamp(lit*.60+.20+ray*.72+(puff-.5)*0.95+(wisp-.5)*0.7*smoothstep(.1,.7,r),0.,1.2);
  vec3 c=mix(vec3(.012,.040,.105),vec3(.045,.125,.235),smoothstep(.0,.36,v));c=mix(c,vec3(.150,.270,.320),smoothstep(.24,.66,v));c=mix(c,vec3(.58,.72,.76),smoothstep(.50,1.12,v));
  /* the veil: a haze that lifts the shadows and hides the join between rays */
  c=mix(c,vec3(.17,.27,.335),.24+.20*smoothstep(.3,.7,puff));
  /* thin bright filaments, sharper where the light is */
  c+=vec3(.45,.60,.66)*pow(clamp(c0*.7+c1*.55-.06,0.,1.),6.)*(.25+.9*lit)*smoothstep(.08,.6,r);
  return c*1.12+vec3(.62,.80,.88)*(exp(-r*5.5)*.75+exp(-r*2.)*.16);}`,
    },

    {
      id: 'bowshock',
      flight: 'both',
      name: 'Bow shock',
      after: 'Star Trek Beyond',
      hue: 0.18,
      trail: T(0, 650, 0.5, 0.1, 0.0036, 1.5, { inner: 0.2 }),
      tint: [0.65, 0.9, 1],
      calm: [1, 1],
      enter: ['shock'],
      exit: ['shock', 'snap'],
      src: `vec3 warp(vec2 p){float r=length(p);float an=atan(p.y,p.x);vec2 d=p/max(r,1e-3);vec3 c=vec3(.003,.006,.014);
  for(int i=0;i<6;i++){float f=fract(float(i)/6.+uT*.11);float R=.10+pow(f,1.7)*2.1;float wob=(N(vec3(d*.55,float(i)*.37+uT*.10))-.5)*.17*R;float x=(r-R-wob);float k=smoothstep(0.,.16,f)*smoothstep(1.,.65,f);
   float w=.006+.02*R;vec3 e=vec3(exp(-pow((x-.012*R)/w,2.)),exp(-pow(x/w,2.)),exp(-pow((x+.014*R)/w,2.)));
   float br=pow(N(vec3(d*1.4,float(i)*.21-uT*.16)),2.4)*3.4;c+=e*vec3(.42,.72,1.)*k*br*.75;
   c+=vec3(.03,.12,.26)*exp(-max(-x,0.)*5./R)*step(x,0.)*k*br*.22;
   float st=pow(texture(uNoise,vec3(d*6.,x*.8/R+float(i)*.13)).g,5.);c+=vec3(.25,.5,.75)*st*exp(-abs(x)*4./R)*k*.7;}
  float lens=pow(F(vec3(p*.45/(.3+r),uT*.07)),3.);c+=vec3(.05,.22,.30)*lens*smoothstep(.1,.7,r)*1.1;return c+vec3(.5,.8,1.)*exp(-r*16.)*1.4;}`,
    },

    {
      id: 'slipstream',
      spin: -1,
      flight: 'speed',
      name: 'Slipstream',
      after: 'Voyager, Prodigy',
      hue: 0.25,
      trail: T(5, 260, 0.8, 0.4, 0.005, 0.8, { twist: 0.118, roll: 0.16 }),
      tint: [0.5, 0.95, 1],
      calm: [0.4, 1],
      enter: ['vortex', 'tunnel'],
      exit: ['tunnel', 'vortex'],
      src: `vec3 warp(vec2 p){float r0=length(p);vec2 b=vec2(sin(uT*.6+.5/(r0+.2)),cos(uT*.47+.4/(r0+.2)))*.13;p-=b*smoothstep(1.4,0.,r0);float r=length(p);float z=.42/(r+.04);vec2 d=wind(z,.28,.16)*(p/max(r,1e-3));
  vec3 q=vec3(d*.55,z*.30+uT*.42);float w=N(q*1.4+.3)-.5;float a=F(q+w*.22);float rg=1.-abs(a*2.-1.)*1.6;rg=pow(clamp(rg,0.,1.),5.);
  float fi=pow(texture(uNoise,vec3(d*3.3,z*.12+uT*.55)+w*.1).g,4.);vec3 c=mix(vec3(.003,.03,.10),vec3(.01,.30,.52),smoothstep(.3,.75,a));
  c*=.6;c+=vec3(.06,.62,.90)*rg*.8+vec3(.35,.85,1.)*fi*.75*smoothstep(.45,.7,a);c*=smoothstep(2.6,.4,z*.35)*(.35+.8*smoothstep(0.,1.1,r));
  return c+vec3(.65,.95,1.)*(exp(-r*10.)*1.8+exp(-r*3.2)*.16);}`,
    },

    {
      id: 'transwarp',
      name: 'Transwarp conduit',
      after: 'The Borg',
      hue: 0.1,
      trail: T(4, 420, 1.1, 0.3, 0.004, 1.1),
      tint: [0.35, 1, 0.45],
      calm: [0.3, 1],
      enter: ['vortex', 'tunnel'],
      exit: ['tunnel', 'dissolve'],
      src: `vec3 warp(vec2 p){float r=length(p);float an=atan(p.y,p.x);vec2 d=p/max(r,1e-3);float z=.40/(r+.025);float s=z*2.2+uT*3.4;float i=floor(s),f=s-i;
  float seg=an/TAU*24.+i*.5;float sf=abs(fract(seg)-.5);float id=floor(seg);float h=N(vec3(id*.131,i*.077,.4)),h2=texture(uNoise,vec3(id*.071,i*.113,.8)).g;
  float px=.004/(r*r+.01);float rib=smoothstep(.16+px,.02,f)+smoothstep(.93-px,1.,f);float spar=smoothstep(.40,.49,sf)*.6;float lit=smoothstep(.55,.72,h);
  float gas=F(vec3(d*.7,z*.25+uT*.5));float fade=smoothstep(.0,.42,r);vec3 c=vec3(.002,.022,.006)*(.4+gas*2.);
  c+=vec3(.05,.55,.14)*rib*(.25+h2*1.1)*fade;c+=vec3(.03,.30,.08)*spar*fade*h2;c+=vec3(.32,1.,.36)*lit*pow(1.-abs(f-.5)*1.7,2.)*(1.-sf*1.6)*.55*fade;
  c+=vec3(.06,.6,.16)*pow(gas,5.)*1.5;return c+vec3(.62,1.,.62)*(exp(-r*10.)*1.8+exp(-r*3.4)*.14);}`,
    },

    {
      id: 'stormfront',
      spin: 1,
      flight: 'both',
      name: 'Storm conduit',
      after: 'Voyager, transwarp and subspace corridors',
      hue: 0.75,
      trail: T(0, 200, 0.34, 0.26, 0.0028, 0.7, { twist: 0.09, roll: 0.07, inner: 0.25 }),
      tint: [0.55, 0.72, 1],
      calm: [0.5, 1],
      enter: ['vortex', 'vortex', 'tunnel'],
      exit: ['vortex', 'tunnel'],
      /* cloud walls at five radii, near ones first. Strikes sit inside the cloud: they light it from behind,
    so dense cloud glows, and they are fixed to it, so they rush past with it. */
      src: `float hh(float n){return fract(sin(n*12.9898+4.1)*43758.5453);}
 vec3 warp(vec2 p){p+=.07*vec2(sin(uT*.6),cos(uT*.47))*exp(-length(p)*1.6);float r=length(p);vec2 d=p/max(r,1e-3);vec3 c=vec3(0.);float T=1.;float px=uT*.30;
  vec4 st[3];for(int k=0;k<3;k++){float fk=float(k),P=1.9+.5*fk,x=uT/P+fk*.41,n=floor(x),s=(x-n)*P-.12;float h=hh(n+fk*37.+floor(uSeed)),e=clamp(s/.05,0.,1.)*exp(-max(s-.05,0.)*3.6);float s2=s-.36;e+=step(.45,h)*.6*clamp(s2/.05,0.,1.)*exp(-max(s2-.05,0.)*4.);
    float an=h*TAU*3.;st[k]=vec4(cos(an),sin(an),.16+.30*hh(n*1.7+fk*11.)+.30*((n-fk*.41)*P),e*step(.12,hh(n*3.1+fk*5.)));}
  for(int i=0;i<5;i++){float fi=float(i),R=.62-.085*fi;float z=R/(r+.05);float s=z*.30+px;vec2 e=wind(z,.16,.07)*rot(fi*1.3)*d;vec3 q=vec3(e*(.40-.03*fi),s*1.05+fi*.27);
    vec3 w=texture(uNoise,q*.9+.2).rga-.5;vec3 qw=q+w*vec3(.26,.26,.20);float n=texture(uNoise,qw).r*.62+texture(uNoise,qw*2.1+.37).g*.30+texture(uNoise,qw*4.6+.11).a*.13*smoothstep(4.,1.,z);
    float far=smoothstep(4.6,1.2,z);float a=smoothstep(.49,.68,n)*far;
    float up=texture(uNoise,qw+vec3(-e*.06,.04)).r*.62+texture(uNoise,qw*2.1+.37+vec3(-e*.06,.04)).g*.30+.065;float sh=clamp(.30+(n-up)*3.4,0.,1.);
    vec3 col=mix(vec3(.004,.008,.030),vec3(.055,.10,.27),sh)+vec3(.20,.29,.55)*pow(sh,3.)*.5;col+=vec3(.16,.24,.52)*exp(-r*2.6)*.6;
    for(int k=0;k<3;k++){float I=st[k].w;if(I>.004){vec2 da=e-st[k].xy;float ds=s-st[k].z;float q2=dot(da,da)*.9+ds*ds*26.;float g=exp(-q2*1.5);if(g>.004){
      vec3 v=vec3(e*.36,s*1.5+st[k].x)+w*.20;float vn=texture(uNoise,v).r,v2=texture(uNoise,v*2.3+.4).r;float vein=smoothstep(.016,.0,abs(vn-.5))+.3*smoothstep(.07,.0,abs(vn-.5))+.45*smoothstep(.022,.0,abs(v2-.5))*smoothstep(.12,.0,abs(vn-.5));
      vec3 b=vec3(.60,.72,1.25)*I;col+=b*g*(.08+2.6*n*n*n)*2.0;c+=T*b*vein*exp(-q2*2.6)*(1.-a*.55)*1.7*far;}}}
    c+=T*a*col*(.85+.25*fi*.4);T*=1.-a*.88;}
  return c+T*vec3(.010,.018,.06)+vec3(.50,.66,1.)*(exp(-r*9.)*1.0+exp(-r*3.2)*.16);}`,
    },

    {
      id: 'hyperspace',
      spin: 1,
      flight: 'both',
      name: 'Hyperspace',
      after: 'Star Wars',
      hue: 0.1,
      trail: T(5, 520, 1.5, 0.35, 0.005, 1.5, { twist: 0.126, roll: 0.35, inner: 0.05 }),
      tint: [0.72, 0.86, 1],
      calm: [0.45, 1],
      enter: ['snap', 'tunnel'],
      exit: ['snap'],
      src: `vec3 warp(vec2 p){float r=length(p);float z=.30/(r+.035);vec2 d=wind(z,.42,.35)*(p/max(r,1e-3));
  float a=N(vec3(d*.62,z*.55+uT*.85)),b=texture(uNoise,vec3(d*1.7,z*.42+uT*1.15)).g,c0=texture(uNoise,vec3(d*4.6,z*.22+uT*1.3)).g;
  float m=clamp(a*.62+b*.42+c0*.20-.12,0.,1.);float hi=smoothstep(.56,.84,m),md=smoothstep(.38,.68,m);
  vec3 c=mix(vec3(.004,.018,.085),vec3(.03,.17,.62),md);c=mix(c,vec3(.52,.74,1.),hi*hi);c*=.30+.80*smoothstep(0.,1.3,r);
  float line=exp(-uAge*2.4);c=mix(c,vec3(.6,.8,1.)*pow(texture(uNoise,vec3(p/max(r,1e-3)*9.,.2)).g,5.)*6.,line);
  return c+vec3(.82,.92,1.)*(exp(-r*12.)*2.2+exp(-r*4.)*.20);}`,
    },

    {
      id: 'plaid',
      flight: 'speed',
      name: 'Ludicrous plaid',
      after: 'Spaceballs',
      hue: 0,
      trail: T(3, 420, 2.0, 0.5, 0.005, 1.0, { inner: 0.05 }),
      tint: [1, 0.9, 0.75],
      calm: [0.85, 1],
      enter: ['prism', 'snap'],
      exit: ['snap', 'dissolve'],
      src: `vec3 st(float x,float w){x=fract(x);vec3 c=vec3(.42,.012,.018);
   #define B(a,b,k) c=mix(c,k,smoothstep(a-w,a+w,x)*smoothstep(b+w,b-w,x))
   B(.06,.30,vec3(.010,.055,.19));B(.36,.44,vec3(.008,.14,.045));B(.165,.195,vec3(.95,.62,.05));B(.62,.645,vec3(.95,.92,.85));B(.70,.725,vec3(.95,.92,.85));B(.80,.94,vec3(.008,.14,.045));B(.862,.878,vec3(.95,.62,.05));return c;}
  vec3 warp(vec2 p){float r=length(p);float an=atan(p.y,p.x)+.10*sin(uT*.6);float z=.62/(r+.02);float px=2./uRes.y;
  float k=smoothstep(.5,2.1,uAge);/* log depth makes the map conformal: the checks stay square all the way down the tunnel */
  float u=an/TAU*6.,v=-log(r+.004)*6./TAU+uT*.62;float wu=6./(TAU*max(r,.004))*px,wv=wu;
  vec3 a=st(u,wu),b=st(v,wv);float tf=30.;float tw=fract((u-v)*tf);float tww=(wu+wv)*tf;float t=mix(smoothstep(.5-tww,.5+tww,abs(tw*2.-1.)),.5,smoothstep(.2,.6,tww));
  vec3 c=mix(a,b,mix(.5,t,.8))*1.15;c*=smoothstep(.0,.5,r)*(.8+.45*r);c*=.72+.5*N(vec3(cos(an)*.6,sin(an)*.6,z*.3+uT*.6));
  vec3 s=hue(texture(uNoise,vec3(p/max(r,1e-3)*2.2,.3)).r*3.)*pow(texture(uNoise,vec3(p/max(r,1e-3)*8.,z*.08+uT*.9)).g,5.)*3.6*smoothstep(0.,.5,r);
  c=mix(s,c,k);return c+vec3(1.,.93,.82)*(exp(-r*13.)*1.8+exp(-r*4.)*.12);}`,
    },

    {
      id: 'gelpod',
      spin: -1,
      name: 'Gel transit',
      after: 'Galaxy Quest',
      hue: 0.35,
      trail: T(6, 200, 0.7, 0.3, 0.006, 0.8, { twist: 0.324, roll: 0.5 }),
      tint: [1, 0.6, 0.9],
      calm: [0.4, 1],
      enter: ['vortex', 'dissolve'],
      exit: ['vortex', 'dissolve'],
      src: `vec3 warp(vec2 p){float r=length(p);vec2 w=vec2(N(vec3(p*.35,uT*.12)),N(vec3(p*.35+.5,uT*.12)))-.5;p+=w*.55*smoothstep(0.,.6,r);r=length(p);float z=.36/(r+.05);vec2 d=wind(z,.9,.5)*(p/max(r,1e-3));
  float a=F(vec3(d*.5,z*.28+uT*.34));float b=texture(uNoise,vec3(d*1.3,z*.4+uT*.5)).b;vec3 film=.5+.5*cos(TAU*(vec3(0.,.33,.62)+a*2.1+z*.22+uT*.10));
  vec3 c=mix(vec3(.10,.008,.12),vec3(.62,.10,.32),smoothstep(.3,.72,a));c=mix(c,film*vec3(.85,.35,.9),.30);c*=.12+1.15*a*a;
  float cell=smoothstep(.10,.0,abs(b-.62));c+=vec3(1.,.62,.36)*cell*.45*smoothstep(.1,.7,r);c*=.35+.85*smoothstep(0.,1.1,r);
  return c+vec3(1.,.82,.62)*(exp(-r*9.)*1.8+exp(-r*3.)*.16);}`,
    },

    {
      id: 'eventstream',
      spin: 1,
      name: 'Event stream',
      after: 'Stargate SG-1',
      hue: 0.12,
      trail: null,
      tint: [0.55, 0.85, 1],
      calm: [0.25, 0.85],
      enter: ['dissolve', 'vortex'],
      calmEnter: ['dissolve'],
      exit: ['dissolve', 'tunnel'],
      path: ride,
      /* a real bent tube, radius 1. uWay is where its centre lies at each depth, seen from where we are, so the loop only
         measures how far the view ray is from it. The walls let light through: past a bend the ray leaves the tube, and
         carries on to meet the next stretch from outside */
      src: `uniform vec2 uWay[${WAY.n}];uniform vec2 uRun;
vec4 wall(vec2 d,float z,float back,float edge){float s=uRun.x+z,near=1./(1.+z*z*.011),far=exp(-z*.05);vec3 k=vec3(rot(s*.07+uT*.16)*d*.85,s*.23);
  float a=texture(uNoise,k).b,b=texture(uNoise,k*2.1+vec3(.3,.1,uT*.05)).b,ln=texture(uNoise,vec3(rot(s*.045)*d*2.3,s*.030)).g,sw=N(vec3(d*.4,s*.06));
  float ca=mix(.30,pow(smoothstep(.35,.95,a),2.2)*1.5+pow(smoothstep(.35,.95,b),2.5)*.9,near),st=pow(smoothstep(.45,.90,ln),2.)*(.25+.75*near),ring=mix(.12,pow(.5+.5*cos(s*1.5),16.),near);
  vec3 c=mix(vec3(.003,.022,.12),vec3(.012,.15,.50),smoothstep(.3,.7,sw))+vec3(.18,.62,1.)*(ca*.85+ring*.20)+vec3(.55,.82,1.)*st*.6;
  /* seen from outside it is a glass pipe: faint face on, bright along its edges */
  edge*=edge*edge;c=mix(c,c*.7+vec3(.25,.62,1.)*edge*1.5,back);float fade=smoothstep(${(WAY.z * WAY.k ** (WAY.n - 1)).toFixed(1)},19.,z);
  return vec4(c*(.25+.75*far),clamp(.22+.36*ca+.20*st+.12*ring+back*edge*.3,0.,.85)*fade);}
vec3 warp(vec2 p){vec2 v=rot(uRun.y)*p*.75,q0=vec2(0.);float z=${WAY.z.toFixed(2)},z0=0.,T=1.,D0=-1.;vec3 c=vec3(0.);
  /* each step is a straight piece of pipe, met exactly: the ray can leave it, enter it, or pass right through */
  for(int i=0;i<${WAY.n};i++){vec2 q=v*z-uWay[i];float D=dot(q,q)-1.;
    /* both ends inside: nothing to meet, and that is most steps */
    if(max(D,D0)>0.){vec2 e=q-q0;float a=dot(e,e),b=dot(q0,e),h=b*b-a*D0;if(h>0.){float r=sqrt(h),edge=1.-h/a;for(int k=0;k<2;k++){float f=(-b+(k==0?-r:r))/a;if(f>0.&&f<=1.){vec4 w=wall(normalize(q0+e*f),mix(z0,z,f),k==0?1.:0.,edge);c+=T*w.rgb*(k==0?w.a*1.6:1.)*smoothstep(0.,.1,w.a);T*=1.-w.a;}}if(T<.05)break;}}
    D0=D;q0=q;z0=z;z*=${WAY.k};}
  /* the light at the far end, dimmed by every wall in front of it */
  float l=length(v-uWay[${WAY.light}]/${(WAY.z * WAY.k ** WAY.light).toFixed(3)});return c+vec3(.75,.93,1.)*(exp(-l*9.)*1.5+exp(-l*3.2)*.22)*(.12+.88*T);}`,
    },

    {
      id: 'slitscan',
      name: 'Slit-scan corridor',
      after: '2001: A Space Odyssey',
      hue: 3.14,
      trail: null,
      tint: [1, 0.85, 0.7],
      calm: [0.25, 1],
      enter: ['fold', 'prism'],
      exit: ['fold', 'dissolve'],
      src: `vec3 warp(vec2 p){float v=step(.5,fract(uSeed));vec2 q=mix(p,p.yx,v);float y=abs(q.y)+.012;float z=.56/y;float x=q.x*z;float s=q.y<0.?0.:.37;float k=z*.16+uT*.33+s;
  float px=2./uRes.y*z/y;float fa=smoothstep(.0,.30,y);vec3 c=vec3(0.);float a=texture(uNoise,vec3(x*.16,k*.9,s)).r,b=texture(uNoise,vec3(x*.45,k*2.2,s+.3)).g,l=texture(uNoise,vec3(x*1.6,k*.35,s+.6)).g;
  float h=k*.55+a*.7+s;vec3 pal=.5+.5*cos(TAU*(h+vec3(.0,.18,.42)));pal*=pal;
  float g=pow(clamp(a*.8+b*.5-.15,0.,1.),2.6);c+=pal*g*2.1;c+=(.5+.5*cos(TAU*(h+.35+vec3(0.,.25,.5))))*pow(l,6.)*3.2;
  c*=fa*(.55+.7*smoothstep(0.,.9,y));
  /* the lattice hangs on its own plane, less than half as far out as the colour. Same speed through space, so it sweeps
     past sooner than what is behind it, and it blocks a little of the light on either side of each bar */
  float zg=.25/y,xg=q.x*zg,kg=zg*.16+uT*.33+s,pg=2./uRes.y*zg/y;float gx=.5-abs(fract(xg*2.6+.5)-.5),gz=.5-abs(fract(kg*9.)-.5),wx=pg*2.6,wz=pg*1.44;
  float ln=max(smoothstep(.0085+wx,.0055,gx),smoothstep(.0095+wz,.006,gz)),sh=max(smoothstep(.11,.0,gx),smoothstep(.13,.0,gz)),far=smoothstep(.50,.14,wx)*smoothstep(.02,.22,y);
  c*=1.-.70*sh*far;vec3 gp=.5+.5*cos(TAU*(kg*.55+s+.45+vec3(0.,.18,.42)));float gl=texture(uNoise,vec3(xg*.35,kg*.8,s+.8)).r;
  c=mix(c,(gp*.75+.25)*(.30+1.5*smoothstep(.30,.72,gl)),ln*far*.92);float cl=exp(-abs(q.y)*55.);return c*.8+mix(vec3(1.,.9,.8),pal,.6)*cl*1.3;}`,
    },

    {
      id: 'jumpspace',
      spin: 1,
      name: 'Red hyperspace',
      after: 'Babylon 5',
      hue: 0.15,
      trail: null,
      tint: [1, 0.62, 0.3],
      calm: [1, 1],
      enter: ['vortex', 'vortex', 'tunnel'],
      exit: ['vortex'],
      src: `vec3 warp(vec2 p){vec3 c=vec3(0.);float r=length(p);float A=0.;for(int i=0;i<4;i++){float f=fract(float(i)*.25+uT*.055);float s=exp2(-f*3.2)*1.15;vec2 q=rot(float(i)*1.7+.12*uT*.3)*p*s;
   float w=N(vec3(q*.5,float(i)*.3+uT*.012))-.5;float a=F(vec3(q*.62+w*.35,float(i)*.21+uT*.016));float k=sin(f*3.14159);k*=k;
   float cl=smoothstep(.36,.78,a);float rd=pow(clamp(1.-abs(a*2.-1.)*2.2,0.,1.),4.);c+=k*(mix(vec3(.05,.002,.006),vec3(.62,.045,.02),cl*cl)+vec3(1.,.34,.08)*rd*.75*cl*cl);A+=k*cl;}
  c*=1.15;float bo=smoothstep(.985,1.,sin(uT*2.1+uSeed)*sin(uT*3.3+1.));c+=vec3(.9,.35,.4)*bo*pow(clamp(1.-abs(N(vec3(p*.45,uSeed+floor(uT)))*2.-1.)*5.,0.,1.),8.)*.9;
  return c*(1.-.35*exp(-r*2.))+vec3(.35,.03,.015)*exp(-r*2.5)*.35;}`,
    },
  ];
  for (const w of LIST) w.fs = PRE + w.src + POST;
  window.WARPS = LIST;
  /* kind numbers match FS_MIX. dur is seconds; every one of them runs in both directions. swap: only the place shows up to the
     first of these, only the warp from the second on. They match FS_MIX too */
  window.TRANSITIONS = {
    snap: { k: 0, name: 'Snap', dur: 2.1, swap: [0.52, 0.66] },
    tunnel: { k: 1, name: 'Tunnel rush', dur: 2.0 },
    vortex: { k: 2, name: 'Vortex', dur: 2.7 },
    shock: { k: 3, name: 'Shock ring', dur: 1.9 },
    prism: { k: 4, name: 'Prism smear', dur: 2.4, swap: [0.38, 0.68] },
    fold: { k: 5, name: 'Fold', dur: 2.0 },
    dissolve: { k: 6, name: 'Burn-through', dur: 2.4 },
  };
})();
