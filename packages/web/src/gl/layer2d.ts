/**
 * The flat pictures over the 3D scene (lives, life bar, subtitles, captions, the results …), drawn into the same WebGL
 * canvas: a second, page-wide 2D canvas cost a weak graphics chip a full-screen clear and blend every frame. It has the
 * few canvas calls the drawing code uses, so that code draws on either.
 */

/** What the 2D layer's drawing code needs of a canvas context (a CanvasRenderingContext2D is one). */
export interface Layer2D {
  globalAlpha: number;
  drawImage(img: HTMLCanvasElement, dx: number, dy: number, dw: number, dh: number): void;
  drawImage(img: HTMLCanvasElement, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
}

const VS = `#version 300 es
uniform vec4 uRect; // x0 y0 x1 y1 in clip space
uniform vec4 uUV;
out vec2 vUV;
void main() {
  vec2 k = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vUV = mix(uUV.xy, uUV.zw, k);
  gl_Position = vec4(mix(uRect.xy, uRect.zw, k), 0.0, 1.0);
}`;
const FS = `#version 300 es
precision mediump float;
in highp vec2 vUV;
uniform sampler2D uTex;
uniform highp vec4 uClamp; // the source rectangle's outer texel centres: nothing beyond it bleeds in
uniform float uAlpha;
out vec4 outColor;
void main() { outColor = texture(uTex, clamp(vUV, uClamp.xy, uClamp.zw)) * uAlpha; }`;

export class GlLayer2D implements Layer2D {
  globalAlpha = 1;
  private readonly gl: WebGL2RenderingContext;
  private readonly prog: WebGLProgram;
  private readonly u: Record<'uRect' | 'uUV' | 'uClamp' | 'uAlpha', WebGLUniformLocation | null>;
  /** One texture a picture, kept as long as the picture is (they do not change once made). */
  private readonly textures = new WeakMap<HTMLCanvasElement, WebGLTexture>();
  private readonly vao: WebGLVertexArrayObject;
  private black?: HTMLCanvasElement;
  private dx = 0;
  private dy = 0;

  constructor(gl: WebGL2RenderingContext, link: (vs: string, fs: string) => WebGLProgram) {
    this.gl = gl;
    this.prog = link(VS, FS);
    this.vao = gl.createVertexArray()!;
    const at = (n: string) => gl.getUniformLocation(this.prog, n);
    this.u = { uRect: at('uRect'), uUV: at('uUV'), uClamp: at('uClamp'), uAlpha: at('uAlpha') };
  }

  /** Before the frame's pictures: the GL state for them (see Renderer.layer2D). */
  begin() {
    const gl = this.gl;
    this.globalAlpha = 1;
    this.dx = this.dy = 0;
    gl.useProgram(this.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindSampler(0, null);
    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // the colours are multiplied by their alpha, as a 2D canvas holds them
  }

  setTransform(_a: number, _b: number, _c: number, _d: number, e: number, f: number) {
    this.dx = e; // (only ever moved)
    this.dy = f;
  }

  fillBlack(x: number, y: number, w: number, h: number) {
    if (!this.black) {
      this.black = document.createElement('canvas');
      this.black.width = this.black.height = 1;
      this.black.getContext('2d')!.fillRect(0, 0, 1, 1);
    }
    this.drawImage(this.black, x, y, w, h);
  }

  drawImage(img: HTMLCanvasElement, ...a: number[]) {
    const gl = this.gl, iw = img.width, ih = img.height;
    const [sx, sy, sw, sh, x, y, w, h] = (a.length === 4 ? [0, 0, iw, ih, ...a] : a) as [number, number, number, number, number, number, number, number];
    if (!iw || !ih || !(w > 0) || !(h > 0) || this.globalAlpha <= 0) return;
    this.bind(img);
    const W = gl.drawingBufferWidth / 2, H = gl.drawingBufferHeight / 2, X = x + this.dx, Y = y + this.dy;
    gl.uniform4f(this.u.uRect, X / W - 1, 1 - Y / H, (X + w) / W - 1, 1 - (Y + h) / H);
    gl.uniform4f(this.u.uUV, sx / iw, sy / ih, (sx + sw) / iw, (sy + sh) / ih);
    const mx = Math.min(0.5, sw / 2), my = Math.min(0.5, sh / 2);
    gl.uniform4f(this.u.uClamp, (sx + mx) / iw, (sy + my) / ih, (sx + sw - mx) / iw, (sy + sh - my) / ih);
    gl.uniform1f(this.u.uAlpha, Math.min(1, this.globalAlpha));
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private bind(img: HTMLCanvasElement) {
    const gl = this.gl;
    let t = this.textures.get(img);
    if (t) return gl.bindTexture(gl.TEXTURE_2D, t);
    t = gl.createTexture()!;
    this.textures.set(img, t);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
}
