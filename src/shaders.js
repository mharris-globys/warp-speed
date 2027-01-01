/* Every GLSL program except the warps (warps.js) and the set pieces (objects.js). Raw WebGL2, no library. */
/*! The trail layer adapts the particle hash, palette and two-depth projection of
   github.com/ckorhonen/warp-drive, used under this licence:

MIT License

Copyright (c) 2026 ckorhonen

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
(function () {
  const HEAD =
    '#version 300 es\nprecision highp float;precision highp int;precision highp sampler3D;precision highp samplerCube;precision highp sampler2D;\n#define TAU 6.28318530718\n';

  const VS_FULL =
    HEAD +
    'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0.,1.);}';

  /* Arithmetic gradient noise. Used only by the bakes: slower than a texture, free of its
   8-bit filtering steps, which matter once a height field is differentiated into normals. */
  const NOISE =
    HEAD +
    `
uvec3 pcg(uvec3 v){v=v*1664525u+1013904223u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;v^=v>>16u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;return v;}
vec3 hash3(ivec3 p){return vec3(pcg(uvec3(p+ivec3(32768))))*(1./4294967295.);}
float gn(vec3 p){
  vec3 fl=floor(p),f=p-fl;ivec3 i=ivec3(fl);vec3 u=f*f*f*(f*(f*6.-15.)+10.);float r=0.;
  for(int k=0;k<8;k++){ivec3 o=ivec3(k&1,(k>>1)&1,k>>2);vec3 of=vec3(o);vec3 w=mix(1.-u,u,of);
    r+=w.x*w.y*w.z*dot(hash3(i+o)*2.-1.,f-of);}
  return r;}
float fbm(vec3 p,int n){float a=.5,s=0.;for(int i=0;i<n;i++){s+=a*gn(p);p=p*2.03+vec3(7.1,3.7,5.3);a*=.5;}return s*1.6;}
float ridge(vec3 p,int n){float a=.5,s=0.;for(int i=0;i<n;i++){float v=1.-abs(gn(p))*1.8;s+=a*v*v;p=p*2.07+vec3(3.1,8.7,1.3);a*=.5;}return s;}
/* fbm carried along by a swirl q. Swirling the grain as hard as the shape combs it into the parallel lines of marbled paint,
   so each finer octave follows the swirl less: the clouds turn, and their puffs stay round */
float swirled(vec3 p,vec3 q,float w,float F,int n){float a=.5,s=0.;vec3 o=vec3(0.);for(int i=0;i<n;i++){s+=a*gn((p+q*w)*F+o);F*=2.03;o=o*2.03+vec3(7.1,3.7,5.3);w*=.66;a*=.5;}return s*1.6;}
uniform int uFace;uniform float uSize;
vec3 dirAt(vec2 fc){vec2 q=fc/uSize*2.-1.;float u=q.x,v=q.y;vec3 d;
  if(uFace==0)d=vec3(1.,-v,-u);else if(uFace==1)d=vec3(-1.,-v,u);else if(uFace==2)d=vec3(u,1.,v);
  else if(uFace==3)d=vec3(u,-1.,-v);else if(uFace==4)d=vec3(u,-v,1.);else d=vec3(-u,-v,-1.);return normalize(d);}
vec3 cubeDir(){return dirAt(gl_FragCoord.xy);}
`;

  /* ---- bake: sky ---- stored as sqrt(c/2) so dark gradients keep their precision */
  const FS_SKY =
    NOISE +
    `
uniform vec3 uSeed,uC1,uC2,uC3;uniform vec4 uNeb;uniform vec4 uBand;uniform vec4 uGal;uniform vec3 uGalN;uniform vec4 uGx[3],uGn[3],uGa[3],uGb[3];out vec4 o;
/* Distant galaxies, up to three. One model, eight numbers, so every shape is a point in the same space:
   uGx direction, size   uGn disc normal, brightness   uGa arms, winding, bar, ring
   uGb disc (1) or smooth ellipsoid (0), disorder, bulge, seed
   The disc is projected through its own normal, so any tilt from face-on to edge-on comes out by itself. */
vec3 galaxies(vec3 d,vec3 col,float den){for(int i=0;i<3;i++){vec4 X=uGx[i];if(X.w<=0.)continue;float cd=dot(d,X.xyz);if(cd<.6)continue;vec3 v=(d/cd-X.xyz)/X.w;if(dot(v,v)>4.)continue;
  vec4 Nn=uGn[i],A=uGa[i],B=uGb[i];float ct=abs(dot(Nn.xyz,X.xyz));vec3 a=normalize(cross(Nn.xyz,X.xyz)),b=cross(X.xyz,a);vec2 m=vec2(dot(v,a),dot(v,b));
  float edge=smoothstep(.34,.12,ct);vec2 g=vec2(m.x,m.y/max(ct,.13));float r=length(g),an=atan(g.y,g.x);
  vec4 t;for(int k=0;k<2;k++)t[k]=fbm(k==0?vec3(g*2.6,B.w):vec3(m*9.,B.w+7.),5);
  /* one that fills the view gets finer grain than one the size of a coin. A negative ring value means tidal tails */
  float big=smoothstep(.28,.45,X.w),fine=0.,tail=max(-A.w,0.);A.w=max(A.w,0.);if(big>0.)fine=fbm(vec3(mix(g,m*2.,edge)*9.5,B.w+3.),6);
  r*=1.+B.y*t.x*1.6;
  /* arms start at the end of the bar */
  float rb=max(r-A.z,0.)+.03,ph=A.x*(an-log(rb+.05)*A.y)+t.x*(1.6+B.y*5.);float c=.5+.5*cos(ph),arm=A.x>0.?pow(c,mix(2.4,1.,B.y))*smoothstep(A.z*.6,A.z*1.1+.05,r):.45;arm=mix(arm,.62,edge*big);
  float disc=exp(-r*3.)*smoothstep(1.55,.55,r)*(1.-A.w*.93);float lit=disc*(.12+1.35*arm)*(.75+.9*t.x+.5*t.y);
  float lane=A.x>0.?smoothstep(.15,.7,.5+.5*cos(ph+1.15))*smoothstep(.05,.25,r):0.;lit*=1.-.6*lane;
  lit+=tail*pow(c,4.)*exp(-r*1.0)*smoothstep(.20,.60,r)*smoothstep(1.8,1.05,r)*(.34+.35*t.x);
  lit*=1.+big*(clamp(.42+1.9*fine,.0,1.7)-1.)*.70*smoothstep(.03,.16,r);lit*=1.+big*(.55+.9*edge);
  float knots=pow(clamp(.5+t.y*1.25,0.,1.),6.)*arm*disc;if(big>0.)knots=mix(knots,pow(clamp(.5+gn(vec3(g*mix(30.,14.,edge),B.w)),0.,1.),9.)*(arm*arm+tail*.5)*disc*3.2*smoothstep(-.12,.25,t.x)*(1.-.75*edge),big);
  /* a ring, for the ones that have been hit through the middle */
  float rg=A.w*exp(-pow((r-.66)/.13,2.))*(.35+.75*smoothstep(-.35,.45,t.x+t.y*.5));lit+=rg*.36;knots+=rg*pow(clamp(.5+t.y*1.2,0.,1.),5.)*.5;
  vec2 bq=vec2(m.x,m.y/mix(.62,1.,ct));float br=length(bq);float bul=B.z*(exp(-br*br*150.)*1.5+exp(-br*11.)*.55);
  /* a core that fills a coin has to be toned down when it fills the view, or it is only a white disc */
  if(big>0.)bul=mix(bul,B.z*(exp(-br*br*420.)*1.1+exp(-br*15.)*.42)*(1.+.7*fine),big);
  /* the bar lies in the disc */
  if(A.z>0.)bul+=mix(.62,.30*(1.+fine),big)*exp(-pow(g.x/(A.z*.86),4.)-pow(g.y/.062,2.));
  /* seen near edge-on, dust crosses in front of the bulge as a dark lane */
  float dk=edge*exp(-pow((m.y+.012+.012*t.x)/(.020+.012*t.y),2.))*smoothstep(1.05,.45,abs(m.x));dk=clamp(dk*(1.+big*fine*1.8)+big*edge*exp(-pow(m.y/.055,2.))*smoothstep(.10,.45,fine+t.y*.4)*.55*smoothstep(.9,.3,abs(m.x)),0.,1.);
  vec3 young=mix(vec3(.42,.60,1.),uC1,.25),old=vec3(1.,.76,.50);vec3 e=mix(old,young,smoothstep(.05,.5,r+B.y*.4))*lit*1.25+vec3(1.,.36,.55)*knots*2.2+vec3(1.,.84,.64)*bul;
  /* ellipsoid: no disc, no dust, just a long smooth fall-off */
  float el=length(vec2(m.x,m.y/mix(.45,1.,ct)));vec3 s=vec3(1.,.80,.58)*mix(1.5*exp(-el*el*170.)+.60*exp(-el*8.5)+.16*exp(-el*3.4),1.0*exp(-el*el*700.)+.46*exp(-el*13.)+.17*exp(-el*4.2),big)*smoothstep(1.4,.5,el);
  e=mix(s,e*(1.-.86*dk),B.x);e=max(e,0.);col=col*(1.-.55*clamp(dot(e,vec3(.5)),0.,1.))+e*Nn.w*1.15*(1.-.45*den);}
  return col;}
void main(){
  vec3 d=cubeDir();vec3 p=d*uNeb.z+uSeed;
  vec3 q;for(int i=0;i<3;i++)q[i]=fbm(p+float(i)*19.3,4);
  float n=swirled(p,q,1.9,1.,7),m=fbm(d*uNeb.z*.55+uSeed*1.3+9.,3);
  /* billows, not ridges: round lit tops with soft hollows between them */
  float puff=0.,ba=.44;float bf=1.5,bw0=1.25;for(int i=0;i<7;i++){puff+=ba*abs(gn((p+q*bw0)*bf+4.+float(i)*13.7))*1.9;bf*=2.07;bw0*=.58;ba*=.60;}
  /* they also fray the edge of the cloud, so it ends in tufts and not in a gradient */
  float den=smoothstep(.55-uNeb.x,1.25-uNeb.x*.35,.5+n*.75+m*1.15+(puff-.42)*.85);
  float fil=pow(clamp(.02+puff*1.35+n*.5,0.,1.25),2.2);
  float dust=smoothstep(.02,.5,swirled(p+vec3(23.,5.,10.),q,1.9,1.35,6)+.12);
  float hue=clamp(.5+q.x*1.3+m*.6,0.,1.);
  vec3 c=mix(uC1,uC2,smoothstep(.25,.75,hue));c=mix(c,uC3,smoothstep(.55,1.,.5+q.y*1.6)*.75);
  vec3 col=c*den*(.22+.95*fil)*uNeb.w;
  col+=mix(c,vec3(1.,.93,.86),.45)*pow(den,3.)*pow(max(.5+n,0.),4.)*.5*uNeb.w;
  col*=mix(1.,.10,dust*smoothstep(.05,.6,den));
  float wis=clamp(.52+swirled(p+vec3(5.,2.,8.),q,.7,2.9,6)*1.45,0.,1.3);col*=.18+1.45*wis*wis;
  float lm=dot(col,vec3(.33));col*=lm/(lm+.045);col=mix(vec3(lm),col,.96);col=max(col,0.);
  /* the band: our own galaxy edge-on, with its dust lane */
  float bh=dot(d,uBand.xyz);float bw=exp(-bh*bh*26.),lane=fbm(d*5.+uSeed,6);
  float bl=smoothstep(.0,.45,lane+.35-abs(bh)*2.2);
  vec3 band=mix(vec3(.30,.36,.52),vec3(.62,.50,.38),smoothstep(-.3,.4,lane))*bw*(1.-.82*bl)*.17*uBand.w;
  col+=band*(1.-.7*den);
  if(uGal.w>0.&&dot(d,uGal.xyz)>0.){
    vec3 v=(d/dot(d,uGal.xyz)-uGal.xyz)/uGal.w;vec3 a=normalize(cross(uGalN,uGal.xyz));vec3 b=cross(uGal.xyz,a);
    float ct=max(abs(dot(uGalN,uGal.xyz)),.18);vec2 g=vec2(dot(v,a),dot(v,b)/ct);float r=length(g),an=atan(g.y,g.x);
    float tn=fbm(vec3(g*3.,2.)+uSeed,6);
    float arm=pow(.5+.5*cos(2.*(an-log(r+.02)*2.7)+tn*2.4),2.2);
    float disc=exp(-r*3.1)*smoothstep(1.7,.5,r);
    float spots=pow(clamp(.5+gn(vec3(g*22.,5.)),0.,1.),7.)*arm;
    float dl=smoothstep(.1,.6,.5+.5*cos(2.*(an-log(r+.02)*2.7)+1.1+tn*3.))*smoothstep(.06,.25,r);
    vec3 gc=mix(vec3(1.,.78,.5),mix(uC1,vec3(.55,.7,1.),.55),smoothstep(.04,.55,r));
    vec2 bv=vec2(dot(v,a),dot(v,b)*1.25);float bul=exp(-dot(bv,bv)*230.)+.10*exp(-dot(bv,bv)*28.);
    col=col*(1.-.6*disc)+gc*disc*(.10+1.35*arm)*(.65+.9*tn)*mix(.25,1.,dl)*.85+vec3(1.,.45,.60)*spots*disc*4.+vec3(1.,.86,.66)*bul*1.5;
  }
  col=galaxies(d,col,den);
  /* faint stars, kept apart in alpha. A map this size is magnified on a sharp screen, so the sky never shows them directly:
     they are for what bends or smears it (a black hole, a lens, a jump). FAINT draws the ones you look at */
  float st=0.;for(int l=0;l<3;l++){float f=l==0?70.:l==1?120.:190.;vec3 g=d*f;ivec3 c3=ivec3(floor(g))+l*977;vec3 h=hash3(c3);
    vec3 sp=normalize(floor(g)+.25+.5*h);float ds=length(d-sp)*uSize*.62;
    vec3 h2=hash3(c3+ivec3(91,17,53));float br=pow(h2.x,l==0?90.:46.)*(.5+2.2*bw*uBand.w)*(1.-.7*den);
    st+=br*exp(-ds*ds*.9)*.8;}
  vec3 dn=(hash3(ivec3(gl_FragCoord.xy,uFace+7))-.5)/255.;
  o=vec4(sqrt(clamp(col*.5,0.,1.))+dn,sqrt(clamp(st*.5,0.,1.)));}
`;

  /* ---- bake: solid worlds ---- three small passes instead of one big one. HLSL inlines every
   noise call, so evaluating the height field three times for a normal took 12.7 s to compile.
   Now: height into a float tile with a one-texel border, then colour and normal from that tile,
   then clouds into the alpha channel alone.
   t0 = sqrt(albedo) + cloud density, t1 = object-space normal + (gloss | emission) */
  const FS_HEIGHT =
    NOISE +
    `
uniform vec3 uSeed;uniform vec2 uOrg;uniform float uF,uWarp,uRidge,uCrater;out vec4 o;
float crater(vec3 d,float s,float den){vec3 p=d*s+uSeed;ivec3 b=ivec3(floor(p-.5));float r=0.;
  for(int k=0;k<8;k++){ivec3 c=b+ivec3(k&1,(k>>1)&1,k>>2);vec3 h=hash3(c);if(h.x<=den){
    vec3 h2=hash3(c+71);float R=.14+.3*h2.x*h2.x;float x=length(p-vec3(c)-.25-.5*h2.yzx)/R;
    if(x<1.9)r+=R*(x<1.?(x*x-1.)*.62+.16:0.)+R*.3*exp(-(x-1.)*(x-1.)*(x<1.?26.:9.));}}
  return r;}
void main(){vec3 d=dirAt(gl_FragCoord.xy+uOrg);vec3 p=d*uF+uSeed;vec3 w=vec3(0.);for(int i=0;i<3;i++)w[i]=gn(p*1.1+3.+float(i)*9.);p+=w*uWarp;
  float a=.5,f=0.,g=0.;vec3 q=p,q2=p*1.4;for(int i=0;i<9;i++){f+=a*gn(q);q=q*2.03+vec3(7.1,3.7,5.3);if(uRidge>0.&&i<8){float v=1.-abs(gn(q2))*1.8;g+=a*v*v;q2=q2*2.07+vec3(3.1,8.7,1.3);}a*=.5;}
  float h=f*1.6;if(uRidge>0.)h=mix(h,g*1.1-.55,uRidge);
  if(uCrater>0.){float s=2.6,m=.9,den=.5;for(int i=0;i<4;i++){h+=uCrater*m*crater(d,s,den);s*=2.3;m*=.54;den+=.08;}}
  o=vec4(h,0.,0.,1.);}
`;
  const FS_ROCK =
    NOISE +
    `
uniform sampler2D uH;uniform vec3 uSeed;uniform vec2 uTile;uniform float uF,uSea,uIce,uBump,uLava,uCity,uCrack;uniform vec3 uPal[7];
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){
  vec2 fc=gl_FragCoord.xy;vec3 d=dirAt(fc);ivec2 ip=ivec2(fc-uTile)+1;float h=texelFetch(uH,ip,0).r;
  float hx=texelFetch(uH,ip+ivec2(1,0),0).r-texelFetch(uH,ip-ivec2(1,0),0).r,hy=texelFetch(uH,ip+ivec2(0,1),0).r-texelFetch(uH,ip-ivec2(0,1),0).r;
  vec3 dx=dirAt(fc+vec2(1.,0.))-dirAt(fc-vec2(1.,0.)),dy=dirAt(fc+vec2(0.,1.))-dirAt(fc-vec2(0.,1.));
  float A=dot(dx,dx),B=dot(dx,dy),C=dot(dy,dy);vec3 grad=((C*hx-B*hy)*dx+(A*hy-B*hx)*dy)/(A*C-B*B);
  /* four fbm fields and four crack fields, each from one call site */
  vec4 fb;for(int i=0;i<4;i++){float k=i==0?1.3:i==1?9.:i==2?7.:2.4;fb[i]=fbm(d*uF*k+uSeed+float(i)*21.,5);}
  float moist=fb.x,fine=fb.y;vec4 ck;for(int i=0;i<4;i++){float k=i==0?2.6:i==1?6.5:i==2?2.2:6.;ck[i]=1.-abs(gn((d+.05*vec3(moist,fine,h))*uF*k+uSeed*(1.+float(i&1))))*2.1;}ck=clamp(ck,0.,1.);
  float land=smoothstep(uSea-.004,uSea+.008,h);float up=clamp((h-uSea)/.75,0.,1.);
  vec3 sea=mix(uPal[1],uPal[0],smoothstep(0.,.22,uSea-h));
  vec3 g=mix(uPal[2],uPal[3],smoothstep(.02,.32,up+fine*.12));g=mix(g,uPal[6],smoothstep(.02,.4,moist)*(1.-smoothstep(.3,.6,up)));
  g=mix(g,uPal[4],smoothstep(.38,.8,up+fine*.15));g*=.82+.5*(fine+.35);
  vec3 col=mix(sea,g,land);
  float ice=smoothstep(uIce,uIce+.07,abs(d.y)+fine*.12+h*.12);col=mix(col,uPal[5],ice);
  float slope=clamp(1.-length(grad)*uBump*.25,.55,1.);col*=mix(1.,slope,land);
  float a=(1.-land)*(1.-ice)*.9;
  col=mix(col,uPal[1],(pow(ck.x,14.)+pow(ck.y,12.)*.6)*uCrack*land);
  if(uLava>0.){float cr=pow(ck.z,9.)+pow(ck.w,10.)*.55;float sk=smoothstep(-.1,.35,fb.z);
    a=clamp(max((1.-land)*(1.-.72*sk),cr*(1.-up*.8))*uLava,0.,1.);col*=1.-a*.6;}
  if(uCity>0.){float dn=smoothstep(.08,.42,fb.w+.12);vec3 gr=abs(fract(d*95.+moist)-.5);
    float grid=smoothstep(.43,.5,max(gr.x,max(gr.y,gr.z)));float sp=pow(hash3(ivec3(floor(d*430.))).x,5.);
    a=land*(1.-ice)*dn*uCity*clamp(grid*.55+sp*.95+dn*dn*.12,0.,1.);col=mix(col,vec3(.2,.21,.23),land*dn*.7);}
  vec3 nn=normalize(d-grad*uBump*.05*land*(1.-ice*.6));
  vec3 dt=(hash3(ivec3(fc,uFace+3))-.5)/255.;
  o0=vec4(sqrt(clamp(col,0.,1.))+dt,0.);o1=vec4(nn*.5+.5,a);}
`;
  const FS_CLOUD =
    NOISE +
    `
uniform vec3 uSeed,uCloud;out vec4 o;
void main(){vec3 d=dirAt(gl_FragCoord.xy);vec3 cp=vec3(d.x,d.y*1.9,d.z)*uCloud.y+uSeed*.7;vec3 cw;for(int i=0;i<3;i++)cw[i]=fbm(cp+float(i*i)*7.,4);
  vec3 f;for(int i=0;i<3;i++){float k=i==0?1.:i==1?3.1:9.;f[i]=fbm(cp*k+cw*(i==0?1.7:i==1?2.6:3.),i==0?8:6);}
  float th=.40-uCloud.x*.72;float c=smoothstep(th,th+uCloud.z,f.x+.30*f.y);c*=.55+.45*smoothstep(-.25,.35,f.z+c*.4);o=vec4(0.,0.,0.,c);}
`;

  /* ---- bake: gas and shrouded worlds ---- */
  const FS_GAS =
    NOISE +
    `
uniform vec3 uSeed;uniform vec3 uPal[7];uniform float uBands,uTurb,uContrast,uStorm;
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
void main(){vec3 d=cubeDir();float glow=0.;
  for(int i=0;i<5;i++){vec3 h=hash3(ivec3(i*7+int(uSeed.x*10.),i,3));float la=(h.x-.5)*1.3;float lo=h.y*TAU;
    vec3 c=normalize(vec3(cos(lo)*cos(la),sin(la),sin(lo)*cos(la)));float R=(i==0?.24:.07+.07*h.z)*uStorm;
    vec3 v=d-c;v.y*=1.7;float x=length(v)/max(R,1e-3);if(x<1.6&&R>0.){float a=3.4*exp(-x*x*2.2);vec3 k=c;float cs=cos(a),sn=sin(a);
      d=d*cs+cross(k,d)*sn+k*dot(k,d)*(1.-cs);glow+=exp(-x*x*3.2)*(i==0?1.:.5);}}
  vec3 sp=vec3(d.x*1.5,d.y*5.,d.z*1.5)+uSeed;
  vec3 w;for(int i=0;i<3;i++)w[i]=fbm(sp+float(i)*17.,5);vec3 s2=vec3(d.x*3.,d.y*11.,d.z*3.)+w*2.4+uSeed;
  float tb=fbm(s2,6);float y=d.y+(w.y*.05+tb*.028)*uTurb;
  float b1=gn(vec3(uSeed.x,y*uBands,1.))*1.7,b2=gn(vec3(uSeed.y,y*uBands*2.7,4.))*1.2,b3=gn(vec3(uSeed.z,y*uBands*7.,9.));
  float k=clamp(.5+(b1*.62+b2*.34+b3*.16+tb*.35*uTurb)*uContrast,0.,1.);
  vec3 c=mix(uPal[0],uPal[1],smoothstep(0.,.3,k));c=mix(c,uPal[2],smoothstep(.25,.52,k));c=mix(c,uPal[3],smoothstep(.5,.74,k));c=mix(c,uPal[4],smoothstep(.74,1.,k));
  c=mix(c,uPal[5],clamp(glow,0.,1.)*.75);c=mix(c,uPal[6],smoothstep(.72,1.,abs(d.y))*.55);c*=.9+.35*tb;
  vec3 dt=(hash3(ivec3(gl_FragCoord.xy,uFace+3))-.5)/255.;
  o0=vec4(sqrt(clamp(c,0.,1.))+dt,0.);o1=vec4(cubeDir()*.5+.5,0.);}
`;

  /* ---- shared view uniforms ---- */
  const AXIS = `uniform vec3 uAxis;mat3 axis(){vec3 b=-uAxis,r=normalize(cross(vec3(0.,1.,0.),b));return mat3(r,cross(b,r),b);}
`;
  const VIEW =
    'uniform mat3 uBasis;uniform vec2 uTan;uniform vec2 uRes;uniform float uT;uniform sampler3D uNoise;\n';

  /* conformal zoom about the flight axis: scales tan(theta/2). Everything that stretches uses it. */
  const FS_SKYDRAW =
    HEAD +
    VIEW +
    AXIS +
    `
uniform samplerCube uSky;uniform vec2 uStretch;uniform float uSkyGain;uniform vec4 uFl[3];uniform vec3 uFlC;out vec4 o;
vec3 zoom(vec3 v,float s){float c=clamp(-v.z,-1.,.99999);float k=sqrt((1.-c)/(1.+c+1e-5))*exp(-s);float k2=k*k;c=(1.-k2)/(1.+k2);float sn=2.*k/(1.+k2);
  vec2 q=v.xy/max(length(v.xy),1e-5);return vec3(q*sn,-c);}
void main(){vec2 n=gl_FragCoord.xy/uRes*2.-1.;vec3 v=normalize(vec3(n*uTan,-1.));vec3 c;
  float len=abs(uStretch.x-uStretch.y);
  if(len<.002&&abs(uStretch.x)<.002){vec3 w=uBasis*v;c=texture(uSky,w).rgb;c*=c;
    /* lightning lights the gas from inside: the glow is scaled by how much gas is there */
    for(int i=0;i<3;i++){float I=uFl[i].w;if(I>.004){float d=dot(w,uFl[i].xyz)-1.;float g=exp(d*70.);if(g>.003){float gas=sqrt(min(dot(c,vec3(.33)),1.));vec3 q=w*.8+uFl[i].yzx;vec3 wb=(texture(uNoise,q*2.6).rga-.5)*.10+(texture(uNoise,q*7.).gar-.5)*.022;
      float n=texture(uNoise,q*.75+wb).r;float n2=texture(uNoise,q*1.9+wb*2.+.3).r;float e=abs(n-.5);float vein=smoothstep(.0055,.0,e)+.28*smoothstep(.035,.0,e)+.5*smoothstep(.010,.0,abs(n2-.5))*smoothstep(.055,.0,e);
      c+=uFlC*I*gas*(g*(.15+1.3*pow(texture(uNoise,q*2.1+wb).r,2.))*.62+vein*exp(d*150.)*1.5);}}}}
  else{c=vec3(0.);float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));mat3 M=axis();v=transpose(M)*v;M=uBasis*M;float sf=smoothstep(.02,.28,len+abs(uStretch.x));
    for(int i=0;i<7;i++){vec4 k=textureLod(uSky,M*zoom(v,mix(uStretch.x,uStretch.y,(float(i)+j)/7.)),0.);c+=k.rgb*k.rgb+k.a*k.a*sf;}c/=7.;}
  o=vec4(c*2.*uSkyGain,1.);}
`;

  const VS_STAR =
    HEAD +
    VIEW +
    AXIS +
    `
layout(location=0) in vec4 aDir;layout(location=1) in vec4 aCol;uniform vec2 uStretch;uniform float uStarGain;out vec2 vP;out vec3 vC;flat out vec2 vS;
vec2 pr(mat3 M,vec3 v,float s){float c=clamp(-v.z,-.9999,1.);float k=sqrt((1.-c)/(1.+c))*exp(s);k=min(k,.80);float k2=k*k;float z=(1.-k2)/(1.+k2),sn=2.*k/(1.+k2);
  vec2 q=v.xy/max(length(v.xy),1e-5);vec3 w=M*vec3(q*sn,-z);return w.xy/max(-w.z,.02)/uTan;}
void main(){vec3 v=transpose(uBasis)*aDir.xyz;vec2 px=2./uRes;
  mat3 M=axis();v=transpose(M)*v;vec2 h=pr(M,v,uStretch.x),t=pr(M,v,uStretch.y);vec2 dl=(h-t)/px;float len=length(dl);vec2 ax=len>.01?dl/len:vec2(1.,0.);
  float tw=1.+.22*sin(uT*(2.+aCol.w*5.)+aDir.w*40.)*step(len,2.);
  float rad=max((.80+aDir.w*2.6)*max(uRes.y/1080.,.6),1.05);float w=rad*mix(3.2,1.9,smoothstep(4.,30.,len));
  /* past the first 800 stars fade out as the streaks lengthen: overdraw is what a jump costs */
  if(gl_InstanceID>=800)tw*=1.-smoothstep(.02,.28,abs(uStretch.x-uStretch.y)+abs(uStretch.x));int i=gl_VertexID;vec2 c=vec2(i&1,i>>1)*2.-1.;
  vec2 mid=(h+t)*.5;vec2 off=ax*c.x*(len*.5+w)+vec2(-ax.y,ax.x)*c.y*w;
  gl_Position=vec4(mid+off*px,0.,1.);if((uStretch.x==uStretch.y&&v.z>-.05)||v.z>.55)gl_Position=vec4(2.,2.,2.,1.);
  vP=vec2(c.x*(len*.5+w),c.y*w)/rad;vS=vec2(len*.5/rad,rad);
  vC=aCol.rgb*aDir.w*tw*uStarGain/(1.+min(len/rad,60.)*.035);}
`;
  /* the faint ones: no buffer, each places itself from its own number, so they are as sharp as the screen. They gather in the
     band, go dim behind gas, and give way to the smeared map as a jump begins */
  const VS_FAINT =
    HEAD +
    VIEW +
    AXIS +
    `
uniform samplerCube uSky;uniform vec2 uStretch;uniform float uStarGain;uniform vec4 uBand;uniform int uSeedI;out vec2 vP;out vec3 vC;flat out vec2 vS;
uvec3 pcg(uvec3 v){v=v*1664525u+1013904223u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;v^=v>>16u;v.x+=v.y*v.z;v.y+=v.z*v.x;v.z+=v.x*v.y;return v;}
void main(){gl_Position=vec4(2.,2.,2.,1.);vP=vec2(0.);vC=vec3(0.);vS=vec2(0.,1.);
  uvec3 id=pcg(uvec3(gl_InstanceID,uSeedI,77));vec3 h=vec3(id)*(1./4294967295.);float z=h.x*2.-1.,a=h.y*TAU,r=sqrt(max(1.-z*z,0.));vec3 d=vec3(r*cos(a),z,r*sin(a));
  vec3 v=transpose(uBasis)*d;if(v.z>-.15)return;
  if(uStretch.x!=0.||uStretch.y!=0.){mat3 M=axis();vec3 w=transpose(M)*v;float c=clamp(-w.z,-.9999,1.);float k=min(sqrt((1.-c)/(1.+c))*exp((uStretch.x+uStretch.y)*.5),.80);float k2=k*k;v=M*vec3(w.xy/max(length(w.xy),1e-5)*2.*k/(1.+k2),-(1.-k2)/(1.+k2));if(v.z>-.05)return;}
  vec2 p=v.xy/-v.z/uTan;if(abs(p.x)>1.02||abs(p.y)>1.02)return;
  vec3 h2=vec3(pcg(id))*(1./4294967295.);float b=pow(h.z,5.);float bh=dot(d,uBand.xyz);float bw=exp(-bh*bh*26.)*uBand.w;if(h2.y>.42+.9*bw)return;
  vec3 g=textureLod(uSky,d,0.).rgb;float gas=dot(g*g,vec3(.67));
  float rad=max((.62+.55*b)*max(uRes.y/1080.,.6),1.);int i=gl_VertexID;vP=(vec2(i&1,i>>1)*2.-1.)*2.6;gl_Position=vec4(p+vP*rad*2./uRes,0.,1.);
  vC=mix(vec3(.66,.80,1.1),vec3(1.1,.84,.62),h2.x)*(.10+.80*b)*uStarGain*(1.-.85*smoothstep(.03,.45,gas))*(1.-smoothstep(.02,.28,abs(uStretch.x-uStretch.y)+abs(uStretch.x)));}
`;
  const FS_STAR =
    HEAD +
    `in vec2 vP;in vec3 vC;flat in vec2 vS;out vec4 o;
void main(){float x=max(abs(vP.x)-vS.x,0.);float d2=x*x+vP.y*vP.y;float g=exp(-d2*1.7)+.05*exp(-d2*.32);
  float t=clamp(vP.x/max(vS.x,1.)*.5+.5,0.,1.);float st=smoothstep(3.,30.,vS.x);
  vec3 f=mix(vec3(1.),mix(vec3(1.25,.72,.55),vec3(.6,.85,1.35),t),st*.75);o=vec4(vC*f*g*mix(1.,.25+t,st),0.);}`;

  /* ---- billboard for analytic bodies: covers a sphere of radius uB at uC (camera relative) ---- */
  const VS_BODY =
    HEAD +
    VIEW +
    `uniform vec3 uC;uniform float uB;out vec3 vR;
void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;float D=length(uC);vec3 f=transpose(uBasis)*uC;
  if(D<uB*1.08){gl_Position=vec4(c,0.,1.);vR=uBasis*vec3(c*uTan,-1.);return;}
  vec3 n=f/D;vec3 r=normalize(cross(n,vec3(0.,1.,0.0001)));vec3 u=cross(r,n);float s=uB*D/sqrt(D*D-uB*uB);vec3 p=f+(r*c.x+u*c.y)*s;
  gl_Position=vec4(p.xy/uTan,0.,-p.z);vR=uBasis*p;}`;

  const FS_PLANET =
    HEAD +
    VIEW +
    `
uniform vec3 uC;uniform float uR,uPx,uEmis,uCloudRot,uAtmH,uAmb;uniform mat3 uRot;uniform vec3 uL,uSun,uAtm,uDusk,uGlow,uAmbC;uniform samplerCube uM0,uM1;
uniform vec4 uRing;uniform vec3 uRingN,uRingC;uniform vec4 uFl[3],uPop;uniform vec3 uFlC;uniform float uGas,uNear;in vec3 vR;out vec4 o;
float ringD(float r,float w){if(uRing.w<=0.)return 0.;float x=(r-uRing.x)/(uRing.y-uRing.x);if(x<-.02||x>1.02)return 0.;
  float e=smoothstep(0.,.03,x)*smoothstep(1.,.95,x);float a=texture(uNoise,vec3(x*.45+uRing.z,.3,.7)).r,b=texture(uNoise,vec3(x*2.1+uRing.z,.1,.2)).g,c=texture(uNoise,vec3(x*7.,.6,uRing.z)).g;c+=(texture(uNoise,vec3(x*31.,.2,uRing.z)).g-.5)*smoothstep(.02,.004,w);
  float f=smoothstep(.22,.7,a)*mix(1.,smoothstep(.25,.75,b),.65)*mix(1.,.55+.9*c,.6*smoothstep(.05,.01,w));
  f*=1.-.93*smoothstep(.02,.0,abs(x-.63)-.012);return clamp(e*f*1.25,0.,1.)*uRing.w;}
void main(){vec3 rd=normalize(vR);float b=dot(rd,uC);vec3 pc=rd*b-uC;float dp=length(pc);float px=max(uPx*b,1e-5);
  float cov=b>0.?smoothstep(uR+px*.75,uR-px*.75,dp):0.;vec3 col=vec3(0.);float alpha=0.;float ts=1e9;
  if(cov>0.){float h=sqrt(max(uR*uR-dp*dp,0.));ts=b-h;vec3 N=normalize(rd*ts-uC);vec3 on=uRot*N;
    vec4 m0=texture(uM0,on),m1=texture(uM1,on);vec3 al=m0.rgb*m0.rgb;vec3 bn=normalize((m1.rgb*2.-1.)*uRot);float dz=0.,dl=1.;
    /* close up, the baked map runs out of texels: three octaves of fine relief carry on from where it stops */
    if(uNear>0.){float fp=uPx*ts/uR;vec3 z=uGas>.5?on*vec3(9.,34.,9.):on*17.;vec4 na=texture(uNoise,z),nb=texture(uNoise,z*3.1+.3),nc=texture(uNoise,z*9.7+.6);float k2=smoothstep(.0060,.0015,fp),k3=smoothstep(.0022,.0005,fp);
      dz=(na.r-.5)+(nb.g-.5)*.75*k2+(nc.a-.5)*.60*k3;float ld=uGas>.5?.30:uEmis<.5?1.-smoothstep(.15,.55,m1.a):1.;dl=mix(1.,.12+3.2*smoothstep(.56,.74,nc.g*.55+nb.a*.45),k2);al*=clamp(1.+((na.r-.5)*.30+(nb.g-.5)*.55*k2+(nc.a-.5)*.60*k3)*ld*1.2,.25,2.);if(uGas<.5)bn=normalize(bn+((vec3(na.r,na.g,na.a)-.5)*.35+(vec3(nb.g,nb.r,nb.a)-.5)*.8*k2+(nc.gar-.5)*.8*k3)*.55*ld);}
    float g=dot(N,uL);float nl=max(dot(bn,uL),0.)*smoothstep(-.06,.12,g);
    float sh=1.;if(uRing.w>0.){float dn=dot(uL,uRingN);float s=-dot(N*uR,uRingN)/dn;if(s>0.){vec3 q=N*uR+uL*s;sh=1.-.8*ringD(length(q)/uR,.02);}}
    vec3 V=-rd;vec3 H=normalize(uL+V);float lit=1.;float cl=0.;
    float cr=cos(uCloudRot),sr=sin(uCloudRot);mat3 cm=mat3(cr,0.,-sr,0.,1.,0.,sr,0.,cr);
    if(uAtmH>0.){cl=texture(uM0,cm*on).a;cl=clamp(cl+dz*2.6*cl*(1.-cl)*uNear,0.,1.);float cs=texture(uM0,cm*(uRot*normalize(N+uL*.016))).a;lit=1.-.6*cs*(1.-cl);}
    vec3 L=uSun*nl*sh*lit;col=al*L;
    col+=al*uAmbC*uAmb*(.6+.4*N.y);
    if(uEmis<.5){float gl=m1.a;float sp=pow(max(dot(N,H),0.),240.)*1.5+pow(max(dot(N,H),0.),14.)*.035;float fr=.03+.97*pow(1.-max(dot(N,V),0.),5.);col+=uSun*gl*sp*(.35+fr)*smoothstep(0.,.15,g)*(1.-cl)*lit*sh;}
    else if(uEmis<1.5){float e=m1.a;float fl=.8+.4*texture(uNoise,on*1.7+uT*.012).r;col+=mix(uGlow,vec3(1.,.62,.20),e*e*.55)*e*e*fl*1.55;}
    else{float e=m1.a*smoothstep(.12,-.12,g)*(1.-cl*.85);e=min(e*dl,1.3);col+=mix(uGlow,vec3(1.,.95,.85),e*.6)*e*2.1;}
    if(cl>0.){vec3 cc=mix(mix(uDusk,vec3(1.),.35),vec3(1.),smoothstep(-.02,.22,g));col=mix(col,cc*uSun*(smoothstep(-.12,.95,g)*1.02)*sh*(.72+.28*cl)+uAmbC*uAmb*.5,cl*.93);}
    for(int i=0;i<3;i++){float I=uFl[i].w;if(I>.004){float dd=dot(on,uFl[i].xyz)-1.;float gg=exp(dd*48.);if(gg>.003){vec3 q=on*.62+uFl[i].zxy;vec3 wb=(texture(uNoise,q*3.4).rga-.5)*.09+(texture(uNoise,q*9.).gar-.5)*.02;float n=texture(uNoise,q*1.15+wb).r,n2=texture(uNoise,q*2.9+wb*2.+.3).r;
      float ev=abs(n-.5);float vein=smoothstep(.007,.0,ev)+.3*smoothstep(.045,.0,ev)+.5*smoothstep(.014,.0,abs(n2-.5))*smoothstep(.075,.0,ev);float cd=max(cl,uGas*(.35+.65*texture(uNoise,q*vec3(1.6,4.5,1.6)+wb).r));
      col+=uFlC*I*cd*(gg*(.1+1.5*pow(texture(uNoise,q*3.+wb).g,2.))+vein*exp(dd*95.)*1.7)*mix(.95,.42,smoothstep(-.1,.4,g));}}}
    /* the light of something blowing up nearby: where, and how strong */
    if(uPop.w>0.){vec3 z=uPop.xyz-rd*ts;float q=dot(z,z);col+=mix(al,vec3(.8),cl*.9)*vec3(1.6,.95,.48)*uPop.w*max(dot(bn,z/sqrt(q)),0.)/q;}
    alpha=cov;col*=cov;}
  if(uAtmH>0.){float Ra=uR*(1.+uAtmH*4.5);if(dp<Ra&&b+Ra>0.){float ha=sqrt(Ra*Ra-dp*dp);float t0=max(b-ha,0.),t1=min(b+ha,dp<uR&&b>0.?b-sqrt(uR*uR-dp*dp):1e9);
    /* a globe we have already flown past is behind the eye: it cannot cut this ray short. Without the b test the path came
       out negative, extinction became gain, and the overflow showed as a black planet */
    float st=max(t1-t0,0.)/7.;vec3 ac=vec3(0.);float od=0.;float mu=dot(rd,uL);float mie=.75*pow(max(mu,0.),10.)*2.6+.1;float ray=.75*(1.+mu*mu);
    for(int i=0;i<7;i++){vec3 q=rd*(t0+(float(i)+.5)*st)-uC;float l=length(q);float dn=exp(-(l/uR-1.)/uAtmH)*st/(uR*sqrt(uAtmH));float sn=dot(q/l,uL);
      float vis=smoothstep(-.17,.16,sn);vec3 sc=mix(uDusk*.7,uAtm,smoothstep(-.10,.16,sn));ac+=sc*dn*vis*exp(-od*.9)*(ray*.8+mie*mix(.35,1.,smoothstep(.3,-.2,sn)));od+=dn;}
    float ea=1.-exp(-od*.62);col=col*(1.-ea*.45)+ac*uSun*.40;alpha=alpha+(1.-alpha)*ea*.55;}}
  if(uRing.w>0.){float dn=dot(rd,uRingN);if(abs(dn)>1e-4){float t=dot(uC,uRingN)/dn;if(t>0.){vec3 q=rd*t-uC;float r=length(q)/uR;float w=fwidth(r);float a=ringD(r,w);
    if(a>0.&&(t<ts||cov<1.)){float al=dot(q,uL);vec3 pp=q-uL*al;float sh=al<0.?smoothstep(uR*.985,uR*1.03,length(pp)):1.;
      float fs=.55+.45*abs(dot(uRingN,uL))+1.3*pow(max(dot(rd,uL),0.),6.);float tn=texture(uNoise,vec3(r*1.3,.9,uRing.z)).g;
      vec3 rc=uRingC*mix(.6,1.35,tn)*uSun*(sh*fs*.62+.02);float k=t<ts?1.:1.-cov;a*=k;col=col*(1.-a)+rc*a;alpha=alpha*(1.-a)+a;}}}}
  o=vec4(col,alpha);}
`;

  const FS_SUN =
    HEAD +
    VIEW +
    `
uniform vec3 uC,uHot,uCool;uniform float uR,uPx,uB,uGain,uAct;in vec3 vR;out vec4 o;
float N(vec3 p){return texture(uNoise,p).r;}
void main(){vec3 rd=normalize(vR);float b=dot(rd,uC);if(b<0.)discard;vec3 pc=rd*b-uC;float dp=length(pc)/uR;float px=max(uPx*b/uR,1e-5);
  float cov=smoothstep(1.+px,1.-px,dp);vec3 c=vec3(0.);
  if(cov>0.){float h=sqrt(max(1.-dp*dp,0.));vec3 n=normalize(rd*(b-h*uR)-uC);vec3 q=n*.62+vec3(0.,uT*.0035,0.);vec3 w=vec3(N(q+uT*.004),N(q+.4),N(q+.7-uT*.003))-.5;
    float g=N(q*2.6+w*.5)*.34+texture(uNoise,q*4.3+w*.7+uT*.008).g*.34+texture(uNoise,q*9.+w*.8-uT*.01).a*.34;float sq=N(q*1.35+3.1+w*.45);float sp=smoothstep(.27,.16,sq)*uAct;g+=.12*uAct*smoothstep(.36,.27,sq)*(1.-sp);
    float mu=h;float limb=.34+.66*pow(mu,.6);float v=clamp((g-.26)*1.75,0.,1.3);
    c=mix(uCool*.42,uHot,v*v*(1.6-.6*v))*limb*(.40+1.05*v)*(1.-.86*sp);c+=uCool*pow(1.-mu,3.)*.5;c*=uGain;}
  float x=max(dp-1.,0.);vec3 d3=normalize(pc);
  float fl=N(d3*.7+vec3(0.,0.,uT*.006))*.6+texture(uNoise,d3*1.9-vec3(uT*.01)).g*.4;float bound=uB/uR-1.;
  float cor=exp(-x*(5.5-3.2*fl))*(.35+1.1*fl)+.14/(1.+x*x*6.);
  float pr=exp(-x*11.)*smoothstep(.52,.75,N(d3*1.15+vec3(uT*.005,x*.35,.2)))*2.2*uAct;
  cor*=smoothstep(bound,bound*.35,x);
  o=vec4(c*cov+(mix(uCool,uHot,.35)*cor*.75+uCool*pr)*(1.-cov)*min(uGain,2.4)*.62,cov);}
`;

  /* ---- gas streams ---- a ribbon along a precomputed path, turned to face the camera */
  const VS_STREAM =
    HEAD +
    VIEW +
    `
layout(location=0) in vec4 aP;layout(location=1) in vec4 aT;layout(location=2) in vec3 aS;uniform vec3 uCam;uniform vec4 uStar;uniform float uLift;out vec2 vV;out vec2 vS;
/* uLift scales height above the star's surface: 0 lies flat on it, 1 is the path as built, more is thrown clear */
void main(){vec3 P=aP.xyz,Tn=aT.xyz;if(uStar.w>0.){vec3 up=normalize(P-uStar.xyz),b=uStar.xyz+up*uStar.w*.97;P=b+(P-b)*uLift;Tn-=up*dot(Tn,up)*(1.-min(uLift,1.));}
  mat3 B=transpose(uBasis);vec3 p=B*(P-uCam),t=B*Tn;vec3 sd=cross(t,normalize(p));sd/=max(length(sd),.08);p+=sd*aS.x*aP.w*1.7;
  gl_Position=vec4(p.xy/uTan,0.,-p.z);vV=vec2(aT.w,aS.x*1.7);vS=aS.yz;}
`;
  const FS_STREAM =
    HEAD +
    `
uniform sampler3D uNoise;uniform float uT,uFlow,uSeed,uGain;uniform vec3 uHot,uCool;in vec2 vV;in vec2 vS;out vec4 o;
void main(){float u=vV.x,f=uT*uFlow;float w=texture(uNoise,vec3(u*.10-f*.10,vV.y*.10,uSeed)).r-.5,w2=texture(uNoise,vec3(u*.26-f*.20,vV.y*.22,uSeed+.4)).g-.5;
  float v=vV.y+w*1.5+w2*.55;float a=texture(uNoise,vec3(u*.13-f*.17,v*.42,uSeed+.2)).g,b=texture(uNoise,vec3(u*.20-f*.30,v*1.05,uSeed+.7)).a;
  float body=exp(-v*v*2.2);float fil=smoothstep(.34,.78,a)*1.1+pow(clamp(b*1.25,0.,1.2),5.)*1.3;float d=body*(.10+fil)*smoothstep(1.7,1.1,abs(vV.y));
  vec3 c=mix(uCool,uHot,clamp(vS.y*.75+d*.45,0.,1.));o=vec4(c*d*vS.x*uGain*(.7+1.6*vS.y),0.);}
`;

  const FS_HOLE =
    HEAD +
    VIEW +
    `
uniform vec3 uC,uN,uHot,uCool;uniform float uR,uB;uniform samplerCube uSky;in vec3 vR;out vec4 o;
void main(){vec3 rd=normalize(vR);vec3 p=-uC/uR;float b=dot(p,rd);float B=uB/uR;float c=dot(p,p)-B*B;float dis=b*b-c;if(dis<0.)discard;
  float imp=sqrt(max(dot(p,p)-b*b,0.));float t=max(-b-sqrt(dis),0.);p+=rd*t;vec3 v=rd;vec3 hv=cross(p,v);float h2=dot(hv,hv);vec3 col=vec3(0.);float tr=1.;bool cap=false;int hits=0;float rm=99.;
  vec3 a=normalize(cross(uN,vec3(.3,.1,1.)));vec3 bb=cross(uN,a);
  for(int i=0;i<46;i++){float r2=dot(p,p);float r=sqrt(r2);rm=min(rm,r);if(r<1.){cap=true;break;}if(r>9.2&&dot(p,v)>0.)break;
    float dt=clamp(.19*(r-.45)*1.,.05,2.2);vec3 ac=-1.5*h2*p/(r2*r2*r);v+=ac*dt;vec3 q=p+v*dt;float s0=dot(p,uN),s1=dot(q,uN);
    if(s0*s1<0.){vec3 k=mix(p,q,s0/(s0-s1));float kr=length(k);if(kr>2.4&&kr<9.&&hits<3){hits++;float an=atan(dot(k,bb),dot(k,a));float x=(kr-2.4)/6.6;
      /* differential rotation winds noise up without limit, so two short-lived advections cross-fade */
      float om=4.6/pow(kr,1.5),n=0.;for(int m=0;m<2;m++){float f=fract(uT/9.+float(m)*.5);float aa=an-om*(f*9.-4.5)*.5;vec2 e=vec2(cos(aa),sin(aa));n+=(texture(uNoise,vec3(e*.42,kr*.20+float(m)*.37)).r*.62+texture(uNoise,vec3(e*.7,kr*.46+float(m)*.21)).g*.52)*(1.-abs(f*2.-1.));}
      float den=smoothstep(0.,.07,x)*pow(1.-x,1.5)*smoothstep(.28,.80,n)*1.35;vec3 vel=normalize(cross(uN,k));float dop=1.+.62*dot(vel,-normalize(v))/sqrt(kr*.45);
      vec3 em=mix(uHot,uCool,smoothstep(0.,.75,x))*pow(max(dop,.05),2.6)*(1.75/(1.+x*4.));col+=tr*em*den;tr*=1.-min(den*.8,.95);}}
    p=q;if(tr<.02)break;}
  if(!cap){vec4 s=textureLod(uSky,normalize(v),0.);col+=tr*(s.rgb*s.rgb+s.a*s.a)*2.*smoothstep(1.35,1.9,rm);}
  float f=smoothstep(B,B*.72,imp);o=vec4(col*f,f);}
`;

  const VS_ROCKS =
    HEAD +
    VIEW +
    `
layout(location=0) in vec3 aP;layout(location=1) in vec3 aN;layout(location=2) in vec4 iPos;layout(location=3) in vec4 iSpin;layout(location=4) in vec4 iTint;
uniform vec3 uCam;uniform vec3 uDrift;out vec3 vN,vO,vW;flat out vec4 vT;
vec3 rot(vec3 v,vec3 k,float a){float c=cos(a),s=sin(a);return v*c+cross(k,v)*s+k*dot(k,v)*(1.-c);}
void main(){float a=iSpin.w*uT+iTint.w*TAU;vec3 k=normalize(iSpin.xyz);vec3 q=rot(aP*vec3(1.,.72+.28*iTint.w,.86),k,a)*iPos.w;vec3 w=iPos.xyz+uDrift*uT-uCam+q;
  vec3 e=transpose(uBasis)*w;float n=.05,f=900.;gl_Position=vec4(e.xy/uTan,(-e.z*(f+n)-2.*f*n)/(f-n),-e.z);
  vN=rot(aN,k,a);vO=aP+iTint.w*3.;vW=w;vT=iTint;}
`;
  const FS_ROCKS =
    HEAD +
    VIEW +
    `
uniform vec3 uL,uSun,uAmbC,uGlow;uniform float uHotRock,uFogD;uniform vec3 uFogC;in vec3 vN,vO,vW;flat in vec4 vT;out vec4 o;
float H(vec3 p){return texture(uNoise,p*.31).r*.75+texture(uNoise,p*.62).g*.38;}
void main(){float D=length(vW);vec3 N=normalize(vN);float e=.045;float h=H(vO);float fine=texture(uNoise,vO*1.1).a;vec3 g=vec3(H(vO+vec3(e,0,0)),H(vO+vec3(0,e,0)),H(vO+vec3(0,0,e)))-h;
  N=normalize(N-g*4.2*smoothstep(160.,10.,D));float nl=max(dot(N,uL),0.);vec3 al=vT.rgb*(.25+.95*h)*(.72+.56*fine);vec3 V=-vW/D;
  vec3 c=al*(uSun*nl*2.1+uAmbC*(.9+.5*N.y));c+=uAmbC*pow(1.-max(dot(N,V),0.),3.)*.35;
  c+=uSun*al*pow(max(dot(-V,uL),0.),4.)*pow(1.-max(dot(N,V),0.),4.)*1.6;
  if(uHotRock>0.){float cr=smoothstep(.030,.0,abs(texture(uNoise,vO*.22+.3).r-.5))*smoothstep(.35,.6,texture(uNoise,vO*.5).g);c+=uGlow*cr*2.6*uHotRock*smoothstep(60.,8.,D);}
  c=mix(uFogC,c,exp(-D*uFogD));o=vec4(c,1.);}
`;

  /* ---- volumetric gas around the camera, rendered at a third of the frame's width and height ---- */
  const FS_VOL =
    HEAD +
    VIEW +
    `
/* Cloud banks, not fog. f() is a signed field: above zero is cloud, below is open space, and how far below says
   how big a step is safe. Rounded lobes come from inverted cellular noise. Anchoring the first sample to the
   surface itself gives clean edges with no dither to blur away afterwards. */
uniform vec3 uCam,uC1,uC2,uC3,uL,uSun;uniform float uDen,uCov;uniform vec4 uFl[3];uniform vec3 uFlC;out vec4 o;
/* Smooth between texels. Plain filtering leaves creases, and the fold below stretches them into bundles of parallel lines. */
vec4 N(vec3 q){float n=float(textureSize(uNoise,0).x);q=q*n+.5;vec3 i=floor(q),w=q-i;w=w*w*(3.-2.*w);return texture(uNoise,(i+w-.5)/n);}
float base(vec3 p){return (N(p*.0088).r-.5)*2.3+(texture(uNoise,p*.0205+.3).r-.5)*.7;}
float f(vec3 p,float t){/* the fold turns slowly, which is what makes the banks roll. The small lobes ride it less than the big ones, or it would comb them */
  vec4 q=N(p*.019+.6+vec3(0.,uT*.007,uT*.005));vec3 w=(vec3(q.r,q.g,1.-q.r)-.5)*7.;float b=base(p+w*.5);
  float l1=.60-N((p+w*.9)*.0165).b,l2=.60-N((p+w*.35)*.041+.4).b,l3=.60-texture(uNoise,p*.097+.7).b;
  return b+l1*.62+l2*.27+l3*.10*exp(-t*.02)*smoothstep(6.,30.,t)-uCov-1.5*exp(-t*.050);}
/* lamps buried in the cloud: one soft blob per cell of a very coarse lattice, some of them off */
vec2 lamp(vec3 p){float d=texture(uNoise,p*.0052+.15).b;float on=texture(uNoise,p*.0040+.8).r;return vec2(exp(-d*d*7.)*smoothstep(.40,.60,on),on);}
void main(){vec2 n=gl_FragCoord.xy/uRes*2.-1.;vec3 rd=normalize(uBasis*vec3(n*uTan,-1.));vec3 cam=vec3(uCam.xy,mod(uCam.z,4000.));
  vec3 c=vec3(0.),lp=c;float T=1.,t=1.5,ft=-1.,tp=t,st=0.,vp=0.,dp=0.,k=0.;bool in_=false;float mu=max(dot(rd,uL),0.);
  /* Each stretch of cloud is integrated between two samples and ends exactly where the ray leaves it. Whole slices
     would change in number from one pixel to the next and draw contour lines across the near banks. */
  for(int i=0;i<48;i++){if(t>135.)break;vec3 p=cam+rd*t;float v=f(p,t);bool first=!in_;
    if(first){if(v<0.){tp=t;ft=v;t+=clamp(-v*(5.+t*.10),.7+t*.022,9.+t*.05);continue;}
      /* two looks at where the surface is. One guess is off by an amount that jumps from pixel to pixel */
      float hi=t,hv=v;t=mix(tp,hi,ft/(ft-hv));float m=f(cam+rd*t,t);if(m<0.){tp=t;ft=m;}else{hi=t;hv=m;}t=mix(tp,hi,ft/(ft-hv));p=cam+rd*t;v=0.;in_=true;k=0.;}
    vec3 l=lp;float d=.04,sg=st;
    if(v<0.){sg*=vp/(vp-v);in_=false;tp=t;ft=v;}
    else{d=smoothstep(-.02,.26,v)*.97+.03;
    /* form: how much the cloud thins toward the light, wrapped, so lobes round off instead of terminating */
    float s=f(p+uL*(3.+t*.05),t);float sh=smoothstep(.12,.98,.44+(v-s)*1.35);float s2=f(p-rd*2.+vec3(0.,3.5,0.),t);float up=clamp(.5+(v-s2)*.8,0.,1.);
    vec3 al=mix(uC1,uC2,smoothstep(.36,.64,texture(uNoise,p*.0042+.5).g));vec3 tone=mix(al,vec3(dot(al,vec3(.4))+.18),.34);
    l=al*.045*(.35+up)+tone*uSun*sh*sh*(.48+1.0*pow(mu,6.));
    /* buried light: strongest where the cloud is thick around it, tinted by the cloud, never a visible source */
    vec2 g=lamp(p);float deep=smoothstep(-.05,.75,v);l+=mix(uC3,al,.35)*g.x*(.14+2.0*deep)*1.65;
    for(int j=0;j<3;j++){float I=uFl[j].w;if(I>.004){vec3 e=uFl[j].xyz-rd*t;l+=mix(uFlC,al,.25)*I*exp(-dot(e,e)*.0040)*(.15+2.4*deep)*1.3;}}
    /* far banks sink into the colour of the gas behind them */
    float hz=1.-exp(-t*.010);l=mix(l,al*.07+uC2*.02,hz*.70);}
    if(!first){float ab=1.-exp(-(d+dp)*.5*sg*uDen);c+=T*ab*(l+lp)*.5;T*=1.-ab;if(T<.012)break;}
    if(!in_){t+=.7+t*.022;continue;}
    st=(.5+t*.017)*(1.+.22*k);k+=1.;dp=d;lp=l;vp=v;t+=st;}
  o=vec4(c*1.15,1.-T);}
`;
  /* 2x2 tent upsample of the half-size cloud layer */
  const FS_BLIT =
    HEAD +
    'uniform sampler2D uTex;uniform vec2 uRes;out vec4 o;void main(){vec2 u=gl_FragCoord.xy/uRes,t=.5/vec2(textureSize(uTex,0));o=(texture(uTex,u+t*vec2(1.,1.))+texture(uTex,u+t*vec2(-1.,1.))+texture(uTex,u+t*vec2(1.,-1.))+texture(uTex,u-t))*.25;}';

  const VS_FLARE =
    HEAD +
    `layout(location=0) in vec4 aA;layout(location=1) in vec4 aB;layout(location=2) in vec2 aS;uniform vec2 uRes;out vec2 vP;out vec4 vC;flat out vec2 vS;
void main(){vec2 c=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;vP=c;vC=aB;vS=vec2(aA.w,aS.y);vec2 s=vec2(aA.z*aS.x,aA.z);gl_Position=vec4(aA.xy+c*s*vec2(uRes.y/uRes.x,1.),0.,1.);}`;
  const FS_FLARE =
    HEAD +
    `in vec2 vP;in vec4 vC;flat in vec2 vS;out vec4 o;
void main(){float r=length(vP);float v=0.;vec3 c=vC.rgb;int k=int(vS.x+.5);float ed=smoothstep(1.,.75,r);
  if(k==0)v=(exp(-r*7.)+.12*exp(-r*2.6))*ed;
  else if(k==1){float a=(r-.86)*9.;v=exp(-a*a);c*=.5+.8*cos(TAU*(vec3(0.,.33,.67)+(r-.86)*2.6)-.6);c=max(c,0.);}
  else if(k==2){float a=atan(vP.y,vP.x)+.3;float s=TAU/7.;float h=cos(floor(.5+a/s)*s-a)*r;v=smoothstep(.86,.80,h)*(.30+.7*smoothstep(.2,.86,h));}
  else if(k==3)v=exp(-abs(vP.y)*26.)*pow(max(1.-abs(vP.x),0.),2.6);
  else if(k==4){float a=atan(vP.y,vP.x)+vS.y;float s=pow(abs(cos(a*3.)),90.)+.45*pow(abs(cos(a*7.+1.)),60.)+.3*pow(abs(cos(a*11.+.4)),40.);v=s*exp(-r*4.6)*ed;}
  o=vec4(c*v*vC.a,0.);}`;

  /* ---- warp trails: particles projected at two depths, the segment between them is the streak.
   The two-depth projection idea comes from ckorhonen/warp-drive (MIT). ---- */
  const VS_TRAIL =
    HEAD +
    `
uniform vec2 uRes;uniform float uT,uSpeed,uLen,uWidth,uGain,uSplit,uInner;uniform vec2 uWind;uniform int uMode;uniform float uSeg;uniform vec2 uFocus,uTw;out vec2 vP;
/* same corkscrew the backdrop is drawn through, run the other way: see POST in warps.js */
vec2 cork(vec2 v){float a=-(uTw.x*log(length(v)*4.+1.)+uTw.y);float s=sin(a),c=cos(a);return vec2(c*v.x-s*v.y,s*v.x+c*v.y);}out vec3 vC,vC2;flat out vec2 vS;
uint sc(uint n){n^=n>>16;n*=0x7feb352du;n^=n>>15;n*=0x846ca68bu;return n^(n>>16);}float R(uint n){return float(sc(n)>>8)*(1./16777216.);}
vec3 hue(float h){return clamp(abs(fract(h+vec3(0.,.667,.333))*6.-3.)-1.,0.,1.);}
void main(){uint id=uint(gl_InstanceID);float cy=uT*uSpeed*(.55+.9*R(id+49u))+R(id+97u)*7.;float b=floor(cy);uint k=sc(id*0x64923c1du+uint(b)*0x78da12efu);
  float a=R(k)*TAU,z=1.-(cy-b);vec2 d=vec2(cos(a),sin(a));float im=mix(uInner,.62,pow(R(k+1u),1.3))*.2;float ex=uLen*mix(.35,1.5,R(k+2u));
  float z0=max(z,.012),z1=z+ex;vec2 h=d*im/z0*2.,t=d*im/z1*2.;
  if(uSplit>0.){float o=-sign(d.y)*uSplit;h.y+=o;t.y+=o;}
  float hl=min(length(h),6.);h=normalize(h)*hl;vec2 dl=h-t;float len=length(dl);vec2 ax=dl/max(len,1e-5);float near=length(h+t)*.5;
  float px=2./uRes.y;float w=max(uWidth*(.35+1.5*pow(R(k+5u),3.))*(.35+near*.9),px*.8);
  /* one quad when flying straight, a strip of uSeg when twisting so each streak follows the spiral */
  vec2 c=vec2(float(gl_VertexID>>1)/uSeg,gl_VertexID&1)*2.-1.;vec2 p=(h+t)*.5+ax*c.x*(len*.5+w*2.5)+vec2(-ax.y,ax.x)*c.y*w*2.5;
  /* wound like the wall: every point of a streak lies on one curve, and the streak runs along it */
  if(uWind.x!=0.){float e=max(dot(p,d),0.),q=a+uWind.x/(e+.04)+uWind.y;vec2 g=vec2(cos(q),sin(q));p=g*e+vec2(-g.y,g.x)*c.y*w*2.5;}if(uSeg>1.)p=cork(p);
  gl_Position=vec4((p+uFocus)*vec2(uRes.y/uRes.x,1.),0.,1.);vP=vec2(c.x*(len*.5+w*2.5)/w,c.y*2.5);vS=vec2(len*.5/w,0.);
  float q=R(k+7u),q2=R(k+8u);vec3 A,B;
  if(uMode==0){A=mix(vec3(.75,.86,1.),vec3(1.,.93,.85),q);B=A*vec3(1.2,.55,.35);A*=vec3(.7,.9,1.3);}
  else if(uMode==1){A=q<.3?mix(vec3(1.,.19,.08),vec3(1.,.55,.12),q2):q<.42?vec3(1.,.72,.72):q<.62?mix(vec3(.02,.2,1.),vec3(.03,.78,1.),q2):mix(vec3(.25,.44,1.),vec3(.81,.88,1.),q2);B=A*.6;}
  else if(uMode==2){A=q<.33?vec3(1.,.22,.24):q<.66?vec3(.92,.94,1.):vec3(.2,.42,1.);B=mix(A,vec3(.6,.5,.8),.5)*.5;}
  else if(uMode==3){A=hue(q);A=mix(A,vec3(1.),.15);B=hue(q+.22);}
  else if(uMode==4){A=mix(vec3(.25,1.,.35),vec3(.8,1.,.6),q2*q2);B=vec3(.02,.4,.12);}
  else if(uMode==5){A=mix(vec3(.35,.62,1.),vec3(.95,.98,1.),q2);B=vec3(.06,.22,.9);}
  else{A=mix(vec3(1.,.55,.15),vec3(1.,.2,.5),q);B=vec3(.5,.1,.7);}
  float g=uGain*(.035+1.25*pow(R(k+4u),6.))*smoothstep(1.,.72,z)*smoothstep(.05,.55,near);
  if(uSplit>0.)g*=smoothstep(.05,.3,abs(d.y));vC=A*g;vC2=B*g;if(g<.002)gl_Position=vec4(2.,2.,2.,1.);}
`;
  const FS_TRAIL =
    HEAD +
    `in vec2 vP;in vec3 vC,vC2;flat in vec2 vS;out vec4 o;
void main(){float x=max(abs(vP.x)-vS.x,0.);float t=clamp(vP.x/max(vS.x,.5)*.5+.5,0.,1.);float d2=x*x+vP.y*vP.y;
  float g=exp(-d2*1.6)+.12*exp(-d2*.45);float al=smoothstep(0.,.35,t)*(1.-.45*smoothstep(.85,1.,t));o=vec4(mix(vC2,vC,smoothstep(.1,.8,t))*g*al,0.);}`;

  /* ---- transition: location and warp frames in, one HDR frame out. uP: 0 location, 1 warp ---- */
  /* One program for each transition (kind, see TRANSITIONS): with all of them in one, behind a uniform, an integrated GPU pays for
     every branch at every pixel. For the same reason every read here names its mip level: textures read inside a branch
     otherwise make it work out the others too. Nothing read here has more than one level */
  const FS_MIX = (kind) =>
    HEAD +
    `const int uKind=${kind};` +
    `
uniform sampler2D uA,uW;uniform sampler3D uNoise;uniform vec2 uRes;uniform float uP,uInv,uT,uFlash,uCalm;uniform vec3 uTint,uB1,uB2;uniform vec2 uFo;uniform vec3 uTw;uniform float uSpin,uWind,uHold;out vec4 o;vec2 gAsp;vec4 tn(vec3 p){return textureLod(uNoise,p,0.);}vec4 tl(sampler2D s,vec2 p){return textureLod(s,p,0.);}
float S5(float z){z=clamp(z,0.,1.);return z*z*z*(z*(z*6.-15.)+10.);}
float J(){return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));}
/* q is measured from the warp's vanishing point, which is not always the middle of the frame.
   Direction: everything moves outward, on the way in and on the way out. A streak that grows samples toward the centre
   (positive); one that shrinks has to sample away from it (negative), so its tail catches up instead of falling back. */
vec2 uvq(vec2 q){return (q+uFo)/gAsp*.5+.5;}
/* Lines. The streaks of a warp lie on curves: straight out, turned by lean(r). k.x is the corkscrew, k.y the winding of the
   tunnel wall. Whatever moves along them has to follow the curve, or it cuts across the picture. */
vec2 rt(vec2 v,float a){float s=sin(a),c=cos(a);return vec2(c*v.x-s*v.y,s*v.x+c*v.y);}
float lean(float r,vec2 k){return k.x*log(4.*r+1.)-k.y/(r+.04);}
vec2 bent(vec2 v,vec2 k){return k==vec2(0.)?v:rt(v,-lean(length(v),k));}
vec3 rb(sampler2D s,vec2 q,float a,float ch,float dr,vec2 k){float sp=a+ch*2.;if(sp<.002)return tl(s,uvq(q)).rgb;if(k!=vec2(0.))q=rt(q,lean(length(q),k));vec3 c=vec3(0.),w=vec3(0.);float j=J(),kc=clamp(ch*3./sp,0.,1.);
   for(int i=0;i<8;i++){float f=(float(i)+j)/8.;vec3 h=mix(vec3(1.),max(1.-abs(vec3(1.,.5,0.)-f)*2.,0.),kc);c+=tl(s,uvq(bent(q*(1.+dr*(ch-sp*f)),k))).rgb*h;w+=h;}return c/w;}
vec3 two(vec2 qa,float aa,float ca,vec2 qw,float ab,float cb,float m,vec2 k){vec3 a=vec3(0.),b=vec3(0.);float dr=uInv>.5?-1.:1.;if(m<.998)a=rb(uA,qa,aa,ca,dr,vec2(0.));if(m>.002)b=rb(uW,qw,ab,cb,-dr,k);return mix(a,b,m);}
/* Streaks. A plain motion blur averages detail into mush; three things keep it stringy:
   every streak has its own length and phase (st, constant along the motion), bright samples
   outweigh dark ones so stars draw lines, and the taps follow the real path (rotate + zoom). */
vec3 smear(sampler2D s,vec2 q,float ang,vec2 zm,float ch,float st,float k,vec2 ln){
  float e=abs(ang)+length(zm)+ch;if(e<.004)return tl(s,uvq(q)).rgb;if(ln!=vec2(0.))q=rt(q,lean(length(q),ln));
  vec3 c=vec3(0.),w=vec3(0.);float kc=clamp(ch*3./e,0.,1.),L=mix(1.,.25+1.5*st,k),j=mix(J(),fract(st*9.+J()*.5),k);
  for(int i=0;i<12;i++){float f=(float(i)+j)/12.;float a=ang*f*L;vec2 z=max(vec2(1.+ch)-(zm*L+2.*ch)*f,vec2(.02));
    vec3 x=tl(s,uvq(bent(mat2(cos(a),sin(a),-sin(a),cos(a))*q*z,ln))).rgb;float l=dot(x,vec3(.33));
    vec3 h=mix(vec3(1.),max(1.-abs(vec3(1.,.5,0.)-f)*2.,0.),kc)*(1.+k*4.5*l/(1.+l));c+=x*h;w+=h;}
  return c/w;}
vec3 both(vec2 qa,vec2 za,float ca,vec2 qw,vec2 zb,float cb,float m,float st,float k,vec2 ln){vec3 a=vec3(0.),b=vec3(0.);
  if(m<.998)a=smear(uA,qa,0.,za,ca,st,k,vec2(0.));if(m>.002)b=smear(uW,qw,0.,zb,cb,st,k,ln);return mix(a,b,m);}
/* light trails that run along the same lines: v is position along the streak */
float trails(vec3 lane,float v){float a=tn(vec3(lane.xy,v*.30+lane.z)).g,b=tn(vec3(lane.xy*1.9+.3,v*.18+lane.z)).a;return pow(clamp(a*.75+b*.62-.08,0.,1.3),7.)*(1.-.5*uCalm);}
void main(){vec2 u=gl_FragCoord.xy/uRes;vec2 asp=vec2(uRes.x/uRes.y,1.);gAsp=asp;vec2 q=(u-.5)*2.*asp-uFo;float r=length(q);float p=uP;vec3 c;float rmax=length(asp)*1.08+length(uFo);float e=uInv>.5?1.-p:p,gA=uInv>.5?-1.:1.,gW=-gA;/* e is time, 0 to 1 either way */
  /* One corkscrew for the whole frame: what is left of the warp's twist (uTw.x, see unwind in engine.js) also bends the light
     trails and the place we arrive at, so their lines never cross */
  vec2 ln=vec2(uTw.x,uWind);float wd=uTw.x*(log(4.*r+1.)-uHold);vec2 qa=uInv>.5?rt(q,wd):q;
  float hump=4.*p*(1.-p);float sk=smoothstep(.02,.35,hump);vec2 dir=rt(q/max(r,1e-4),wd-uWind*p/(r+.04)+uTw.y);float lr=log(r+.03);
  float st=smoothstep(.24,.76,tn(vec3(dir*3.6,.31)).a*.6+tn(vec3(dir*1.7,.77)).g*.4);
  if(uKind==0){float m=smoothstep(.52,.66,p);c=both(qa,vec2(.62*p*p+.12*sk)*gA,.007*p,q,vec2(.55*(1.-p))*gW,0.,m,st,sk,ln);
    float t=trails(vec3(dir*2.6,.1),lr-uT*2.2);c+=(uTint+.15)*t*hump*smoothstep(.04,.5,r)*.95;
    float f=exp(-pow((p-.57)*9.,2.));c+=uTint*f*uFlash*(1.5*exp(-r*3.4)+.05);}
  else if(uKind==1){float R=pow(e,2.2)*rmax*1.25;float n=tn(vec3(dir*1.1,uT*.2)).g-.5;float d=r-R*(1.+n*.22+(st-.5)*.42);float in_=smoothstep(.05+R*.1,-.05-R*.1,d);
    float m=uInv>.5?1.-in_:in_;c=both(qa,vec2(.68*p*sk+.1*p)*gA,.009*p,q,vec2(.5*(1.-p))*gW,0.,m,st,sk,ln);
    float t=trails(vec3(dir*2.8,.4),lr-uT*1.9);c+=uTint*t*hump*.85*smoothstep(.03,.4,r);c+=uTint*exp(-abs(d)*(11.-4.*e))*(.35+1.1*st)*.8*hump;}
  else if(uKind==2){float R=pow(e,1.6)*rmax*1.7;
    /* One rotation, travelling as a wave. Every radius turns through the same total angle, the eye first and the rim last,
       so the picture starts straight, winds from the middle outward, and comes out straight again as the rim catches up.
       Nothing ever turns back. The outgoing image has turned by A, the incoming one still has A-TH to go. */
    float TH=mix(5.,3.,uCalm)-.85*abs(uTw.z)*uInv;/* uCalm: turns less, and its light at half, for that sweeps round with it. See calm in engine.js */float x=min(r/rmax,1.);x=x*x*(3.-2.*x);float A=TH*S5((e-.36*x)/.64),Ab=TH*S5((e-.05-.36*x)/.64),y=1.-e;
    float an=atan(q.y,q.x)*uSpin,to=A,ti=A-TH,so=(Ab-A)*.40,si=so;
    float co=cos(to),no=sin(to)*uSpin,ci=cos(ti),ni=sin(ti)*uSpin;
    /* the pull: the outgoing picture is drawn out of the eye and past us, hardest at the centre; the incoming one wells up
       from a point in the eye and settles. Leaving a still scene it starts from rest, leaving a warp it is already moving */
    float rn=r/rmax,po=uInv>.5?e*(.30+.45*e+.25*e*e):e*e*(.60+.40*e),pi_=y*y*(.35+.65*y);float zmo=exp(-3.8*po)*pow(rn+.02,1.6*po),zmi=exp(2.8*pi_)*pow(rn+.02,-.70*pi_);
    /* out of a corkscrew the pull runs along the spirals, not straight out: across them it would look like turning back */
    float kr=uTw.x*uInv;vec2 qo=kr==0.?q*zmo:rt(q,kr*(log(4.*r+1.)-log(4.*r*zmo+1.)))*zmo;vec2 ko=mat2(co,no,-no,co)*qo,ki=mat2(ci,ni,-ni,ci)*qa*zmi;
    float sa=an+A+uSpin*(wd+uTw.y)*uInv;
    vec2 sd=vec2(cos(sa),sin(sa));float s2=smoothstep(.24,.76,tn(vec3(sd*3.4,.52)).a*.6+tn(vec3(sd*1.5,.12)).g*.4);
    float n=tn(vec3(sd*.7,r*.5-uT*.25)).r,arms=.5+.5*sin(sa*3.+n*3.);float d=r-R*(.72+.35*arms*n+.25*n+(s2-.5)*.30);
    float in_=smoothstep(.10,-.06,d);vec2 zo=vec2(.80*e*(2.-e)),zi=vec2(-.95*y*(2.-y));vec3 a=vec3(0.),b=vec3(0.);float ch=.004*hump;
    if(uInv>.5){if(in_<.998)a=smear(uW,ko,so*uSpin,zo,ch,s2,sk,ln);if(in_>.002)b=smear(uA,ki,si*uSpin,zi,ch,s2,sk,vec2(0.));}
    else{if(in_<.998)a=smear(uA,ko,so*uSpin,zo,ch,s2,sk,vec2(0.));if(in_>.002)b=smear(uW,ki,si*uSpin,zi,ch,s2,sk,ln);}c=mix(a,b,in_);
    float t=trails(vec3(sd*2.5,.6),lr*.85-uT*1.9-e*e*3.6);c+=uTint*t*hump*1.15*smoothstep(.02,.35,r);
    /* depth in the eye */
    c*=1.-.55*hump*exp(-r*r*26.)*(1.-in_*.6);
    c+=uTint*(exp(-abs(d)*8.)*(.3+1.2*arms*n)*(.4+1.1*s2)+.35*exp(-max(d,0.)*2.)*n*arms*s2)*hump*1.4*(1.-.5*uCalm);}
  else if(uKind==3){float R=e*e*rmax*1.3+e*.02;float d=r-R;float w=.05+.16*R;float k=exp(-d*d/(w*w));float su=1.-.18*k*sign(d)*hump*(1.+R)*smoothstep(1.3,.6,R)/max(r,.05);
    float in_=smoothstep(.012,-.012,d);float m=uInv>.5?1.-in_:in_;float ch=.012*k;c=two(qa*su,.06*k+.1*p*p,ch,q*su,.06*k,ch,m,ln);
    float l=exp(-abs(d)*60.)+.35*exp(-abs(d-.07*R)*70.)+.2*exp(-abs(d-.13*R)*70.);c+=uTint*l*1.2*smoothstep(0.,.08,e)*smoothstep(1.,.7,e);}
  else if(uKind==4){float a=.92*smoothstep(0.,.55,p),b=.85*smoothstep(1.,.45,p);float m=smoothstep(.38,.68,p);c=both(qa,vec2(a)*gA,.05*p,q,vec2(b)*gW,.05*(1.-p),m,st,sk,ln);
    float v=lr-uT*1.3;vec3 t=vec3(trails(vec3(dir*2.2,.2),v),trails(vec3(dir*2.2,.2),v+.22),trails(vec3(dir*2.2,.2),v+.44));
    vec3 h=.5+.5*cos(TAU*(vec3(0.,.33,.67)+r*.7-e*1.5+st*.35));c*=mix(vec3(1.),h*(.45+1.25*st),hump*.6);c+=t*hump*.95*smoothstep(.03,.4,r)+uTint*exp(-r*3.5)*hump*.3;}
  else if(uKind==5){float s=max(1.-smoothstep(0.,.56,p),.0);float y=q.y/max(s,.004);float lane=smoothstep(.24,.76,tn(vec3(y*2.1,.3,.6)).a*.6+tn(vec3(q.y*3.1,.7,.2)).g*.4);
    /* squeezed one way means drawn out the other: every line smears sideways */
    vec2 k=vec2(q.x*(1.-gA*.25*(1.-s)),y);float in_=step(abs(y+uFo.y),1.)*step(.006,s);float op=smoothstep(.5,1.,p)*(1.+abs(uFo.y));float wy=smoothstep(op*1.25+.004,op*1.25-.12*op-.004,abs(q.y))*step(.5,p);
    float pull=.85*smoothstep(0.,.45,p)*sk;if(in_>.5)c=smear(uA,k,0.,vec2(pull*gA,0.),.004*p,lane,sk,vec2(0.));else c=smear(uW,q,0.,vec2(.80*max(1.-op,0.)*sk,.06*(1.-p))*gW,0.,lane,sk,vec2(0.))*mix(.10*smoothstep(0.,.25,p),1.,wy);
    float t=trails(vec3(q.y*2.6,.4,.3),abs(q.x)*.8-uT*1.8)+.6*trails(vec3(y*1.6,.9,.1),abs(q.x)*.6-uT*1.2)*in_;c+=uTint*t*hump*.85*(.25+.75*exp(-abs(q.y)*2.2));
    float ln=exp(-abs(q.y)*mix(14.,90.,hump))*smoothstep(.25,.52,p)*smoothstep(.95,.55,p);c+=uTint*ln*3.*exp(-abs(q.x)*.35);
    float eg=exp(-abs(abs(y+uFo.y)-1.)*s*30.)*step(.02,p)*step(p,.56);c+=uTint*eg*.5*p;}
  else{float n=tn(vec3(q*.32,uT*.05)).r*.78+tn(vec3(q*.8,uT*.08)).g*.22;n+=(r/rmax-.5)*.32;float th=mix(-.05,1.15,e);/* opens at the centre and burns outward */float d=n-th*.95+.02;
    float in_=smoothstep(.015,-.015,d);float m=uInv>.5?1.-in_:in_;c=two(qa,.15*p,.004*p,q,.15*(1.-p),0.,m,ln);
    /* the front is measured in pixels, not in noise units, so it stays one thin line instead of flooding wherever the noise is flat */
    float px=abs(d)/max(length(vec2(dFdx(d),dFdy(d))),2e-4)*1080./uRes.y;float on=smoothstep(0.,.08,p)*smoothstep(1.,.92,p);float vr=tn(vec3(q*1.7,uT*.35)).g;
    c*=1.-.72*on*exp(-px*.10);c+=on*(uB1*exp(-px*px*.16)*(1.1+1.1*vr)+uB2*exp(-px*.17)*(.25+.75*vr)*(d*(uInv>.5?-1.:1.)>0.?.75:.22));}
  o=vec4(c,1.);}
`;

  /* ---- light shafts ---- M: what the light can shine through, quarter size. B: that, smeared outward from the light, twice.
   C: added back only where there is gas to catch it. Planets are the same spheres the scene drew, so shadows line up. */
  const RAY =
    HEAD +
    VIEW +
    `uniform samplerCube uSky;uniform sampler2D uTex;uniform vec2 uLn;uniform vec4 uBo[6];uniform float uVol;out vec4 o;
float block(vec3 rd,float soft){float k=1.;for(int i=0;i<6;i++){vec4 b=uBo[i];if(b.w<=0.)continue;float D=length(b.xyz),c=dot(rd,b.xyz)/D;if(c<=0.)continue;float a=acos(min(c,1.)),r=asin(min(b.w/D,1.));k*=smoothstep(r-soft*.5,r+soft,a);}return k;}
vec3 dir(vec2 n){return normalize(uBasis*vec3(n*uTan,-1.));}
`;
  const FS_RAYM =
    RAY +
    `uniform sampler2D uCl;void main(){vec2 u=gl_FragCoord.xy/uRes,n=u*2.-1.;vec3 rd=dir(n);vec2 v=(n-uLn)*vec2(uRes.x/uRes.y,1.);float r=length(v);vec2 a=v/max(r,1e-4);
  vec3 s=texture(uSky,rd).rgb;s*=s*2.;float den=dot(s,vec3(.33));
  float gap=uVol>.5?1.-texture(uCl,u).a:exp(-den*2.2)*(.08+2.6*smoothstep(.41,.64,texture(uNoise,vec3(a*.95,r*.10+uT*.006)).r*.6+texture(uNoise,vec3(a*2.3,.4+uT*.009)).g*.4));
  o=vec4((exp(-r*1.5)*1.1+exp(-r*r*30.)*1.6)*gap*block(rd,.012));}`;
  /* H: shafts out of an unfinished shell. The light is at its centre, so a point in space is lit only where the shell is open
     between the two. Follow the view ray through the space around the shell and add up the lit parts; what is behind the
     shell shows only through openings on both sides */
  const FS_RAYH =
    RAY +
    `uniform vec3 uC;uniform float uR,uSeed;uniform mat3 uRot;uniform vec4 uPar;const float RM=2.7;
float open(vec3 p){return smoothstep(uPar.x-.04,uPar.x+.02,.5+(texture(uNoise,p*.36+uSeed).r-.5)*1.5);}
float lit(vec3 p){float r=length(p);vec3 n=p/r;float f=clamp((RM-r)/(RM-1.),0.,1.);return open(n)*(r<1.?pow(r,8.):f*f/(r*r));}
/* front of the shell, inside it, behind it. The three meet at the rim, so an open stretch shows no edge */
void main(){vec2 n=gl_FragCoord.xy/uRes*2.-1.;vec3 rd=dir(n),ro=uRot*(-uC)/uR,d=uRot*rd;o=vec4(0.);float b=dot(ro,d),q=dot(ro,ro)-b*b;if(q>RM*RM)return;
  float h=sqrt(RM*RM-q),t0=max(-b-h,0.),t1=-b+h;if(t1<=0.)return;float g=sqrt(max(1.-q,0.)),ti=max(-b-g,t0),te=max(-b+g,ti),c=0.,s=(ti-t0)/8.;for(int i=0;i<8;i++)c+=lit(ro+d*(t0+(float(i)+.5)*s))*s;
  float k=1.;if(q<1.){float w=smoothstep(.05,.55,g);c*=1.-.7*w;k=mix(1.,smoothstep(0.,.5,open(normalize(ro+d*ti))),w);if(k>.01){s=(te-ti)/4.;for(int i=0;i<4;i++)c+=k*lit(ro+d*(ti+(float(i)+.5)*s))*s;k*=mix(1.,smoothstep(0.,.5,open(normalize(ro+d*te))),w);}}
  if(k>.01){s=(t1-te)/8.;for(int i=0;i<8;i++)c+=k*lit(ro+d*(te+(float(i)+.5)*s))*s;}
  /* streaks go by angle around the star and start at the shell: noise on the sphere itself would draw its outline */
  vec3 a=normalize(ro-d*b);o=vec4(c*mix(1.,.16+1.4*smoothstep(.35,.66,texture(uNoise,a*1.1+uSeed*.7).r*.6+texture(uNoise,a*2.1+uSeed).r*.4),smoothstep(.95,1.8,sqrt(max(q,0.)))));}`;
  const FS_RAYB =
    HEAD +
    `uniform sampler2D uTex;uniform vec2 uRes,uLn;uniform float uLen;out vec4 o;void main(){vec2 u=gl_FragCoord.xy/uRes,d=(uLn*.5+.5-u)*uLen;float c=0.,w=0.;for(int i=0;i<10;i++){float f=float(i)/10.,k=1.-.55*f;vec2 q=u+d*f;c+=texture(uTex,q).r*k;w+=k;}o=vec4(c/w);}`;
  const FS_RAYC =
    RAY +
    `uniform vec3 uSun;uniform float uGain,uShell;void main(){vec2 u=gl_FragCoord.xy/uRes,n=u*2.-1.;vec3 rd=dir(n);float k=texture(uTex,u).r;if(k<.002)discard;vec3 s=texture(uSky,rd).rgb;s*=s*2.;float l=dot(s,vec3(.33));
  /* gas takes the light's colour and gives some of its own back; clear space shows almost nothing */
  vec3 g=uShell>.5?vec3(.15)+s*.8:uVol>.5?vec3(.75):vec3(.045)+(s*3.0+l*1.35)*(1./(1.+l*2.2));o=vec4(uSun*g*k*uGain*.58*mix(uShell>.5?0.:.30,1.,block(rd,.004)),0.);}`;

  const FS_DOWN =
    HEAD +
    `uniform sampler2D uTex;uniform vec2 uRes;uniform float uFirst;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy/uRes,t=.5/uRes;vec3 c=vec3(0.);vec3 a=texture(uTex,u).rgb*4.;vec3 b=texture(uTex,u+t*vec2(-2.,-2.)*.75).rgb+texture(uTex,u+t*vec2(2.,-2.)*.75).rgb+texture(uTex,u+t*vec2(-2.,2.)*.75).rgb+texture(uTex,u+t*vec2(2.,2.)*.75).rgb;
  c=(a+b)*.125;if(uFirst>.5){c=min(c,vec3(24.));float l=max(c.r,max(c.g,c.b));c*=smoothstep(.45,1.5,l);c/=1.+l*.06;}o=vec4(c,1.);}`;
  const FS_UP =
    HEAD +
    `uniform sampler2D uTex;uniform vec2 uRes,uTexel;uniform float uW;out vec4 o;
void main(){vec2 u=gl_FragCoord.xy/uRes,t=uTexel;vec3 c=texture(uTex,u).rgb*4.;c+=(texture(uTex,u+vec2(t.x,0.)).rgb+texture(uTex,u-vec2(t.x,0.)).rgb+texture(uTex,u+vec2(0.,t.y)).rgb+texture(uTex,u-vec2(0.,t.y)).rgb)*2.;
  c+=texture(uTex,u+t).rgb+texture(uTex,u-t).rgb+texture(uTex,u+vec2(t.x,-t.y)).rgb+texture(uTex,u+vec2(-t.x,t.y)).rgb;o=vec4(c/16.*uW,1.);}`;
  const FS_POST =
    HEAD +
    /* uWave: a wave running out through space itself from a blast, as it bends the whole picture: its middle, how far out the
       front is, how strong. uWell: how much the space round the fire is still bent, how far that reaches, how much light
       gathers in the front. All in units of half the picture's height */
    `uniform sampler2D uTex,uBloom;uniform vec2 uRes;uniform float uT,uBl,uFade;uniform vec4 uWave;uniform vec3 uWell;out vec4 o;
vec3 pick(vec2 v){v=1.-abs(1.-abs(v));return textureLod(uTex,v,0.).rgb+textureLod(uBloom,v,0.).rgb*uBl;}
vec3 bent(vec2 u){vec2 as=vec2(uRes.x/uRes.y,1.),q=(u*2.-1.)*as-uWave.xy;float d=max(length(q),1e-4),w=.07+.11*uWave.z,x=(d-uWave.z)/w;
  /* the front pushes outwards, and two weaker ones follow it */
  float f=exp(-x*x),s=uWave.w*w*.72*(f-.5*exp(-(x+1.8)*(x+1.8))+.3*exp(-(x+3.4)*(x+3.4)))*min(1.,d/w),g=s+uWell.x*d*exp(-d*d/(uWell.y*uWell.y));
  vec2 m=.5/as,k=(uWave.xy+q-q/d*g)*m+.5,e=q/d*s*m*.035;vec3 c=vec3(pick(k+e).r,pick(k).g,pick(k-e).b);
  return c*(1.+.9*f*f*uWave.w*uWell.z)+vec3(.030,.048,.085)*f*f*uWave.w*uWell.z;}
void main(){vec2 u=gl_FragCoord.xy/uRes;vec3 c=uWave.w+uWell.x>0.?bent(u):textureLod(uTex,u,0.).rgb+textureLod(uBloom,u,0.).rgb*uBl;vec2 q=u-.5;c*=1.-dot(q,q)*.55;c*=uFade;
  c=max(c,0.)*.92;c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,1.1);
  c=pow(clamp(c,0.,1.),vec3(1./2.2));vec2 g=gl_FragCoord.xy+fract(uT)*61.;float n=fract(52.9829189*fract(dot(g,vec2(.06711056,.00583715))));o=vec4(c+(n-.5)*(1.6/255.),1.);}`;

  /* The lights on a battle station's hull, the same in the picture from afar (objects.js) and the one from close by (trench.js).
     Needs hs(). u: the place in radians, px: a pixel in radians, eq: how near the groove. A light stays a point about a pixel
     wide however near we come: what grows is the gap between two of them, and in that gap finer ones come up */
  const LAMPS = `vec3 lamps(vec2 u,float px,float eq){vec3 c=vec3(0.);float k=300.;for(int i=0;i<3;i++){float s=float(i)*13.,w=px*k,on=smoothstep(1.26,.36,w);if(on<=0.)break;
  vec2 q=u*k,id=floor(q),f=fract(q)-.5;float h=hs(id+3.+s);if(h>(i==0?.975:.965)-.05*eq&&hs(floor(id/9.)+5.+s)>.42){f-=(vec2(hs(id+11.),hs(id+17.))-.5)*.3;f/=min(max(vec2(.10,.07),.60*w),.5);
    float b=fract(h*571.3);c+=mix(vec3(1.,.82,.52),vec3(.84,.92,1.),step(.8,fract(h*913.7)))*(.45+1.5*b*b)*exp(-dot(f,f)*1.1)*on;}k*=3.;}return c;}`;

  window.WARP_SHADERS = {
    VIEW,
    LAMPS,
    FS_RAYM,
    FS_RAYB,
    FS_RAYH,
    FS_RAYC,
    HEAD,
    VS_FULL,
    FS_SKY,
    FS_HEIGHT,
    FS_ROCK,
    FS_CLOUD,
    FS_GAS,
    FS_SKYDRAW,
    VS_STAR,
    VS_FAINT,
    FS_STAR,
    VS_BODY,
    FS_PLANET,
    FS_SUN,
    VS_STREAM,
    FS_STREAM,
    FS_HOLE,
    VS_ROCKS,
    FS_ROCKS,
    FS_VOL,
    FS_BLIT,
    VS_FLARE,
    FS_FLARE,
    VS_TRAIL,
    FS_TRAIL,
    FS_MIX,
    FS_DOWN,
    FS_UP,
    FS_POST,
  };
})();
