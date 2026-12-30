// Le tissu du bandeau : la photo de l'ancien site, qui ondule à peine, comme sous un souffle.
// Sans WebGL, ou pour qui préfère moins de mouvement, la photo reste simplement immobile.
const AMPLEUR = 0.014; // part de la largeur de la photo dont un pli se déplace, au plus
const VITESSE = 1.8; // 0.9 : deux fois plus lent
const IMAGES = 30; // par seconde

const SOMMETS = `attribute vec2 p; varying vec2 ecran; void main(){ ecran = p*.5+.5; gl_Position = vec4(p,0.,1.); }`;
const COULEUR = `precision highp float;
varying vec2 ecran;
uniform sampler2D photo;
uniform vec2 cadre;   // part de la photo visible, en largeur et en hauteur
uniform float proportion, temps, ampleur;
// De longues vagues lentes, de directions et de durées différentes : on ne voit jamais le mouvement se répéter.
vec2 souffle(vec2 q){
  float a = sin(dot(q, vec2( 5.1, 3.2)) - temps*.42);
  float b = sin(dot(q, vec2(-3.4, 6.3)) - temps*.31 + 1.7);
  float c = sin(dot(q, vec2( 9.2,-4.1)) - temps*.55 + 4.0);
  float d = sin(dot(q, vec2( 2.1, 1.3)) - temps*.17 + .6);
  return vec2(.40*a + .22*c + .38*d, .42*b + .20*c + .38*a*d);
}
void main(){
  vec2 uv = vec2(.5, .42) + (vec2(ecran.x, 1.-ecran.y) - vec2(.5, .42)) * cadre;
  vec2 q = vec2(uv.x, uv.y/proportion);
  vec2 s = souffle(q);
  // Là où le tissu se soulève vers la lumière, il s'éclaircit un peu.
  float pente = souffle(q + vec2(.03, -.02)).x - s.x;
  vec3 tissu = texture2D(photo, uv + ampleur*s*vec2(1., proportion)).rgb;
  gl_FragColor = vec4(tissu * (1. + .22*pente), 1.);
}`;

const canvas = document.querySelector('.bandeau canvas');
const calme = matchMedia('(prefers-reduced-motion:reduce)');

async function tendre() {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!gl) return;
  const photo = new Image();
  photo.src = canvas.dataset.photo;
  await photo.decode();

  const programme = gl.createProgram();
  for (const [genre, source] of [
    [gl.VERTEX_SHADER, SOMMETS],
    [gl.FRAGMENT_SHADER, COULEUR],
  ]) {
    const partie = gl.createShader(genre);
    gl.shaderSource(partie, source);
    gl.compileShader(partie);
    gl.attachShader(programme, partie);
  }
  gl.linkProgram(programme);
  if (!gl.getProgramParameter(programme, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(programme) || 'WebGL');
  gl.useProgram(programme);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(programme, 'p');
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, photo);
  for (const [nom, valeur] of [
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
  ])
    gl.texParameteri(gl.TEXTURE_2D, nom, valeur);
  const u = (nom) => gl.getUniformLocation(programme, nom);
  const proportion = photo.naturalWidth / photo.naturalHeight;
  const [cadre, temps] = [u('cadre'), u('temps')];
  gl.uniform1f(u('proportion'), proportion);
  gl.uniform1f(u('ampleur'), AMPLEUR);

  // La photo couvre le bandeau, avec une petite marge pour que ses bords n'apparaissent jamais.
  const mesurer = () => {
    const { clientWidth: l, clientHeight: h } = canvas;
    if (!l || !h) return;
    const finesse = Math.min(devicePixelRatio, 2);
    canvas.width = Math.round(l * finesse);
    canvas.height = Math.round(h * finesse);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const marge = 0.95;
    const p = l / h;
    gl.uniform2f(cadre, marge * Math.min(1, p / proportion), marge * Math.min(1, proportion / p));
  };
  let visible = true;
  let dernier = -Infinity;
  let age = 20 + Math.random() * 200; // s ; chaque visite commence ailleurs
  const dessiner = (t) => {
    requestAnimationFrame(dessiner);
    if (!visible || calme.matches || t - dernier < 1000 / IMAGES - 4) return;
    age += Math.min((t - dernier) / 1000, 0.1) * VITESSE;
    dernier = t;
    gl.uniform1f(temps, age);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.classList.add('vivant');
  };
  mesurer();
  new ResizeObserver(() => {
    mesurer();
    dernier = -Infinity;
  }).observe(canvas);
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
  }).observe(canvas);
  calme.addEventListener('change', () => canvas.classList.toggle('vivant', !calme.matches));
  requestAnimationFrame(dessiner);
}
tendre().catch((e) => console.info('Tissu immobile :', e.message));
