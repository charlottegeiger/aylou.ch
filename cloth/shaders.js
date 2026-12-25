/** One triangle covering the whole image; e runs from −1 to 1. */
export const FULLSCREEN = `#version 300 es
out vec2 e; void main(){ e = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4. - 1.; gl_Position = vec4(e, 1, 1); }`;
