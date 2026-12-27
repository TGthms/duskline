'use strict';
// Optional offline art pass. Run "node tools/render-clouds.js" to rebuild the
// cloud textures, or pass a texture name to rebuild only that formation.
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');

const skies = [
  { name: 'clouds', width: 1152, offset: 22, quality: .9 },
  { name: 'broken', width: 640, offset: 51, quality: .78 },
  { name: 'cirrus', width: 640, offset: 38, quality: .9 },
  { name: 'storm', width: 768, offset: 89, quality: .77 }
];

const fragment = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler3D field;
uniform vec2 resolution;
uniform float offset;
uniform bool storm, cirrus, broken;
out vec4 color;

float n(vec3 p) { return textureLod(field,p/128.,0.).x-.5; }
float base(vec3 p) {
  vec3 q = p+vec3(offset,15.7,25.3);
  float mass = .265-.28*abs(p.z)-.255*p.y-.37*exp(-p.x*p.x*.32);
  if (broken) mass = .19-.34*abs(p.z)-.22*p.y-.15*cos(1.9*p.x+.7*p.y);
  if (storm) mass = .56-.46*abs(p.z)-.028*p.y;
  if (cirrus) mass = -.12-.38*abs(p.z)-.07*p.y;
  return mass+n(q*.82)*.79+n(q*1.93)*.46+n(q*4.17)*.27;
}
float volume(vec3 p) {
  return base(p)+n(p*9.4)*.16+n(p*19.1)*.092+n(p*40.)*.055+n(p*83.)*.028;
}
void main() {
  vec2 uv = (gl_FragCoord.xy/resolution.xy-.5)*vec2(7.,-3.2);
  if (cirrus) uv = vec2(uv.x*.65,uv.y*1.8+.43*uv.x);
  if (storm) uv *= vec2(.68,1.35);
  float jitter = n(vec3(gl_FragCoord.xy,5.));
  vec4 sum = vec4(0.);
  vec3 L = normalize(storm ? vec3(-.8,.42,.19) : vec3(-.7,-.37,.68));
  for (int i=0; i<66; i++) {
    vec3 p = vec3(uv,-1.72+(float(i)+jitter)*.052);
    p += vec3(n(p*1.73),n(p*1.73+17.),n(p*1.73+12.))*.29;
    p += vec3(n(p*5.81),n(p*5.81+8.),n(p*5.81-3.))*.084;
    float d = volume(p);
    if (d<=0.) continue;
    // Estimate shadowing along the light ray, coarsening distant samples.
    float occ = max(0.,volume(p+L*.092))*.55+max(0.,base(p+L*.22))*.9+max(0.,base(p+L*.5))*1.15;
    float sun = exp((storm ? -4. : -2.5)*occ);
    float up = clamp(.56-p.y*.047,0.,1.);
    vec3 c = mix(vec3(.37,.465,.60),vec3(.73,.79,.88),up)+sun*vec3(.48,.434,.38);
    if (storm) c = mix(vec3(.16,.22,.32),vec3(.88,.94,1.),sun);
    float a = 1.-exp((cirrus ? -1.2 : -1.52)*d);
    sum += (1.-sum.a)*vec4(c*a,a);
    if (sum.a>.995) break;
  }
  color = storm ? vec4(sum.rgb+vec3(.85,.9,.97)*(1.-sum.a),1.) : vec4(sum.rgb/max(.0001,sum.a),sum.a);
}`;

function render({ name, width, offset, quality, fragment }) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = width/2;
  const gl = canvas.getContext('webgl2', { premultipliedAlpha:false, antialias:false });
  if (!gl) throw new Error('Cloud authoring requires WebGL 2');
  const program = gl.createProgram();
  function attach(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  attach(gl.VERTEX_SHADER, '#version 300 es\nvoid main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}');
  attach(gl.FRAGMENT_SHADER, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  let state = 11;
  const noise = Uint8Array.from({length:128**3}, () => (state = (Math.imul(1664525,state)+1013904223)>>>0)>>>24);
  gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texImage3D(gl.TEXTURE_3D,0,gl.R8,128,128,128,0,gl.RED,gl.UNSIGNED_BYTE,noise);
  const uniform = key => gl.getUniformLocation(program,key);
  gl.uniform2f(uniform('resolution'), canvas.width, canvas.height);
  gl.uniform1f(uniform('offset'), offset);
  gl.uniform1i(uniform('cirrus'), name === 'cirrus');
  gl.uniform1i(uniform('storm'), name === 'storm');
  gl.uniform1i(uniform('broken'), name === 'broken');
  gl.drawArrays(gl.TRIANGLES,0,3);
  if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw new Error('Cloud render failed');
  return canvas.toDataURL('image/webp',quality);
}

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const sky of skies) {
      if (process.argv[2] && sky.name !== process.argv[2]) continue;
      const url = await page.evaluate(render, {...sky, fragment});
      if (!url.startsWith('data:image/webp;base64,')) throw new Error('WebP encoding failed');
      const file = path.join(__dirname, '..', 'assets', 'sky-' + sky.name + '.webp');
      fs.writeFileSync(file, Buffer.from(url.split(',')[1],'base64'));
    }
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
