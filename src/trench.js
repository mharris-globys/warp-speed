/* The trench run: a tap on the groove round a battle station's middle flies us, without a cut, down to its surface, along
   the trench under fire, puts two torpedoes into the port at its end, climbs away and goes back to where we came in, to
   watch the station charge its weapon and blow up.

   From afar the engine draws the station. From about a radius up this file does: a globe 1500 units in radius whose plating
   is worked out at whatever scale a pixel covers, so detail keeps arriving and nothing pops. It starts as the exact picture
   the engine was drawing (hull() below repeats the one in objects.js: change them together) and the detail grows out of
   that. Near the surface a few thousand boxes join it, placed by the vertex shader round a trench 2 units wide. No textures,
   no buffers.

   Round its middle the station has a wide groove, a sunken belt 39 units across and 14 deep, and the trench runs down the
   centre of the belt's floor. R is the radius of that floor, HULL the one of the hull on either side, which is the radius the
   engine knows. So the run dives into the belt first and into the trench after that. From inside the trench its own walls hide
   the belt's: any deeper and the upper edges of the belt would stand over them.

   Scale: the station is 160 km across, so a unit is about 53 metres and the trench 105. Speeds have a top that nothing
   passes, VTOP out in space and CRUISE near the surface (about 265 metres a second), or it would shrink to a model.
   y is height over the belt's floor, x across the trench, s along it. */
(function () {
  const R = 1500,
    HULL = R / 0.9905, // the groove of the station in objects.js: this deep, and this share of the hull's radius to either side
    BELT = 0.013 * HULL,
    FLOOR = -1.7,
    GAP = 10,
    JIN = 1.2,
    JOIN = 0.35,
    PACE = 0.45,
    VTOP = 420,
    CRUISE = 5,
    PIL = 9, // calm: a glowing pillar every so many cells of 0.8 along each wall, for 8 or fewer flicker at CRUISE (full: 6)
    PSH = 4, // and those on the right so many cells further on than those on the left
    SL = 9,
    NB = 40,
    NL = 2,
    TL = 2, // lights that travel: a bomb of the wingmen or a torpedo each
    BLOW = 1.4, // the overload takes this long to blow the station up (OVER in engine.js)
    FALL = 0.75, // seconds a bomb takes to the floor
    SHOT = 1.8, // from the first light in the dish to the overload: it would charge for 3.2, so it blows just before the beam leaves
    REST = 0.972; // and it blows at this part of the way back: what is left of it nobody sees
  /* Two forms of one run, for the switch "Reduce flashing" (cfg.calm in engine.js); the shaders get the same choice as uCalm.
     calm: no part of the picture goes bright and dark more than three times a second. full: the lights as the scene wants
     them. What each number is, in this order: seconds between shots at least, and how much more at random;
     seconds after the start of the trench before the first; light of a bolt that strikes; light and size of a bomb's fire;
     light of the torpedoes; sparks of a bomb */
  const GLARE = {
    calm: { gun: 0.8, more: 0.3, wait: 2.2, strike: 0.8, bomb: 1, ball: 1, torp: 1, sparks: 12 },
    full: {
      gun: 0.42,
      more: 0.25,
      wait: 0,
      strike: 1.6,
      bomb: 1.7,
      ball: 1.3,
      torp: 1.6,
      sparks: 18,
    },
  };
  const S = WARP_SHADERS,
    O = WARP_OBJECTS;
  const COM =
    S.HEAD +
    `
uniform mat3 uBasis;uniform vec2 uTan,uRes;uniform vec3 uCam,uL,uSun,uAmbC;uniform float uT,uD,uPx,uPulse,uFog,uBlur,uEnd,uBurn,uRun,uCalm;
const float R=1500.,RO=${HULL.toFixed(3)},DP=RO-R,BW=${BELT.toFixed(4)};const vec3 FOG=vec3(.022,.040,.076),AMBER=vec3(1.,.56,.17),WHITE=vec3(.86,.93,1.),BLUE=vec3(.22,.58,1.),FIRE=vec3(2.4,.80,.16);
float hs(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hs(i),hs(i+vec2(1.,0.)),f.x),mix(hs(i+vec2(0.,1.)),hs(i+vec2(1.,1.)),f.x),f.y);}
/* a small rectangle in every cell, kept as bright on average as it shrinks under a pixel; fw is how much of the surface a pixel covers */
float win(vec2 u,vec2 cell,vec2 half_,vec2 fw,out vec2 id){vec2 p=u/cell;id=floor(p);vec2 f=abs(fract(p)-.5)*cell,w=max(fw*.6,1e-5);vec2 a=clamp((half_+w-f)/(2.*w),0.,1.)*min(half_/w,1.);
  a=mix(a,2.*half_/cell,clamp(w/cell*2.-.6,0.,1.));return a.x*a.y;}
vec3 lampCol(float h){return h<.50?AMBER:h<.84?WHITE:BLUE;}
vec3 barCol(float m,float side){return fract(sin(m*12.9898+side*4.1)*43758.5453)<.6?BLUE*1.1+.15:AMBER;}
`;

  /* the globe */
  O.surface = {
    /* at the very back: what stands in front may be drawn first */
    vs: S.VS_FULL.replace('0.,1.);}', '1.,1.);}'),
    fs:
      COM +
      `
uniform float uStar,uFar,uGrow,uLow;uniform mat3 uSt;uniform highp sampler3D uNoise;out vec4 o;
/* the station as the engine draws it (its hull() in objects.js: the same plates, the same lights, the dish, the groove), so
   that what we take over is the picture already there. p: the place in the station's own frame, n: which way it faces, d: the
   ray, g: how far we have come from that picture; its lights then give way to those of the plating */
const vec3 DD=vec3(.60,.53,.60);
${S.LAMPS}
float hull(vec3 p,vec3 d,float px,float g,inout vec3 n,out vec3 al,out vec3 lit,out vec3 em){em=lit=vec3(0.);float r=length(p);
  vec3 C=p-DD*1.28;float dk=length(C)-.46;if(dk<0.&&r>.999){vec3 q=(C-2.*dot(C,d)*d);q=C+d*(-dot(C,d)+sqrt(max(dot(C,d)*dot(C,d)-dot(C,C)+.2116,0.)));q=normalize(q);n=-q;
    float a=acos(clamp(dot(q,-DD/length(DD)),-1.,1.)),rg=smoothstep(.40,.47,abs(fract(a*7.)-.5));vec3 u=normalize(cross(DD,vec3(0.,1.,0.))),v=cross(DD,u);float sp=abs(fract(atan(dot(q,u),dot(q,v))/TAU*8.)-.5);
    al=vec3(.23,.235,.245)*(1.-.45*rg)*(.8+.3*smoothstep(.02,.05,sp));em=vec3(.25,1.2,.45)*smoothstep(.10,.03,a)*1.3;return 1.;}
  float in_=step(r,.9973),gr=mix(1.,mix(.35,1.,smoothstep(0.,.009,.013-abs(p.y))),in_);
  float la=asin(clamp(p.y/r,-1.,1.)),lo=atan(p.z,p.x),B=floor(la*23.),cw=max(cos((B+.5)/23.),.08);vec2 c1=vec2(floor(lo*cw*13.),B),f1=vec2(fract(lo*cw*13.),fract(la*23.));
  float B2=floor(la*64.),cw2=max(cos((B2+.5)/64.),.08);vec2 c2=vec2(floor(lo*cw2*40.),B2);float h=hs(c1+7.),h2=hs(c2+31.);
  float ln=smoothstep(.0,.035,min(min(f1.x,1.-f1.x)*.7,min(f1.y,1.-f1.y)));al=vec3(.25,.255,.27)*(.86+.15*h+.16*(h2-.5)*step(.35,h))*mix(.76,1.,ln)*(.86+.28*textureLod(uNoise,p*1.3,0.).r);
  float eq=smoothstep(.075,.03,abs(p.y));al*=mix(1.,.72+.4*step(.5,h2),eq)*mix(1.,.45,in_)*gr;
  lit=(g<.9?lamps(vec2(lo*cw,la),px,eq)*(1.-smoothstep(.35,.9,g)):vec3(0.))+vec3(1.,.86,.58)*.007*smoothstep(.0012,.0042,px)*textureLod(uNoise,p*2.,0.).g;em=in_*gr*vec3(.9,.8,.6)*.018;return 0.;}
/* the sky's own stars are faint from down here: a few more, fixed to the same sky */
vec3 stars(vec3 d){vec2 a=d.xz/(1.+abs(d.y))*60.;vec2 id=floor(a),f=fract(a)-.5;float h=hs(id);if(h<.90)return vec3(0.);
  vec2 at=vec2(hs(id+3.),hs(id+7.))*.7-.35;float r=length(f-at)/(60.*uPx*.8)*(1.+abs(d.y))*.85,b=(h-.90)*10.;return mix(vec3(.72,.82,1.),vec3(1.,.90,.74),hs(id+11.))*b*b*1.1*exp(-r*r)*uStar;}
vec2 cell(vec2 q,vec2 c,float k,out vec2 f){vec2 p=q/c;if(mod(k,2.)>.5)p.y+=fract(floor(p.x)*.618+k*.37);else p.x+=fract(floor(p.y)*.618+k*.37);f=fract(p);return floor(p);}
/* one size of plating: its blocks stand at different heights, throw shadows, and carry lights that are specks when they
   first show and give way to the next size's as they grow. lt: the lights of the size above, x where, y how far they have gone */
void level(vec2 q,float S,float foot,float k,float amp,vec2 sun,float lite,inout float tone,inout vec3 em,inout float sh,inout vec2 lt){
  float w=smoothstep(2.5,9.,S/(foot*uGrow));if(w<=0.)return;vec2 c=S*vec2(1.,1.6),f,f2;vec2 id=cell(q,c,k,f);float h=hs(id+k*17.),h2=fract(h*61.7);
  float hn=hs(cell(q+sun*S*.21,c,k,f2)+k*17.);sh*=1.-min(.85,amp*2.4)*w*smoothstep(.08,.30,hn-h);
  vec2 cc=c;float hh=h;if(h2>.5){vec2 g=h2>.82?vec2(2.,1.):h2>.64?vec2(1.,2.):vec2(2.,2.);id+=floor(f*g)*.37+.11;f=fract(f*g);hh=hs(id*7.+k);cc=c/g;}
  vec2 e=min(f,1.-f)*cc;float l=1.-smoothstep(foot*.3,max(.035*S,foot*1.2),min(e.x,e.y)),m=(1.-amp*.55+amp*1.1*hh)*(1.-(.22+amp*.7)*l);
  /* a dish here and there: a bowl, dark on the side nearer the sun */
  float ty=fract(hh*37.3);if(ty<.05&&k>2.5){vec2 d=(f-.5)*cc;float rad=min(cc.x,cc.y)*.42,rr=length(d)/rad,aa=foot/rad+.05,in_=smoothstep(1.+aa,1.-aa,rr);
    m=mix(m,(.92-.55*rr*dot(d,sun)/(length(d)+1e-4)+.25*smoothstep(.16+aa,.16-aa,rr))*(1.-.3*smoothstep(.22,.0,abs(rr-.9))),in_);}
  tone*=mix(1.,m,w);
  /* some of the gaps between blocks are lit streets */
  float st=smoothstep(4.,1.5,.02*S/foot)*step(.84,fract(h*271.9))*step(1.5,k);if(st>0.)em+=vec3(1.,.70,.36)*(1.-smoothstep(foot*.3,max(.02*S,foot*1.2),fract(h*113.1)<.5?e.x:e.y))*w*lite*.4*st;
  if(uBurn>0.&&k>1.5&&k<4.5){float far=length(vec2(q.x,q.y-uEnd)),rad=30.+uRun*1.6;em+=FIRE*l*w*smoothstep(h,h+.2,uBurn*.5)*smoothstep(rad,rad*.4,far)*step(.45,fract(hh*53.7))*(.08+.92*exp(-far/(90.+uBurn*90.)));}
  vec2 lc=S*vec2(.12,.075),hf=lc*vec2(.26,.34),wi;float go=smoothstep(.9,2.6,hf.x/foot),A=0.;
  if(go<1.){float a=win(q,lc,hf,vec2(foot),wi),hw=hs(wi+k*3.);A=a*step(mix(.90,.40,lt.x),hw)*step(.66-.7*lt.x,fract(h*19.3));
    em+=mix(vec3(1.,.86,.58),lampCol(fract(hw*23.7)),.45)*A*w*(1.-go)*mix(lite,1.,lt.x)*4.;}
  lt=vec2(A*w,go);}
void main(){vec2 uv=gl_FragCoord.xy/uRes*2.-1.;vec3 d=normalize(uBasis*vec3(uv*uTan,-1.));o=vec4(0.);float h=uCam.y;
  /* what the ray meets. on: 0 the hull, 1 a wall of the belt, 2 the belt's floor, -1 nothing. Coming from outside it meets the
     hull's ball first; where that is open, and from inside the belt, it goes on to the nearer of wall and floor */
  /* low in the trench its own walls hide the belt's: a ray that meets them below the rim, which in long straight pieces dips
     3 in 100 under the true one, needs no more than the haze */
  int on=2;if(h<0.&&h+.05+(1.-sign(d.x)*uCam.x)/max(abs(d.x),1e-4)*(d.y+.031)<0.)on=-1;
  float b=(R+h)*d.y+uCam.x*d.x,x2=uCam.x*uCam.x,c=(h-DP)*(R+RO+h)+x2,q=b*b-c,t=0.,edge=1.;
  if(on==2&&c>0.){if(q<0.||b>0.)on=-1;else{t=c/(-b+sqrt(q));edge=smoothstep(0.,1.,q/(c*.004+uPx*uPx*(R+h)*(R+h)*3.));if(abs(uCam.x+d.x*t)>=BW)on=0;}}
  if(on==2){float tw=abs(d.x)>1e-6?(sign(d.x)*BW-uCam.x)/d.x:1e9,cf=h*(2.*R+h)+x2,qf=b*b-cf,tf=h>.02&&b<0.&&qf>0.?cf/(-b+sqrt(qf)):1e9;t=min(tw,tf);
    if(t>-b+sqrt(max(q,0.)))on=-1;else if(tw<tf)on=1;else edge*=smoothstep(0.,1.,qf/(cf*.004+uPx*uPx*(R+h)*(R+h)*3.));}
  vec3 H=vec3(uCam.x,R+h,0.)+d*t,up=normalize(H);float v=on==0?DP:length(H)-R;if(on==1&&v<0.)on=-1;
  if(on<0){float k=smoothstep(.02,-.03,d.y)*smoothstep(.1,-.3,h);o=vec4(FOG*k*(1.+1.6*exp(-abs(d.y)*9.)*exp(-d.x*d.x*5.))+stars(d)*(1.-k),k);return;}
  vec3 n=on==1?vec3(-sign(d.x),0.,0.):up;bool wl=on==1,fl=on==2;float sd=sign(H.x);
  float x=wl?sd*BW:on==0?RO*asin(clamp(H.x/RO,-1.,1.)):H.x,s=uD+R*atan(-H.z,H.y);float ndv=max(dot(n,-d),.02),foot=t*uPx/sqrt(ndv)*.8;
  vec2 Q=wl?vec2(v+sd*777.,s):vec2(x,s),sun=normalize((wl?uL.yz:uL.xz)*vec2(1.,-1.)+1e-4),lt=vec2(0.);float ax=abs(x),nl=max(dot(n,uL),0.);
  /* the belt lies in the shadow of the wall on the sun's side; down in it there is light enough to see by */
  float shade=1.;if(on>0){float sl=uL.x<0.?-1.:1.,tt=(BW-sl*H.x)/max(abs(uL.x),.02),gain=tt*dot(up,uL)+tt*tt*(1.-uL.x*uL.x)/(2.*R),e=.6+foot+tt*.02;shade=mix(smoothstep(-e,e,v+gain-DP),1.,uLow*.85);}
  /* districts: plains of plate and stretches of city, lighter and darker country */
  float d1=vn(Q/410.+3.1),d2=vn(Q/97.+7.7),d3=d2*.7+d1*.3,city=max(smoothstep(.42,.62,d2*.62+d1*.38),smoothstep(70.,30.,ax));
  float F=smoothstep(0.,1.,uFar);
  float tone=.25*(.84+.30*d1),sh=shade,lite=(.10+.90*city)*(.3+1.1*d3)*(1.+2.2*smoothstep(60.,20.,ax))*(wl?.35:fl?.55:1.);vec3 em=vec3(0.);
  if(!wl){level(Q,310.,foot,1.,.09,sun,lite,tone,em,sh,lt);level(Q,86.,foot,2.,mix(.10,.22,city),sun,lite,tone,em,sh,lt);}level(Q,25.,foot,3.,mix(.10,.34,city),sun,lite,tone,em,sh,lt);
  level(Q,7.6,foot,4.,mix(.10,.36,city),sun,lite,tone,em,sh,lt);level(Q,2.3,foot,5.,mix(.10,.32,city),sun,lite,tone,em,sh,lt);level(Q,.72,foot,6.,.26,sun,lite,tone,em,sh,lt);if(!wl)level(Q,.21,foot,7.,.20,sun,lite,tone,em,sh,lt);
  vec3 em0=em;
  /* darker country on either side of the belt; the belt: a sunken city, lamps along its rim and galleries along its walls, and the
     trench down the centre of its floor */
  tone*=mix(1.,.86,smoothstep(112.+foot,112.-foot,ax));if(on>0)tone*=.52;float rd=wl?DP-v:fl?1e3:ax-BW;
  float rim=exp(-pow(rd/max(.07,foot),2.))*min(1.,.07/foot);em+=AMBER*rim*1.2*step(.45,hs(vec2(floor(s/6.),sd)));
  if(wl){float g=v/DP*3.,gi=floor(g+.5),gd=(g-gi)*DP/3.,go=step(.5,gi)*step(gi,2.5);tone*=(1.-.45*exp(-v/4.))*(1.-.35*go*smoothstep(-2.5,0.,gd)*step(gd,0.)*smoothstep(3.,1.,foot));
    em+=(gi<1.5?BLUE:AMBER)*go*exp(-pow(gd/max(.06,foot),2.))*min(1.,.06/foot)*.9*step(.35,hs(vec2(floor(s/9.),gi+sd*3.)));}
  float ter=fl?exp(-pow((ax-9.)/max(.05,foot),2.))*min(1.,.05/foot):0.;em+=BLUE*ter*.7*step(.3,hs(vec2(floor(s/11.),7.)));if(fl)tone*=1.-.45*exp(-(BW-ax)/3.);
  float tr=fl?smoothstep(1.+foot,1.-foot,ax)*min(1.,1./foot):0.;tone*=1.-.93*tr;sh*=1.-tr;em*=1.-tr;
  vec2 wi;float a=win(vec2(s,x),vec2(.31,.34),vec2(.035,.012),vec2(foot),wi);em+=tr*(lampCol(hs(wi))*a*step(.6,hs(wi+7.))*2.2+vec3(.25,.75,1.)*exp(-pow((ax-.11)/max(.015,foot),2.))*min(1.,.015/foot)*1.6);
  /* close by, the lamps on the ground go past in clusters: the calm form holds back the brightest so they do not flicker */
  em*=mix(1.,.7/(.7+max(em.r,max(em.g,em.b))),smoothstep(160.,60.,h)*uCalm);
  if(uBurn>0.){float far=length(vec2(x,s-uEnd));em+=FIRE*(exp(-far*far/(40.+foot*foot*4.))*3.+tr*smoothstep(uRun,uRun*.85,far)*(.5+1.6*exp(-max(uRun-far,0.)/(12.+uRun*.22))))*min(1.,uBurn*3.);}
  vec3 al=mix(vec3(1.05,1.,.93),vec3(.94,1.,1.08),d3*.6+d1*.4)*tone;vec3 amb=uAmbC*2.2+vec3(.010,.016,.028)*1.5,add=vec3(0.);
  if(uFar>0.){em=mix(em,em0*(1.-F),F)*(1.-F);vec3 p=uSt*H/RO,dl=uSt*d,ea,el,ee,en=uSt*n;float dish=hull(p,dl,t*uPx/RO,1.-F,en,ea,el,ee),k=max(F,dish);
    float enl=max(dot(en,uSt*uL),0.);nl=mix(nl,enl,k);sh=mix(sh,shade,k);al=mix(al,ea,k);amb=mix(amb,uAmbC*(2.+1.2*en.y),k);em*=1.-dish;
    add=el*mix(1.,.45,smoothstep(0.,.35,nl)*shade)+ee*k+ea*uSun*pow(1.-max(dot(en,-dl),0.),3.)*.10*k;}
  vec3 col=al*(uSun*1.75*nl*sh+amb)+add;
  /* lights show most where the sun does not reach */
  col+=em*mix(1.,.30,smoothstep(0.,.35,nl)*sh);float fg=1.-exp(-uFog*t);col=mix(col,FOG,fg*.96);
  o=vec4(col*edge+stars(d)*(1.-edge),edge);}
`,
  };

  /* the boxes. Which one it is says where it goes. */
  const N = {
    slab: 3,
    pipe: 12,
    wall: 110 * 14,
    floor: 90 * 11,
    top: 60 * 26,
    ob: SL * 16,
    tur: SL * 5,
    ship: 3 * 10,
    port: 26,
  };
  const COUNT = Object.keys(N).reduce((a, k) => a + N[k], 0);
  O.trench = {
    vs:
      COM +
      `
uniform vec4 uOb[${SL}],uTu[${SL}],uShip[3];uniform float uNear;uniform int uPass;out vec3 vP,vN;out float vS,vY,vA;flat out vec4 vH,vE,vG;flat out int vK;out vec2 vF;flat out vec2 vZ;
uvec4 rnd(uvec4 v){v=v*1664525u+1013904223u;v.x+=v.y*v.w;v.y+=v.z*v.x;v.z+=v.x*v.y;v.w+=v.y*v.z;v^=v>>16u;v.x+=v.y*v.w;v.y+=v.z*v.x;v.z+=v.x*v.y;v.w+=v.y*v.z;return v;}
vec4 r4(int a,int b,int c){return vec4(rnd(uvec4(uint(a+40000),uint(b),uint(c),77u)))/4294967295.;}
mat3 rz(float a){float c=cos(a),s=sin(a);return mat3(c,s,0.,-s,c,0.,0.,0.,1.);}
void main(){int i=${COUNT - 1}-gl_InstanceID,f=gl_VertexID/6,k=gl_VertexID%6;vec2 q=vec2(k==1||k==2||k==4?1.:-1.,k==2||k==4||k==5?1.:-1.);
  int ax=f/2;float sg=float(f%2)*2.-1.;vec3 n=vec3(0.),v;if(ax==0){n.x=sg;v=vec3(sg,q);}else if(ax==1){n.y=sg;v=vec3(q.x,sg,q.y);}else{n.z=sg;v=vec3(q,sg);}
  vec3 c=vec3(0.),h=vec3(0.);float s=0.,far=88.,ty=1.,tz=1.;mat3 M=mat3(1.);vK=0;vH=vec4(.5);vec4 E=vec4(0.),L=vec4(1.,0.,0.,9.);bool fr=ax==2&&sg>0.;
  /* c: middle (x, y, and z from the camera), h: half size, s: middle along the trench, ty and tz: how much narrower the top and the nose are */
  if(i<${N.slab}){vK=1;c=i==0?vec3(0.,${FLOOR.toFixed(2)}-.5,-44.):vec3(i==1?-1.5:1.5,-.86,-44.);h=i==0?vec3(1.,.5,46.):vec3(.5,.855,46.);s=uD-c.z;vH=vec4(.42);}
  else if((i-=${N.slab})<${N.pipe}){vK=2;float sd=float(i%2)*2.-1.;int j=i/2;c=vec3(sd*(j==0?.975:j==5?.90:j==3?.975:.972),j==0?-.035:j==1?-.40:j==2?-.445:j==3?-.93:j==4?-1.30:-1.655,-44.);
    h=vec3(j==0?.035:j==5?.10:j==3?.032:j==2?.011:.019,j==0?.030:j==5?.045:j==3?.012:j==2?.011:.019,46.);s=uD-c.z;vH=vec4(.55,.5,float(j)/6.,.5);}
  else if((i-=${N.pipe})<${N.wall}){vK=3;far=86.;int z=i/14;float cs=.80;int ci=int(floor(uD/cs))-1+z;int j=i%14;float sd=float(j%2)*2.-1.;int r=j/2;vH=r4(ci,j,3);vec4 g=r4(ci,j,4);s=(float(ci)+vH.x)*cs;
    if(r==0){s=(float(ci)+.5)*cs;bool cm=uCalm>.5;int pil=cm?${PIL}:6,po=ci-(cm&&sd>0.?${PSH}:0),m=((ci%6)+6)%6;if(((po%pil)+pil)%pil==0&&(!cm||s<uEnd-9.)){h=vec3(.09,.855,.10);c=vec3(sd*.95,-.86,0.);vK=4;if(ax==0){E=vec4(barCol(floor(float(po)/float(pil)+.5),sd)*4.5,.5);L.w=.012;}else if(fr&&vH.y>.5){E=vec4(AMBER*1.6,0.);L.w=.008;}}else if(m==3){h=vec3(.045,.40,.035);c=vec3(sd*.97,-1.29,0.);ty=.6;}}
    else{if(vH.y<.28)h=vec3(.012+.02*g.x,.010+.016*g.y,.22+.50*g.z);else if(vH.y<.46)h=vec3(.02+.05*g.x,.10+.22*g.y,.012+.02*g.z);else if(vH.y<.86)h=vec3(.015+.075*g.x*g.x,.025+.13*g.y*g.y,.07+.30*g.z*g.z);else h=vec3(.008,.07+.13*g.y,.15+.30*g.z);
      c=vec3(sd*(1.-h.x*.8),min(-1.62+(float(r-1)+.15+.7*g.w)*.27,-.03-h.y),0.);}c.z=uD-s;}
  else if((i-=${N.wall})<${N.floor}){vK=5;far=78.;int z=i/11;float cs=.90;int ci=int(floor(uD/cs))-1+z;int j=i%11;vH=r4(ci,j,5);vec4 g=r4(ci,j,6);s=(float(ci)+vH.x)*cs;float sd=j%2==0?-1.:1.;float x=.20+.76*g.w;
    h=vec3(.03+.075*g.x,.02+.15*g.y*g.y*smoothstep(.15,.9,x),.04+.20*g.z);if(vH.y>.8)h=vec3(.016+.014*g.x,.016+.014*g.x,.30+.40*g.z);c=vec3(sd*(x+h.x*.3),${FLOOR.toFixed(2)}+h.y,uD-s);}
  else if((i-=${N.floor})<${N.top}){vK=6;far=78.;int z=i/26;float cs=1.35;int ci=int(floor(uD/cs))-1+z;int j=i%26;float sd=float(j%2)*2.-1.;float r=float(j/2);vH=r4(ci,j,7);vec4 g=r4(ci,j,8);s=(float(ci)+vH.x)*cs;float x=1.12+r*.55+r*r*.055;
    h=vec3(.10+.035*r+.10*g.x,.02+.10*g.y*g.y+.004*r*r*g.y,.10+.03*r+.34*g.z);
    if(vH.w>.955&&r>1.){h.xz*=.5;h.y=.35+.9*g.y+.06*r;ty=.55;}else if(vH.w<.045&&r>2.){h=vec3(.012,.45+.8*g.y,.012);}else if(vH.w<.11&&r>.5){h=vec3(.22+.03*r,.04+.05*g.y,.42+.03*r);}
    x=min(x+h.x+.35*g.w*(1.+.2*r),BW-h.x-.05);c=vec3(sd*x,h.y-.02,uD-s);}
  else if((i-=${N.top})<${N.ob}){far=74.;vec4 b=uOb[i/16];int j=i%16;int kd=int(b.y+.5);vK=70+kd;s=b.x;vH=r4(int(b.z),j,9);vH.w=float(j)/16.;
    if(kd==1){        /* a truss bridge to go under, red lamps hanging from it */
      if(j==0){h=vec3(1.05,.02,.12);c=vec3(0.,-.26,0.);}else if(j==1){h=vec3(1.05,.025,.03);c=vec3(0.,-.50,0.);}
      else if(j<12){h=vec3(.012,.155,.012);M=rz(j%2==0?.70:-.70);c=vec3(-.90+float(j-2)*.20,-.38,0.);}else if(j<14){h=vec3(.13,.24,.20);c=vec3(j==12?-.95:.95,-.40,0.);}else{h=vec3(.03,.02,.03);c=vec3(j==14?-.45:.45,-.545,0.);E=vec4(1.,.07,.03,0.)*3.2;}}
    else if(kd==2){   /* a low block to go over */
      if(j==0){h=vec3(1.02,.26,.22);c=vec3(0.,-1.44,0.);}else if(j<9){h=vec3(.05+.06*vH.x,.04+.09*vH.y,.08+.1*vH.z);c=vec3(-.88+float(j-1)*.25,-1.18+h.y*.6,(vH.z-.5)*.2);}else if(j<11){h=vec3(.10,.30,.12);c=vec3(j==9?-.90:.90,-1.0,0.);ty=.7;}}
    else if(kd==3||kd==4){float sd=kd==3?-1.:1.;   /* a block out from one wall */
      if(j==0){h=vec3(.46,.86,.26);c=vec3(sd*.56,-.86,0.);}else if(j<12){h=vec3(.03+.07*vH.x,.05+.16*vH.y,.06+.24*vH.z);c=vec3(sd*(.10+.10*vH.x),-1.55+float(j-1)*.14,0.);}else if(j<14){h=vec3(.40,.012,.30);c=vec3(sd*.60,j==12?-.45:-1.25,0.);}}
    else if(kd==5){   /* a ring to go through, lit round the inside */
      if(j<8){float an=float(j)*.7854;M=rz(an);h=vec3(.30,.07,.09);c=vec3(0.,-.86,0.)+M*vec3(0.,.65,0.);if(fr){E=vec4(vec3(.55,.9,1.)*2.6,.4);L=vec4(0.,1.,-.045,.012);}else if(ax==1&&sg<0.){E=vec4(vec3(.45,.85,1.)*2.2,.4);L.w=.02;}}else if(j<10){h=vec3(.14,.045,.05);c=vec3(j==8?-.86:.86,-.86,0.);}else if(j<14){h=vec3(.05,.10,.05);M=rz(j%2==0?.7854:-.7854);c=vec3(j%2==0?-.70:.70,j<12?-.22:-1.50,0.);if(j>=12)M=rz(j%2==0?-.7854:.7854);}}
    else if(kd==6){   /* a slot between a block above and a block below */
      if(j==0){h=vec3(1.02,.30,.16);c=vec3(0.,-.33,0.);}else if(j==1){h=vec3(1.02,.26,.16);c=vec3(0.,-1.44,0.);}else if(j<4){h=vec3(.12,.30,.10);c=vec3(j==2?-.82:.82,-.90,0.);}else if(j<10){h=vec3(.04+.05*vH.x,.03+.05*vH.y,.03);c=vec3(-.75+float(j-4)*.30,j%2==0?-.33:-1.44,.17);}}
    c.z=uD-s;}
  else if((i-=${N.ob})<${N.tur}){vK=8;far=74.;vec4 b=uTu[i/5];int j=i%5;s=b.x;vH=vec4(.5,.5,b.z,float(j));if(b.y!=0.){vec3 at=vec3(b.y,.0,uD-s);vec3 z=normalize(vec3(uCam.xy,0.)+vec3(0.,0.,-1.5)-at-vec3(0.,.2,0.)),x=normalize(cross(vec3(0.,1.,0.),z)),y=cross(z,x);
    if(j==0){h=vec3(.15,.06,.15);c=at+vec3(0.,.05,0.);ty=.75;}else if(j==1){h=vec3(.10,.075,.12);M=mat3(x,y,z);c=at+vec3(0.,.19,0.);tz=.6;}else if(j<4){h=vec3(.015,.015,.22);M=mat3(x,y,z);c=at+vec3(0.,.20,0.)+z*.30+x*(j==2?-.05:.05);E=vec4(vec3(.25,1.,.40)*b.z*3.5,0.);}else{h=vec3(.012,.07,.012);c=at+vec3(-.06,.31,.05);E=vec4(.8,.08,.04,0.);}}}
  else if((i-=${N.tur})<${N.ship}){vK=9;far=200.;vec4 b=uShip[i/10];int j=i%10;M=rz(b.w);vec3 p=vec3(0.);
    /* a wingman: a dart on a delta wing, two engines, two fins */
    if(j==0){h=vec3(.020,.014,.12);tz=.3;}else if(j==1){h=vec3(.13,.004,.07);p=vec3(0.,-.003,.05);tz=.10;}else if(j==2){h=vec3(.010,.010,.035);p=vec3(0.,.020,-.02);tz=.5;}
    else if(j<5){h=vec3(.016,.016,.06);p=vec3(j==3?-.05:.05,.006,.10);if(fr)E=vec4(.7,1.5,3.4,0.)*mix(1.,smoothstep(-.6,-2.,b.z)*.7+.3,uCalm);}else if(j<7){h=vec3(.003,.028,.03);p=vec3(j==5?-.05:.05,.036,.12);ty=.5;}else if(j<9){h=vec3(.006,.006,.05);p=vec3(j==7?-.125:.125,0.,.08);}else{h=vec3(.03,.003,.02);p=vec3(0.,.012,.13);E=vec4(.12,.3,.6,0.);}
    c=b.xyz+M*p;if(b.z>2.)h*=0.;s=uD-c.z;vH=vec4(.6,.5,.5,float(j));}
  else{i-=${N.ship};vK=10;far=88.;int j=i;float z0=uD-uEnd;s=uEnd;vH=vec4(.45,.3,.5,float(j));if(z0>-96.){float bn=min(1.,uBurn*2.);
    /* the end of the trench: a wall across it with a port in its face */
    if(j<2){h=vec3(.415,.86,20.);c=vec3(j==0?-.585:.585,-.86,-20.);}else if(j<4){h=vec3(.17,.345,20.);c=vec3(0.,j==2?-.345:-1.375,-20.);}else if(j==4){h=vec3(.17,.17,.02);c=vec3(0.,-.86,-1.3);E=vec4(mix(vec3(.15,.9,1.)*1.2,FIRE*4.,bn),0.);}
    else if(j<7){h=vec3(.55,.05,.06);c=vec3(0.,j==5?-.36:-1.36,.06);}else if(j<9){h=vec3(.05,.45,.06);c=vec3(j==7?-.50:.50,-.86,.06);}
    else if(j<11){h=vec3(.295,.035,.10);c=vec3(0.,j==9?-.60:-1.12,.10);if(fr){E=vec4(mix(vec3(.6,.95,1.),FIRE,bn)*3.,0.);L=vec4(0.,1.,0.,.010);}}else if(j<13){h=vec3(.035,.225,.10);c=vec3(j==11?-.26:.26,-.86,.10);if(fr){E=vec4(mix(vec3(.6,.95,1.),FIRE,bn)*3.,0.);L.w=.010;}}
    else if(j<17){h=vec3(.012,.15,.012);float sx=j%2==0?-1.:1.,sy=j<15?1.:-1.;M=rz(-sx*sy*.7854);c=vec3(sx*.38,-.86+sy*.38,.05);}
    else if(j<19){h=vec3(.12,.86,.35);c=vec3(j==17?-.88:.88,-.86,.35);tz=.55;}else if(j<21){h=vec3(.76,.04,.12);c=vec3(0.,j==19?-.20:-1.52,.12);}
    else if(j<25){h=vec3(.03);c=vec3(j%2==0?-.50:.50,j<23?-.36:-1.36,.14);E=vec4(1.,.08,.03,0.)*3.;}else{h=vec3(1.,.04,.10);c=vec3(0.,-.10,.02);}
    c.z+=z0;}}
  /* 1: only what is wholly solid, drawn before the globe; 2: the rest, after it; 0: all */
  bool solid_=vK!=9&&length(c-vec3(uCam.xy,0.))+length(h)<far*.62;
  if(h.x<=0.||(uPass==1&&!solid_)||(uPass==2&&solid_)){gl_Position=vec4(2.,2.,2.,1.);vA=0.;vY=0.;vS=0.;vP=vec3(0.);vN=vec3(0.);vF=vec2(0.);vZ=vec2(0.);vE=vec4(0.);vG=vec4(0.);return;}
  bool cell_=vK==6||vK==3||vK==4||vK==5||vK>=70||vK==8;if(cell_)c.y-=dot(c.xz,c.xz)/(2.*R);
  vec3 w=v*h;if(ty!=1.)w.xz*=mix(1.,ty,v.y*.5+.5);if(tz!=1.)w.xy*=mix(1.,tz,.5-v.z*.5);
  vec3 p=c+M*w;n=M*n;vF=ax==0?v.zy*h.zy:ax==1?v.zx*h.zx:v.xy*h.xy;vZ=ax==0?h.zy:ax==1?h.zx:h.xy;
  float drop=cell_?dot(c.xz,c.xz)/(2.*R):0.;if(vK<3||vK==10){drop=p.z*p.z/(2.*R);p.y-=drop;}
  vP=p;vN=n;vS=uD-p.z;vY=p.y+drop;vE=E;vG=L;vec3 e=transpose(uBasis)*(p-vec3(uCam.xy,0.));
  vA=vK==9?1.:smoothstep(far,far*.64,length(p-vec3(uCam.xy,0.)))*uNear;
  if(vK>=3&&vK<10&&vK!=9&&s>uEnd-.5&&c.y<.1&&abs(c.x)<1.1){gl_Position=vec4(2.,2.,2.,1.);return;}
  float zn=.015,zf=140.;gl_Position=vec4(e.xy/uTan,(-e.z*(zf+zn)-2.*zf*zn)/(zf-zn),-e.z);}
`,
    fs:
      COM +
      `
uniform float uHit;uniform vec4 uFl[${NL}];uniform vec3 uFc[${NL}];uniform vec4 uTl[${TL}],uBb[${TL}];uniform vec3 uTc[${TL}];in vec3 vP,vN;in float vS,vY,vA;flat in vec4 vH,vE,vG;flat in int vK;in vec2 vF;flat in vec2 vZ;out vec4 o;
void main(){vec3 n=normalize(vN),V=vP-vec3(uCam.xy,0.);float t=length(V),y=vY;vec3 em=vec3(0.),tint=vec3(1.);
  bool sx=abs(n.x)>.5,sy=abs(n.y)>.5,str=vK<8||vK>=70||vK==10;vec2 u=sx?vec2(vS,y):sy?vec2(vS,vP.x):vec2(vP.x,y);vec2 fw=max(fwidth(u),1e-5);vec2 bl=fw;if(sx||sy)bl.x+=uBlur;
  /* What stands close goes by several times a second, and where the sun is on it that flickers. So in the calm form, with nearness and speed the
     differences even out, as they run together for the eye: rush for the sun and the edge of the shadow, pan for panels, blocks and
     seams, which keep some of their relief until the climb out. Lamps keep their glow: they pass seldom enough (PIL) */
  float fast=uCalm*float(str&&vK!=10)*min(1.,uBlur*125.),rush=fast*smoothstep(6.5,3.,t),pan=rush*mix(.6,1.,smoothstep(uEnd-22.,uEnd-15.,vS));
  float al=mix(vK==1?.21:.15+.13*vH.x,.20,pan),seed=vH.y*50.+float(vK);if(vH.z>.92&&vK>2)tint=vec3(1.10,.98,.84);
  /* painted metal: big panels of several kinds (louvres, recesses, ribbing, a stripe of colour), then the plates themselves */
  {vec2 c=vec2(.92,.31),p=u/c;p.x+=fract(floor(p.y)*.381+seed);vec2 id=floor(p),f=fract(p);float g2=hs(id+seed+41.);
    if(g2>.42){vec2 sp=g2>.84?vec2(3.,1.):g2>.62?vec2(1.,2.):vec2(2.,1.);id+=floor(f*sp)*.37+.11;f=fract(f*sp);c/=sp;}
    float g=fract(g2*37.3+id.x*.37+id.y*.61),ty=fract(g*61.7);vec2 e=min(f,1.-f)*c;float w=smoothstep(1.2,4.,c.y/fw.y)*smoothstep(1.2,4.,c.x/bl.x);
    float l=1.-smoothstep(0.,1.,min(e.x/max(.005,bl.x*1.2),e.y/max(.005,fw.y*1.2))),in_=smoothstep(.016,.028,min(e.x,e.y)),m=1.;
    if(ty<.13)m=mix(1.,mix(.66,.42+.5*smoothstep(-.4,.4,sin(u.y*392.7)),smoothstep(.0050,.0015,fw.y)),in_);
    else if(ty<.28)m=mix(1.,.60,in_)*(1.-.4*in_*smoothstep(.07,.02,(1.-f.y)*c.y));
    else if(ty<.35)m=mix(1.,mix(.86,.66+.44*abs(fract(u.x/.045)-.5)*2.,smoothstep(.02,.006,bl.x)),in_);
    else if(ty<.41)tint=mix(tint,g>.5?vec3(1.34,.82,.40):vec3(1.30,.50,.38),step(abs(f.y-.74),.07)*w*in_);
    al*=mix(1.,(.80+.40*mix(g,.5,pan))*mix(m,.87,pan)*(1.-(.6-.4*pan)*l),w)*(1.+.30*w*smoothstep(.016,.006,e.y)*step(f.y,.5)*(1.-l));tint=mix(tint,vec3(1.),pan);}
  {vec2 c=vec2(.28,.085),p=u/c;p.x+=fract(floor(p.y)*.618+seed);vec2 id=floor(p),f=fract(p);float w=smoothstep(1.2,4.5,.085/max(bl.x*.5,fw.y)),g=fract(id.x*.37+id.y*.71+seed);
    vec2 e=min(f,1.-f)*c/vec2(bl.x,fw.y);float l=1.-clamp(min(e.x,e.y)*.8,0.,1.);al*=mix(1.,(.88+.24*g)*(1.-.26*l),w*(1.-.6*pan));}
    /* worn edges on whatever stands proud */
  if(vK>2){vec2 e=vZ-abs(vF);float k=1.-smoothstep(0.,.006+fw.y,min(e.x,e.y));al*=1.+.8*k*smoothstep(.05,.01,fw.y);}
  vec2 id;bool wall=!sy&&vK!=2&&str,flr=vK==1&&sy&&y<-1.,ob=vK>=70&&n.z>.5;
  /* windows: specks, in rows along a floor, a lit stretch and then a long dark one; stretches of wall differ, some glitter and some are dark */
  float a=win(u,sy?vec2(.16,.13):vec2(.019,.031),sy?vec2(.016,.005):vec2(.0042,.0017),bl,id),hi=hs(id+vH.w*17.+vH.z*9.);vec2 gid=floor(id/vec2(40.,5.));
  float cl=hs(gid+vH.z*31.+float(vK)),row=fract(cl*7.3+id.y*.618+floor(id.x/13.)*.381),sec=.5+.5*sin(floor(vS/23.)*12.9898+(vP.x<0.?1.:4.));
  float on=sy?step(.88,hi)*float(vK>2&&str&&vK!=10):float(wall)*min(step(mix(.78,.28,sec),cl)*step(.40,row)*step(.42,hi)+step(.985,fract(hi*13.7)),1.);
  em+=lampCol(sy||fract(hi*29.3)>.7?fract(hi*51.1):fract(cl*17.3))*a*on*(sy?2.:4.2*(1.+.25*uPulse));
  /* lamps in a row on what crosses the trench */
  if(ob){int kd=vK-70,j=int(vH.w*16.+.5);vec2 lp=vF/vec2(.17,.26)+.5,lf=(fract(lp)-.5)*vec2(.17,.26);float k=floor(lp.x)+floor(lp.y)*3.;
    float a2=smoothstep(.012+fw.x,.012-fw.x,abs(lf.x))*smoothstep(.008+fw.y,.008-fw.y,abs(lf.y))*float(j==0||(kd==6&&j==1)||(kd==1&&j<2))*step(.5,fract(k*.37+vH.x));
    em+=(kd==1?WHITE:fract(k*.61+vH.y)<.6?AMBER:vec3(1.,.10,.05))*a2*2.2;}
  /* a lit bay in the wall now and then */
  if(vK==1&&sx){vec2 bc=vec2(11.5,.85),bp=u/bc,bi=floor(bp),bf=(fract(bp)-.5)*bc;float bh=fract(sin(bi.x*12.9898+bi.y*78.233+(vP.x<0.?3.:9.))*43758.5453);vec2 bd=vec2(.5+.6*fract(bh*7.3),.075)-abs(bf-vec2(0.,.1));float in_=smoothstep(0.,.012+fw.y,min(bd.x,bd.y))*step(.6,bh);
    float mu=smoothstep(.10,.10+bl.x/.07,abs(fract(u.x/.07)-.5));em=mix(em,(bh>.8?vec3(.16,.50,.62):vec3(.62,.36,.14))*(.10+.55*smoothstep(.05,-.075,bf.y-.1))*(.35+.65*mu)+WHITE*.9*smoothstep(.006+fw.y,.006-fw.y,abs(bf.y-.035))*mu,in_);al*=1.-.8*in_;}
  /* whatever this face gives off by itself: all of it, or a line along it */
  {float q=max(fw.x,fw.y);em+=vE.rgb*smoothstep(vG.w+q,vG.w-q,abs(dot(vF,vG.xy)-vG.z))*min(1.,vG.w/q+.3)*(1.+uPulse*vE.a);}
  float ax_=abs(vP.x),end=uEnd-vS;
  if(flr){float r=exp(-pow((ax_-.115)/max(.0045,fw.y),2.))*min(1.,.0045/fw.y*1.6);em+=vec3(.20,.72,1.)*r*3.4*(1.+.5*uPulse)*(1.-.6*fast*smoothstep(3.5,1.2,t));al*=1.-.3*smoothstep(.03,.0,abs(ax_-.115)-.03);}
  if(vK==9)al=.36;
  /* down the port: lit from its far end, rings along it */
  if(vK==10&&vH.w<3.5&&abs(n.z)<.5&&max(ax_,abs(y+.86))<.175){float dp=max(-end,0.);em+=mix(vec3(.10,.42,.50),FIRE*2.5,min(1.,uBurn*2.))*exp(-dp*2.2)*(.6+.4*step(.5,fract(dp*4.)));}
  /* the sun comes in over the right-hand rim and stops partway down the left wall; what that wall catches, it throws across */
  float lit=1.;if(y<0.&&abs(vP.x)<=1.02){float r=vK<8&&vP.x<0.?0.8*rush:0.,up=y+(1.-mix(vP.x,-1.,r))*uL.y/max(uL.x,.05),e=.012+fw.y+.25*r;lit=smoothstep(-e,e,up);}
  float nl=mix(max(dot(n,uL),0.),mix(.70,.45,smoothstep(-.05,.05,y)),rush),ao=y<0.?mix(.32,1.,smoothstep(-1.75,.05,y)):.55+.45*smoothstep(0.,.16,y);if(vK>2&&str&&!sy&&y>0.)ao=.5+.5*smoothstep(0.,.12,y);
  vec3 base=vec3(.97,1.,1.06)*al*tint;vec3 c=base*(uSun*1.75*nl*lit*(1.-.35*rush)+(uAmbC*2.2+vec3(.020,.032,.058))*(.75+.5*n.y)*ao+vec3(.03,.10,.16)*.35*max(-y-.9,0.)*(1.-abs(n.y)));
  if(y<0.){c+=base*uSun*.20*clamp(uL.x*2.,0.,1.)*(max(-n.x,0.)+.35*max(n.y,0.))*smoothstep(-1.7,-.35,y);
    /* the wall beside each pilaster stands in its glow, and the floor in the glow of the rails */
    if(str){float pw=uCalm>.5?${PIL}.:6.,pc=vS/.8-.5-(uCalm>.5&&vP.x>0.?${PSH}.:0.),pm=floor(pc/pw+.5),pd=(pc-pm*pw)*.8,rd=(ax_-.115)*7.;c+=base*(max(1.-uCalm,step(vS-pd,uEnd-9.))*barCol(pm,sign(vP.x))*smoothstep(.55,1.,ax_)*.55/(1.+pd*pd*9.)+vec3(.20,.72,1.)*.5*max(n.y,0.)*step(y,-1.5)/(1.+rd*rd*3.));}}
  /* a gun firing, a bolt striking: each lights what is round it for a moment */
  {vec3 l0=uFl[0].xyz-vP,l1=uFl[1].xyz-vP;float d0=dot(l0,l0),d1=dot(l1,l1);c+=base*(uFc[0]*uFl[0].w*(max(dot(n,l0),0.)*inversesqrt(d0+1e-4)*.8+.2)/(1.+d0*5.)+uFc[1]*uFl[1].w*(max(dot(n,l1),0.)*inversesqrt(d1+1e-4)*.8+.2)/(1.+d1*5.));}
  /* a bomb or a torpedo takes its light along. Where a bomb went off (uBb: where, and how long ago) a wave runs out over floor and
     walls, and the place glows on, scorched, until it has cooled */
  for(int i=0;i<${TL};i++){vec3 l=uTl[i].xyz-vP;float d2=dot(l,l);c+=base*uTc[i]*uTl[i].w*(max(dot(n,l),0.)*inversesqrt(d2+1e-4)*.8+.2)/(1.+d2*1.5);
    float g=uBb[i].w;if(g>=0.){vec3 q=vP-uBb[i].xyz;float d=length(q),rad=2.5*(1.-exp(-g*2.1)),wd=.045+.15*g,h=vn(vec2(vS,vP.x+y)*13.);c*=1.-.65*exp(-d*d*7.)*smoothstep(0.,.10,g);
      c+=vec3(1.,.52,.20)*exp(-pow((d-rad)/wd,2.))*mix(exp(-g*1.1)*2.1,exp(-g*2.4)*1.45,uCalm)*smoothstep(1.05,.45,g)*(.35+1.3*h);em+=FIRE*exp(-d*d*(9.+5.*g))*exp(-g/.75)*(.25+.95*h*h);}}
  /* what is burning up ahead lights the walls */
  {float e=exp(-abs(end)*.22);c+=base*vec3(9.,4.6,1.8)*e*(uHit*.22+.3*min(1.,uBurn*2.)*e);}
  c+=em;c=mix(c,FOG*(1.+uHit*1.5),1.-exp(-uFog*t));o=vec4(c*vA,vA);}
`,
  };

  /* the fire that runs from the port along the groove, both ways round the station, over the engine's picture of it.
     uC: the station from the camera, uN its axis, uP the port, uA: how far round the fire has come, uI: how much of it shows */
  O.ember = {
    vs: S.VS_FULL,
    fs:
      COM +
      `
uniform vec3 uC,uN,uP;uniform float uR,uA,uI;out vec4 o;
void main(){o=vec4(0.);vec2 uv=gl_FragCoord.xy/uRes*2.-1.;vec3 d=normalize(uBasis*vec3(uv*uTan,-1.));float b=dot(d,uC),q=b*b-dot(uC,uC)+uR*uR;if(q<0.||b<0.)return;
  float t=b-sqrt(q);vec3 n=(d*t-uC)/uR;float la=dot(n,uN),al=abs(la),lo=atan(dot(n,cross(uN,uP)),dot(n,uP)),foot=uPx*t/uR/max(dot(n,-d),.12)*.7;
  if(al>.30)return;float sd=lo<0.?7.:0.,back=uA*(1.-.05*vn(vec2(la*70.,sd)))-abs(lo),old=clamp(back/.9,0.,1.);
  /* hottest where it is still spreading, embers behind; they glimmer slowly */
  float on=smoothstep(0.,.012+foot,back),front=exp(-max(back,0.)/(.035+.07*uA)),n1=vn(vec2(lo*46.,sd+uT*.35)),n2=vn(vec2(lo*17.+3.,la*90.));
  float w=.0065,line=exp(-pow(al/max(w,foot),2.))*min(1.,w/foot);
  vec3 c=mix(vec3(1.5,.26,.035),vec3(3.6,1.9,.70),front)*line*(.30+.35*n1+1.5*front);
  /* the streets on either side catch */
  float wide=.010+.05*smoothstep(0.,.5,back),st=smoothstep(.50,.80,vn(vec2(lo*120.,la*170.))*.6+n2*.4);
  c+=vec3(1.7,.42,.06)*exp(-al/wide)*(st*.55+.10)*(.35+.65*front+.25*n1)*(1.-.45*old);
  /* and the light of it on the plating */
  c+=vec3(1.,.36,.08)*exp(-al/.05)*(.05+.16*front);c*=on*(1.+.9*smoothstep(.003,.02,foot));
  float p=length(n-uP);c+=vec3(3.2,1.7,.65)*exp(-p*p/(.00035+foot*foot))+vec3(1.4,.42,.08)*exp(-p*p/.004)*.5;o=vec4(c*uI,0.);}
`,
  };

  /* bolts, engine trails, torpedoes, sparks and fire: lines of light */
  O.bolts = {
    vs:
      COM +
      `
uniform vec4 uA[${NB}],uB[${NB}];out vec2 vU;flat out vec4 vC;
void main(){vec4 a=uA[gl_InstanceID],b=uB[gl_InstanceID];vU=vec2(0.);vC=vec4(0.);gl_Position=vec4(2.,2.,2.,1.);if(a.w<=0.)return;vec3 A=transpose(uBasis)*(a.xyz-vec3(uCam.xy,0.)),B=transpose(uBasis)*(b.xyz-vec3(uCam.xy,0.));
  float nz=-.03;if(A.z>nz&&B.z>nz)return;if(A.z>nz)A=mix(A,B,(A.z-nz)/(A.z-B.z));if(B.z>nz)B=mix(B,A,(B.z-nz)/(B.z-A.z));vec2 S=.5*uRes,p=A.xy/-A.z/uTan*S,q=B.xy/-B.z/uTan*S,m=q-p;float l=length(m);m=l>.01?m/l:vec2(1.,0.);
  vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1);float z=mix(A.z,B.z,c.x),w=a.w/-z/uTan.y*S.y,s=clamp(w,1.,uRes.y*.16)*3.5;vec2 P=mix(p,q,c.x)+m*(c.x*2.-1.)*s+vec2(-m.y,m.x)*(c.y*2.-1.)*s;gl_Position=vec4(P/S,0.,1.);
  float zn=.015,zf=140.;gl_Position.z=((-z*(zf+zn)-2.*zf*zn)/(zf-zn))/-z;
  vU=vec2(mix(-3.5,l/s*3.5+3.5,c.x),(c.y*2.-1.)*3.5);int k=int(b.w+.001);float g=fract(b.w+.001)*2.;if(g<.01)g=0.;vec3 K=k==0?vec3(.10,1.,.24):k==1?vec3(1.,.30,.16):k==2?vec3(.25,.60,1.):k==3?vec3(1.,.72,.45):vec3(1.,.50,.14);vC=vec4(K*min(1.,w)*(g>0.?g*1.8:1.)*(k<3&&uCalm>.5?min(1.,uRes.y*.012/(w*3.5)):1.),l/s*3.5);if(k==5)vC=vec4(g,fract(a.x*7.3),0.,-1.);}
`,
    fs:
      COM +
      `in vec2 vU;flat in vec4 vC;out vec4 o;void main(){
  /* a ball of fire, vC.x: how hot it still is */
  if(vC.a<0.){float h=vC.x;vec2 u=vU/3.;float r=length(u),f=vn(u*2.3+vC.y*40.+vec2(0.,h*2.))*.62+vn(u*5.7-vC.y*17.+vec2(h*3.,0.))*.38,D=smoothstep(1.,.30,r+(f-.5)*1.15)*smoothstep(1.15,.9,r),T=D*(.35+.75*h)*(.6+.8*f);
    o=vec4(mix(mix(vec3(.42,.04,.008),vec3(2.1,.62,.10),smoothstep(.12,.45,T)),vec3(3.,2.2,1.2),smoothstep(.55,.95,T))*D*smoothstep(0.,.35,h),0.);return;}
  float x=max(max(-vU.x,vU.x-vC.a),0.),r=sqrt(x*x+vU.y*vU.y);o=vec4(vC.rgb*(exp(-r*r*.9)*2.6+exp(-r*1.5)*.7)*smoothstep(3.5,2.4,r)+vec3(2.2)*max(vC.r,max(vC.g,vC.b))*exp(-r*r*5.),0.);}`,
  };

  /* ---- the flight ---- */
  const add = (a, b, k) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k],
    sub = (a, b) => add(a, b, -1),
    mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
    len = (a) => Math.sqrt(dot(a, a)),
    norm = (a) => mul(a, 1 / (len(a) || 1));
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x)),
    ease = (x) => {
      x = clamp(x, 0, 1);
      return x * x * x * (x * (x * 6 - 15) + 10);
    },
    mix = (a, b, k) => a + (b - a) * k;
  /* the turn (yaw, pitch, roll) that looks along l with u up, the way the engine counts them */
  function turnOf(l, u) {
    const p = Math.asin(clamp(l[1], -1, 1)),
      y = Math.atan2(-l[0], -l[2]),
      b = mul(l, -1),
      r = [Math.cos(y), 0, -Math.sin(y)],
      U = cross(b, r);
    return { yaw: y, pitch: p, roll: Math.atan2(-dot(u, r), dot(u, U)) };
  }
  const axes = (o) => {
    const cy = Math.cos(o.yaw),
      sy = Math.sin(o.yaw),
      cp = Math.cos(o.pitch),
      sp = Math.sin(o.pitch),
      b = [sy * cp, -sp, cy * cp],
      r = [cy, 0, -sy],
      u = cross(b, r),
      c = Math.cos(o.roll),
      s = Math.sin(o.roll);
    return { look: mul(b, -1), up: add(mul(u, c), r, -s) };
  };

  /* from the middle of station p to height y, in the engine's measure */
  const reach = (p, y) => (p.r * (R + y)) / HULL;
  /* from: the pose we are in. p: the station. */
  function start(w, p, from, seed) {
    const a = axes(from),
      v = sub(from.p, p.pos),
      n = p.n,
      u = norm(add(v, n, -dot(v, n)));
    let f = cross(n, u);
    if (dot(f, a.up) < 0) f = mul(f, -1);
    w.run = {
      p: p,
      u: u,
      f: f,
      x: cross(f, u),
      from: from,
      look: a.look,
      up: a.up,
      off: sub(from.p, add(p.pos, u, len(v))),
      a: 0,
      h: (len(v) / p.r) * HULL - R,
      x0: 0,
      y: 1e9,
      D: 0,
      roll: 0,
      yaw: 0,
      pitch: -1.5,
      k: 0,
      stage: 'in',
      in_: 0,
      slots: [],
      shots: [],
      seed: seed || 1,
      dice: (seed || 1) + 7919,
      n: 0,
      gun: 0,
      hit: 0,
      end: 1e6,
      out: 0,
      torp: null,
      ships: 0,
      pulse: 0,
      vx: 0,
      vy: 0,
      burn: 0,
      fl: [],
      sp: [],
      speed: CRUISE,
      lastk: 0,
      fleet: FORM.map((q) => ({ x: q[0], y: -0.8, z: 9, roll: 0 })),
      bombs: [],
      drop: 0,
    };
    w.run.y = w.run.h;
    w.run.y0 = w.run.h;
    /* when our own globe takes over; the turn to fly along the surface is done by then, so both pictures have one camera */
    w.run.T = Math.max(2.5, 1.7 + Math.max(0, w.run.h - JIN * R) / VTOP);
    w.run.j = JOIN;
    return w.run;
  }
  const rnd = (r) => {
    r.seed = (r.seed * 48271) % 2147483647;
    return r.seed / 2147483647;
  };
  /* a stream of its own for shots and sparks: there are more of them in one form than in the other, and the trench must be the
     same in both */
  const luck = (r) => {
    r.dice = (r.dice * 48271) % 2147483647;
    return r.dice / 2147483647;
  };
  /* the safe line through each kind of obstacle; FORM: where the wingmen fly from it (x, y, and how far ahead) */
  const LIVE = {
      0: [0, -0.86],
      1: [0, -1.06],
      2: [0, -0.58],
      3: [0.5, -0.86],
      4: [-0.5, -0.86],
      5: [0, -0.86],
      6: [0, -0.9],
    },
    LOOK = 8.5;
  const FORM = [
    [-0.34, 0.06, -3.4, 0],
    [0.36, 0.15, -5.4, 2],
    [-0.05, 0.24, -8.2, 4],
  ];
  /* The wingmen know the trench: the way of each is laid from one obstacle to the next, level while it passes one and one
     smooth curve in between, so speed and turning never jump. Each starts its curve a little after the one before it */
  const place = (k, i) => {
    const F = FORM[i],
      sp = k === 3 || k === 4 || k === 6 ? 0.25 : k ? 0.45 : 1;
    return [LIVE[k][0] + F[0] * sp, LIVE[k][1] + (k === 6 ? -0.04 : F[1] * sp)];
  };
  const way = (r, i, s) => {
    let a = null,
      b = null;
    for (const q of r.slots) {
      if (q.s <= s) a = q;
      else {
        b = q;
        break;
      }
    }
    const A = place(a ? a.k : 0, i),
      B = b ? place(b.k, i) : place(0, i),
      u = a ? ease((s - a.s - 1.05 - 0.4 * i) / 7.1) : 1;
    return [mix(A[0], B[0], u), mix(A[1], B[1], u)];
  };
  const aim = (r, s) => {
    for (let i = 0; i < r.slots.length; i++) {
      const q = r.slots[i].s - s;
      if (q > -0.6 && q < LOOK) return r.slots[i].k;
      if (q >= LOOK) break;
    }
    return 0;
  };
  /* a flash of light at a place in the trench, and sparks from it */
  function flash(r, p, c, a, n) {
    r.fl.push({ x: p[0], y: p[1], s: r.D - p[2], c: c, a: a });
    if (r.fl.length > NL) r.fl.shift();
    for (let i = 0; i < n && r.sp.length < 18; i++) {
      const v = norm([luck(r) - 0.5 - p[0] * 0.4, luck(r) * 0.9 + 0.1, luck(r) - 0.5]);
      r.sp.push({ p: p.slice(), v: mul(v, 1.2 + 3.2 * luck(r)), l: 0.25 + 0.3 * luck(r) });
    }
  }
  /* How fast the fire runs round the station, radians a second to either side: a crawl while we climb out, then faster and
     faster, so that it has come most of the way round when the station blows */
  const SLOW = 0.008,
    ROUND = 2.1;
  function creep(r) {
    if (r.stage !== 'out') return SLOW;
    const all = back(r) * REST,
      t = Math.min(r.out, all);
    return SLOW + (2 * t * (ROUND - r.arc0 - SLOW * all)) / (all * all);
  }
  /* one step on */
  function step(w, dt, t, calm) {
    const r = w.run,
      fx = w.fx,
      look = calm ? GLARE.calm : GLARE.full;
    r.calm = !!calm;
    r.a += dt;
    r.hit *= Math.exp(-dt / 0.5);
    /* the lights swell once a second, well under the three a second that nothing here may pass */
    r.pulse = Math.exp(-(r.a % 1) / 0.16);
    if (r.burn > 0) {
      r.burn += dt;
      r.arc = (r.arc || 0) + dt * creep(r);
    }
    if (r.stage === 'out') {
      /* back to where we came in. On the way there the weapon charges, and goes wrong while it does: cracks run over the hull, and
         instead of a shot the station blows up, as we come to rest. After that the time to watch it stands */
      r.out += dt;
      r.rest = r.out >= back(r);
      r.k = Math.max(0, r.k - dt / 0.7);
      if (r.k > 0) follow(w, r);
      if (fx.over < 0) {
        fx.until = Math.max(fx.until, t + 3);
        if (!r.fired && r.out >= back(r) * REST - BLOW - SHOT) {
          r.fired = t;
          fx.fire = t;
        }
        if (r.fired && r.out >= back(r) * REST - BLOW) {
          fx.over = t;
          fx.until = t + 8;
        }
      }
      return;
    }
    fx.until = t + 3;
    const near = r.in_ > 0 || (r.y < JIN * R && r.a >= r.T);
    if (near && !r.in_) r.j = Math.max(0.1, r.y / R);
    if (near) {
      r.k = Math.min(1, r.k + dt / 0.8);
      r.in_ += dt;
    }
    /* down: at the top speed at first, so that it takes its time to grow; then slowing, the height falling by the same share
       every second, so each second shows as much that is new as the last */
    const pace = Math.min(PACE, VTOP / Math.max(1, r.y)) * ease(r.a / 3.4);
    const speed = CRUISE + Math.min(120, Math.max(0, r.y) * 0.22) * ease(r.in_ / 2.5);
    if (near) r.D += speed * dt;
    r.speed = speed;
    /* over the surface, how far we have flown is also how far round the station we are: the engine's picture of it must agree */
    if (near && r.y > 1) {
      const q = (speed * dt) / R,
        u = r.u,
        f = r.f;
      r.u = norm(add(mul(u, Math.cos(q)), f, Math.sin(q)));
      r.f = norm(add(mul(f, Math.cos(q)), u, -Math.sin(q)));
    }
    const first = Math.floor(r.D / GAP);
    while (r.slots.length && r.slots[0].n < first - 1) r.slots.shift();
    while (r.slots.length < SL) {
      const n = r.slots.length ? r.slots[r.slots.length - 1].n + 1 : first - 1,
        s = n * GAP + 6;
      let k = 0;
      /* nothing is made near us: a new one is always the farthest, in the haze */
      if (near && r.y < 30 && s < r.end - 17 && rnd(r) > 0.12) {
        k = 1 + Math.floor(rnd(r) * 6);
        if (k === r.lastk) k = (k % 6) + 1;
        r.lastk = k;
      }
      r.slots.push({
        n: n,
        s: s,
        k: k,
        side: rnd(r) < 0.5 ? -1 : 1,
        id: Math.floor(rnd(r) * 9999),
        fl: 0,
      });
    }
    if (r.y < -0.35 && r.stage === 'in') {
      r.stage = 'trench';
      r.j = JOIN;
      r.in2 = 0;
    }
    if (r.stage === 'trench') {
      r.in2 += dt;
      r.ships = Math.min(1, r.ships + dt / 3.5);
      /* the end goes beyond everything already standing, so nothing has to be taken away */
      if (r.in2 > 5) {
        r.end = r.slots[r.slots.length - 1].s + 13;
        r.stage = 'end';
      }
    }
    const rem = r.end - r.D;
    if (r.stage === 'end' && rem < 9) {
      // over the top, and up
      r.vy =
        Math.max(0, r.vy) + dt * (3.2 + 0.72 * Math.max(0, r.vy) * (1 - Math.min(1, r.vy / 260)));
      r.y += r.vy * dt;
      const dip = Math.acos(R / (R + Math.max(0, r.y))),
        kk = ease(clamp(Math.log(Math.max(1, r.y) / 1.5) / Math.log(14), 0, 1));
      const want = mix(Math.min(0.22, Math.atan2(r.vy, speed) * 0.8), 0.04 - dip, kk);
      r.pitch += (want - r.pitch) * (1 - Math.exp(-dt * 3.2));
      r.x0 *= Math.exp(-dt * 2);
      r.vx = 0;
      r.yaw *= Math.exp(-dt * 2);
      r.roll += (0.22 * Math.sin(Math.PI * kk) - r.roll) * (1 - Math.exp(-dt * 2));
      if (r.y >= JOIN * R) {
        r.stage = 'out';
        r.out = 0;
        r.vk = r.vy / HULL;
        r.y = JOIN * R;
        home(w, r);
      }
    } else if (r.y > 1) {
      const y0 = r.y;
      r.y += (LIVE[0][1] - r.y) * (1 - Math.exp(-dt * pace));
      r.vy = dt > 0 ? Math.max(-2.2, (r.y - y0) / dt) : r.vy;
      const e = clamp(Math.log(Math.max(0.4, r.y) / 0.4) / Math.log((JOIN * R) / 0.4), 0, 1.3),
        want = -mix(0.07, 1.12, Math.pow(e, 1.15));
      r.pitch = r.in_ > 0 ? r.pitch + (want - r.pitch) * (1 - Math.exp(-dt * 3)) : want;
      r.roll += (0.05 * Math.sin(r.a * 0.9) - r.roll) * (1 - Math.exp(-dt * 3));
    } else {
      /* in the trench the craft has weight: it is pulled toward the safe line, leans into the move and noses along its path */
      const k = aim(r, r.D),
        tx = LIVE[k][0],
        ty = LIVE[k][1],
        W = 4,
        h = Math.min(dt, 0.05);
      r.vx += (W * W * (tx - r.x0) - 2 * W * r.vx) * h;
      r.x0 += r.vx * h;
      r.vy += (W * W * (ty - r.y) - 2 * W * r.vy) * h;
      r.y += r.vy * h;
      r.roll += (-r.vx * 0.3 + 0.04 * Math.sin(r.a * 0.9) - r.roll) * (1 - Math.exp(-dt * 6));
      r.yaw += (-r.vx * 0.085 - r.yaw) * (1 - Math.exp(-dt * 4));
      const want = clamp((r.vy / speed) * 1.1, -0.5, 0.4) - 0.025 - 0.05 * clamp(r.y + 0.86, 0, 2);
      r.pitch += (want - r.pitch) * (1 - Math.exp(-dt * 3.5));
    }
    /* the wingmen keep their own safe lines, further on; each pulls up and away once the last obstacle is behind it */
    r.fleet.forEach((q, i) => {
      const F = FORM[i],
        z0 = r.ships > 0 ? mix(4, F[2], ease(r.ships)) : 9;
      if (r.stage === 'end' && rem + z0 < 11.5) q.peel = (q.peel || 0) + dt;
      const pl = q.peel || 0,
        g = (pl * pl * pl) / (pl + 0.5), // from rest, gently
        z = z0 - g * 2,
        S = r.D - z,
        e = 0.12,
        p0 = way(r, i, S - e),
        p1 = way(r, i, S),
        p2 = way(r, i, S + e),
        /* across: how fast, and how hard it turns. It banks for both */
        vx = ((p2[0] - p0[0]) / (2 * e)) * CRUISE,
        ax = ((p2[0] - 2 * p1[0] + p0[0]) / (e * e)) * CRUISE * CRUISE;
      q.x = p1[0] + 0.035 * Math.sin(r.a * 0.9 + F[3]);
      q.y = p1[1] + 0.025 * Math.sin(r.a * 1.15 + F[3] * 1.7);
      q.z = pl > 3 ? 9 : z;
      q.roll =
        -vx * 0.32 -
        ax * 0.06 +
        0.07 * Math.sin(r.a * 0.8 + F[3]) +
        ease(pl / 1.6) * (F[0] < 0 ? 1 : -1);
      q.up = g * 2.6;
      q.side = (F[0] < 0 ? -1 : 1) * g * 0.5;
    });
    /* the guns on the rim. In the calm form about once a second, and not while the wingmen come in: a bolt lights a place as it passes and
       again as it strikes, and the pillars and engines add theirs */
    r.gun -= dt;
    r.slots.forEach((s) => {
      s.fl *= Math.exp(-dt / 0.12);
    });
    if (r.y < 3 && r.stage !== 'end' && r.gun <= 0 && !(r.in2 < look.wait)) {
      const c = r.slots.filter((s) => s.s + 5 - r.D > 9 && s.s + 5 - r.D < 40);
      r.gun = look.gun + look.more * luck(r);
      if (c.length) {
        const s = c[Math.floor(luck(r) * c.length)],
          q = -(s.s + 5 - r.D),
          from = [s.side * 1.05, 0.22, q + 0.4];
        let to;
        /* most strike the floor or a wall ahead of us; some pass close */
        if (luck(r) < 0.62 && r.y < 0) {
          const z = -(2.5 + 6 * luck(r));
          to =
            luck(r) < 0.5 ? [luck(r) * 1.5 - 0.75, FLOOR, z] : [-s.side, -1.5 + 1.1 * luck(r), z];
        } else
          to = [
            clamp(r.x0 + (luck(r) < 0.5 ? -1 : 1) * (0.22 + 0.3 * luck(r)), -0.9, 0.9),
            r.y + (luck(r) - 0.35) * 0.5,
            1,
          ];
        to[2] -= ((speed * len(sub(to, from))) / 34) * 0.8; // where that place will be when the bolt gets there
        r.shots.push({ p: from, v: mul(norm(sub(to, from)), 34), c: 0, l: 1.5, w: 0.011 });
        s.fl = 1;
        flash(r, from, [0.25, 1, 0.4], 0.5, 0);
      }
    }
    /* The two outer wingmen take turns to drop a bomb on the floor between two obstacles, one every four seconds: a single
       strong hit each time, never a series */
    r.drop -= dt;
    /* not while one of the bright rings goes by: together they would be a series of flashes */
    const ring = r.slots.some((c) => c.k === 5 && c.s > r.D - 0.5 && c.s < r.D + 7);
    if (r.ships > 0.9 && r.drop <= 0 && rem > 32 && !ring) {
      const i = 1 + ((r.dropped || 0) % 2),
        q = r.fleet[i],
        S = r.D - q.z,
        s = r.slots.find((c) => c.s + 5 > S + 4.2);
      if (s && s.s + 5 < S + 4.9) {
        r.dropped = (r.dropped || 0) + 1;
        r.drop = 3;
        r.bombs = r.bombs.filter((b) => b.n % TL !== r.dropped % TL);
        r.bombs.push({
          n: r.dropped,
          t: 0,
          a: [q.x, q.y - 0.03, S + 0.1],
          b: [q.x * 0.5 + (i === 1 ? -0.3 : 0.3), FLOOR + 0.03, s.s + 5],
        });
      }
    }
    r.bombs = r.bombs.filter((b) => {
      const was = b.t;
      b.t += dt;
      if (was < FALL && b.t >= FALL)
        for (let i = 0; i < look.sparks; i++) {
          const an = ((i + luck(r)) * 2 * Math.PI) / look.sparks,
            v = 1.4 + 2.2 * luck(r);
          r.sp.push({
            p: [b.b[0], b.b[1] + 0.05, r.D - b.b[2]],
            v: [Math.cos(an) * v * 0.6, 1.1 + 1.7 * luck(r), Math.sin(an) * v],
            l: 0.5 + 0.5 * luck(r),
          });
        }
      return b.t < FALL + 3 && b.b[2] > r.D - 4;
    });
    if (r.stage === 'end' && !r.torp && rem < 20.3) {
      r.torp = true;
      [-0.07, 0.07].forEach((x) =>
        r.shots.push({
          p: [r.x0 + x, r.y - 0.12, -0.6],
          v: [0, 0, -18.2],
          c: 3,
          l: 0.9,
          w: 0.024,
          torp: 1,
        }),
      );
    }
    r.shots = r.shots.filter((s) => {
      s.p = add(s.p, s.v, dt);
      if (!s.torp) s.p[2] += speed * dt;
      if (s.torp) {
        const k = 1 - Math.exp(-dt * 4);
        s.p[0] += (0 - s.p[0]) * k;
        s.p[1] += (-0.86 - s.p[1]) * k;
        if (-s.p[2] > rem + 0.2) {
          if (!r.burn) {
            r.hit = 1;
            r.burn = 0.001;
            flash(r, [0, -0.86, -rem + 0.3], [1, 0.6, 0.25], 3, 14);
          }
          return false;
        }
        return true;
      }
      if (s.p[1] < FLOOR + 0.02 || (Math.abs(s.p[0]) > 0.985 && s.p[1] < 0)) {
        if (s.p[2] < 1) {
          s.p[0] = clamp(s.p[0], -0.98, 0.98);
          s.p[1] = Math.max(s.p[1], FLOOR + 0.02);
          flash(r, s.p, [0.25, 1, 0.4], look.strike, 4);
        }
        return false;
      }
      return s.p[2] < 3 && s.p[2] > -80;
    });
    r.fl.forEach((q) => {
      q.a *= Math.exp(-dt / 0.16);
    });
    r.sp = r.sp.filter((q) => {
      q.p = add(q.p, q.v, dt);
      q.p[2] += speed * dt;
      q.v[1] -= 2.5 * dt;
      q.l -= dt;
      return q.l > 0 && q.p[2] < 2;
    });
    if (r.burn > 0 && r.burn < 2.5 && r.sp.length < 14 && luck(r) < dt * 14) {
      const v = norm([luck(r) - 0.5, luck(r) - 0.5, 0.9]);
      r.sp.push({ p: [0, -0.86, -rem + 0.2], v: mul(v, 3 + 5 * luck(r)), l: 0.3 + 0.3 * luck(r) });
    }
  }
  /* the way back from over the station to where we were when it began, looking straight on: one curve that
     starts at the speed we leave with and stops there, pushed aside from anything it would pass too close to */
  const back = (r) => r.home.t;
  const curve = (h, u) => {
    /* no turn or stop that can be felt at either end */
    const u3 = u * u * u,
      u4 = u3 * u,
      u5 = u4 * u,
      far = 10 * u3 - 15 * u4 + 6 * u5;
    return add(add(mul(h.a, 1 - far), h.v, (u - 6 * u3 + 8 * u4 - 3 * u5) * h.t), h.b, far);
  };
  /* round something in the way, without a jolt at either end */
  const aside = (u) => Math.pow(4 * u * (1 - u), 3);
  function home(w, r) {
    const p = r.p,
      a = add(p.pos, r.u, reach(p, JOIN * R)),
      c = local(r),
      loc = (v) => add(add(mul(r.x, v[0]), r.u, v[1]), r.f, -v[2]);
    const h = (r.home = {
      a: a,
      v: mul(r.u, r.vk * p.r),
      b: r.from.p,
      look: loc(c.look),
      up: loc(c.up),
      side: [0, 0, 0],
      t: clamp((1.35 * len(sub(a, r.from.p))) / ((VTOP / HULL) * p.r), 9, 18),
    });
    const all = [{ pos: p.pos, r: p.r * 1.25 }].concat(
      (w.bodies || []).map((b) => ({ pos: b.pos, r: b.r * 1.15 + 0.3 })),
    );
    for (let n = 0; n < 6; n++) {
      let worst = null,
        deep = 0;
      for (let i = 1; i < 24; i++) {
        const u = i / 24,
          q = add(curve(h, u), h.side, aside(u));
        all.forEach((b) => {
          const d = sub(q, b.pos),
            e = b.r - len(d);
          if (e > deep) {
            deep = e;
            worst = d;
          }
        });
      }
      if (!worst) break;
      h.side = add(h.side, norm(worst), deep * 1.3 + 0.2);
    }
    r.arc0 = r.arc || 0;
    /* where the port is on the station: it goes on burning */
    const an = (r.end - r.D) / R;
    r.port = norm(add(mul(r.u, Math.cos(an)), r.f, Math.sin(an)));
  }
  /* where the engine's own camera is while it is the one drawing */
  function pose(w) {
    const r = w.run,
      p = r.p,
      loc = (v) => add(add(mul(r.x, v[0]), r.u, v[1]), r.f, -v[2]);
    if (r.stage === 'out') {
      const h = r.home,
        b = r.out,
        BK = h.t,
        u = clamp(b / BK, 0, 1),
        late = Math.max(0, b - BK),
        d = ease(late / 6);
      let at = add(curve(h, u), h.side, aside(u));
      /* settled, a slow drift so the picture is never still */
      at = add(
        at,
        [
          0.1 * Math.sin(late * 0.08),
          0.05 * Math.sin(late * 0.06),
          -0.14 * (1 - Math.cos(late * 0.05)),
        ],
        d,
      );
      const to = norm(sub(p.pos, at)),
        k1 = ease(b / 4),
        k2 = ease((b - BK * 0.4) / (BK * 0.52));
      let l = norm(add(mul(h.look, 1 - k1), to, k1));
      l = norm(add(mul(l, 1 - k2), [0, 0, -1], k2));
      const k3 = ease(b / 8),
        o = turnOf(l, norm(add(mul(h.up, 1 - k3), [0, 1, 0], k3)));
      o.p = at;
      return o;
    }
    const e = ease(r.a / r.T),
      at = add(add(p.pos, r.u, reach(p, r.y)), r.off, 1 - e),
      c = local(r),
      l = loc(c.look),
      u = loc(c.up);
    /* first it is held in the middle of the picture, then we tip over to fly along it */
    const to = norm(sub(p.pos, at)),
      m = ease(r.a / 1.8),
      aim_ = norm(add(mul(r.look, 1 - m), to, m));
    const o = turnOf(norm(add(mul(aim_, 1 - e), l, e)), norm(add(mul(r.up, 1 - e), u, e)));
    o.p = at;
    return o;
  }
  /* while our globe fades out on the way back, its camera is the engine's: over the same spot, looking the same way */
  function follow(w, r) {
    const p = r.p,
      o = pose(w),
      v = sub(o.p, p.pos),
      side = dot(v, r.x),
      up = add(v, r.x, -side),
      a = Math.atan2(dot(up, r.f), dot(up, r.u)),
      u = r.u,
      f = r.f,
      c = axes(o),
      to = (q) => [dot(q, r.x), dot(q, r.u), -dot(q, r.f)];
    r.x0 = (side / p.r) * HULL;
    r.y = (len(up) / p.r) * HULL - R;
    r.D += a * R;
    r.u = add(mul(u, Math.cos(a)), f, Math.sin(a));
    r.f = add(mul(f, Math.cos(a)), u, -Math.sin(a));
    r.cam = { look: to(c.look), up: to(c.up) };
  }
  const local = (r) => r.cam || axes({ yaw: r.yaw, pitch: r.pitch, roll: r.roll });

  /* draw it: false when the engine should draw the place by itself */
  const A = new Float32Array(NB * 4),
    B = new Float32Array(NB * 4);
  let n = 0;
  const put = (a, b, wd, k, g) => {
    if (n < NB) {
      A.set([a[0], a[1], a[2], wd], n * 4);
      B.set([b[0], b[1], b[2], k + (g ? clamp(g, 0.02, 0.98) * 0.5 : 0)], n * 4);
      n++;
    }
  };
  /* the port still burning, over the engine's picture of the station, until it goes */
  function scar(K, s, r) {
    const w = s.world,
      fx = w.fx,
      gone = fx.over >= 0 && s.lt > fx.over + BLOW + 0.1;
    if (gone || !r.port) return false;
    const gl = K.gl,
      T = K.T(),
      res = K.size(),
      o = pose(w),
      sw = s.sway || 0,
      t = s.lt,
      p = r.p;
    const c = axes({
      yaw: 0.022 * Math.sin(t * 0.11) * sw + o.yaw,
      pitch: 0.013 * Math.sin(t * 0.083 + 1) * sw + o.pitch,
      roll: 0.012 * Math.sin(t * 0.06) * sw + o.roll,
    });
    const cam = add(o.p, [0.05 * Math.sin(t * 0.09) * sw, 0.03 * Math.sin(t * 0.07) * sw, 0], 1),
      rt = norm(cross(c.look, c.up)),
      up = cross(rt, c.look);
    K.place();
    const tan = K.lens(1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f);
    gl.viewport(0, 0, res[0], res[1]);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    const bs = new Float32Array([].concat(rt, up, mul(c.look, -1)));
    if (
      K.use(K.prog('ember'), {
        uBasis: bs,
        uTan: tan,
        uRes: res,
        uPx: (2 * tan[1]) / res[1],
        uT: t,
        uC: sub(p.pos, cam),
        uN: p.n,
        uP: r.port,
        uR: p.r,
        uA: r.arc,
        uI: 1 + (fx.over >= 0 ? 0.8 * ease((s.lt - fx.over) / BLOW) : 0),
      })
    )
      K.full();
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.disable(gl.BLEND);
    return true;
  }
  function scene(K, s) {
    const w = s.world,
      r = w.run;
    if (!r) return false;
    const look = r.calm ? GLARE.calm : GLARE.full;
    /* the station stops turning, and the camera's idle sway dies away before we take over and comes back after */
    if (!r.still) {
      r.still = true;
      r.p.phase += s.lt * r.p.spin;
      r.p.spin = 0;
    }
    s.sway *=
      r.stage === 'in' ? 1 - ease(r.a / r.T) : r.stage === 'out' ? ease((r.out - 0.8) / 2.5) : 0;
    if (r.k <= 0) return r.stage === 'out' ? scar(K, s, r) : false;
    const gl = K.gl,
      T = K.T(),
      res = K.size(),
      W = res[0],
      H = res[1],
      prog = ['surface', 'trench', 'bolts'].map(K.prog);
    if (r.k < 1) {
      K.place();
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.scene.f);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.mix.f);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    /* the camera twice: turned the way the sky counts, and the way the trench does */
    const c = local(r),
      rt = norm(cross(c.look, c.up)),
      up = cross(rt, c.look),
      g = (v) => add(add(mul(r.x, v[0]), r.u, v[1]), r.f, -v[2]),
      cols = (l) => {
        const b = mul(l[2], -1);
        return new Float32Array([].concat(l[0], l[1], b));
      };
    const mine = cols([rt, up, c.look]),
      sky = cols([g(rt), g(up), g(c.look)]),
      tan = K.lens(1 + 0.12 * clamp(1 - r.y / 30, 0, 1)),
      px = (2 * tan[1]) / H,
      low = clamp(1 - Math.log(Math.max(1, r.y) / 3) / Math.log(60), 0, 1),
      sun = w.suns[0];
    const L0 = K.key(w),
      L1 = norm([dot(L0, r.x), dot(L0, r.u), -dot(L0, r.f)]),
      L = norm(add(mul(L1, 1 - low), [0.8, 0.36, 0.3], low)),
      light = sun.light.map((x) =>
        mix(x, 0.62 * Math.max(sun.light[0], sun.light[1], sun.light[2]), low * 0.5),
      );
    const ms = K.msaa();
    gl.bindFramebuffer(gl.FRAMEBUFFER, ms ? ms.f : T.scene.f);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    K.sky(sky, tan);
    const V = {
      uBasis: mine,
      uTan: tan,
      uRes: [W, H],
      uCam: [r.x0, r.y, 0],
      uL: L,
      uSun: light,
      uAmbC: w.amb,
      uT: s.lt,
      uD: r.D,
      uPx: px,
      uPulse: r.pulse,
      uFog: 0.03 * clamp(1 - Math.log(Math.max(1, r.y)) / Math.log(40), 0, 1),
      uBlur: r.y < 20 ? r.speed * 0.0016 : 0,
      uEnd: r.end,
      uBurn: r.burn,
      uRun: (r.arc || 0) * R,
      uCalm: r.calm ? 1 : 0,
      uStar: 0.25 + 0.75 * low,
      uLow: low,
    };
    /* 1 where the engine's picture ends, 0 once all the detail is out: the biggest plates first, then ever smaller ones */
    const far = clamp(Math.log(Math.max(1, r.y) / 45) / Math.log((r.j * R) / 45), 0, 1),
      M = K.rot(r.p),
      into = (v) => [
        M[0] * v[0] + M[3] * v[1] + M[6] * v[2],
        M[1] * v[0] + M[4] * v[1] + M[7] * v[2],
        M[2] * v[0] + M[5] * v[1] + M[8] * v[2],
      ];
    V.uFar = far;
    V.uGrow = Math.pow(300, far * far);
    V.uSt = new Float32Array([].concat(into(r.x), into(r.u), into(mul(r.f, -1))));
    V.uNoise = K.noise;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const globe = () => {
      if (K.use(prog[0], V)) K.full();
    };
    if (r.y >= 70) globe();
    else {
      const ob = new Float32Array(SL * 4),
        tu = new Float32Array(SL * 4),
        sh = new Float32Array(12),
        fl = new Float32Array(NL * 4),
        fc = new Float32Array(NL * 3),
        tl = new Float32Array(TL * 4),
        tc = new Float32Array(TL * 3),
        bb = new Float32Array(TL * 4).fill(-1);
      const bombs = r.bombs.map((b) => {
        const u = Math.min(1, b.t / FALL),
          at = (v) => [
            mix(b.a[0], b.b[0], v),
            mix(b.a[1], b.b[1], v * v),
            r.D - mix(b.a[2], b.b[2], v),
          ];
        return { i: b.n % TL, p: at(u), was: at(Math.max(0, u - 0.22)), age: b.t - FALL, t: b.t };
      });
      bombs.forEach((b) => {
        const hit = b.age >= 0,
          up = hit ? 0.3 : 0;
        tl.set(
          [
            b.p[0],
            b.p[1] + up,
            b.p[2],
            look.bomb *
              (hit
                ? 8 * Math.exp(-b.age / 0.22) + 3 * Math.exp(-b.age / 0.65)
                : 3.2 * ease(b.t / 0.3)),
          ],
          b.i * 4,
        );
        tc.set([1, 0.5, 0.18], b.i * 3);
        if (hit) bb.set([b.p[0], FLOOR, b.p[2], b.age], b.i * 4);
      });
      r.shots
        .filter((q) => q.torp)
        .forEach((q, i) => {
          const a = look.torp * ease((-0.8 - q.p[2]) / 9) * (1.6 - 0.5 * q.p[2]);
          tl.set([q.p[0], q.p[1], q.p[2], a], i * 4);
          tc.set([1, 0.66, 0.36], i * 3);
        });
      r.slots.forEach((q, i) => {
        ob.set([q.s, q.k, q.id, 0], i * 4);
        tu.set([q.s + 5, q.s + 5 < r.end - 6 ? q.side * 1.22 : 0, q.fl, 0], i * 4);
      });
      const fly = r.fleet.map((q) => [q.x + (q.side || 0), q.y + (q.up || 0), q.z, q.roll]);
      fly.forEach((q, i) => sh.set(q, i * 4));
      r.fl.forEach((q, i) => {
        fl.set([q.x, q.y, -(q.s - r.D), q.a], i * 4);
        fc.set(q.c, i * 3);
      });
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      const near = clamp((70 - r.y) / 44, 0, 1),
        U = Object.assign(
          {
            uOb: ob,
            uTu: tu,
            uShip: sh,
            uHit: r.hit,
            uFl: fl,
            uFc: fc,
            uTl: tl,
            uTc: tc,
            uBb: bb,
            uNear: near,
          },
          V,
        );
      const blocks = (pass) => {
        if (!K.use(prog[1], Object.assign({ uPass: pass }, U))) return;
        gl.bindVertexArray(K.empty);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 36, COUNT);
      };
      /* the globe is dear: once the blocks are solid they go first, and it is worked out only where it can be seen */
      if (near >= 1) blocks(1);
      gl.depthMask(false);
      globe();
      gl.depthMask(true);
      blocks(near >= 1 ? 2 : 0);
      gl.depthMask(false);
      gl.blendFunc(gl.ONE, gl.ONE);
      A.fill(0);
      B.fill(0);
      n = 0;
      if (r.ships > 0)
        fly.forEach((q) => {
          if (q[2] < 2)
            [-0.05, 0.05].forEach((x) => {
              const a = [q[0] + x * Math.cos(q[3]), q[1] + 0.006 + x * Math.sin(q[3]), q[2] + 0.16];
              put(a, add(a, [0, 0, 0.2], 1), 0.0055, 2);
            });
        });
      bombs.forEach((b) => {
        if (b.age < 0) {
          put(b.p, b.was, 0.02, 3);
          return;
        }
        const x = clamp(b.age / 1.1, 0, 1),
          up = [b.p[0], b.p[1] + 0.1 + 0.34 * ease(x), b.p[2]];
        if (x < 1)
          put(up, up, (look.ball * (0.13 + 0.42 * (1 - Math.exp(-b.age * 4.5)))) / 3, 5, 1 - x);
        if (b.age < 0.3) put(b.p, b.p, 0.16 * look.ball, 3, 1 - b.age / 0.3);
      });
      r.shots.forEach((q) =>
        put(
          q.p,
          sub(q.p, mul(norm(q.v), q.l)),
          q.w,
          q.c,
          q.torp && r.calm ? 0.1 + 0.45 * ease(-q.p[2] / 9) : 0, // calm: leaving us they are no flash of their own
        ),
      );
      r.fl.forEach((q) => {
        if (q.a > 0.03) {
          const p = [q.x, q.y, -(q.s - r.D)];
          put(p, p, 0.03 + 0.05 * Math.min(1, q.a), q.c[1] > 0.9 ? 0 : 3, Math.min(1, q.a));
        }
      });
      r.sp.forEach((q) => put(q.p, sub(q.p, mul(q.v, 0.05)), 0.005, 4, Math.min(1, q.l * 4)));
      if (r.burn > 0) {
        const z = -(r.end - r.D),
          b = Math.min(1, r.burn);
        put([0, -0.86, z + 0.1], [0, -0.86, z + 0.1 + 1.6 * b], 0.1 + 0.1 * b, 4, 0.9);
        put([0, -0.86, z + 0.2], [0, -0.8, z + 0.2], 0.5 * r.hit + 0.22 * b, 3);
      }
      if (n && K.use(prog[2], Object.assign({ uA: A, uB: B }, V))) {
        gl.bindVertexArray(K.empty);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      }
      gl.disable(gl.DEPTH_TEST);
    }
    if (ms) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.f);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.scene.f);
      gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.f);
    if (r.k < 1) {
      const k = 1 - ease(r.k);
      gl.blendColor(k, k, k, k);
      gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
      if (K.use(K.copy, { uTex: T.mix.t, uRes: [W, H] })) K.full();
    }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(true);
    return true;
  }
  window.WARPRUN = { start, step, pose, scene };
})();
