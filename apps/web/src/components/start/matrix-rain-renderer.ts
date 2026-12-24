import type { RainAtlas, RainSprite } from '@/components/start/matrix-rain-atlas'

export type RainRenderer = {
  setAtlas: (atlas: RainAtlas) => void
  begin: () => void
  /** Queue one sprite centered on a device-pixel position. */
  add: (sprite: RainSprite, centerX: number, centerY: number, alpha: number) => void
  end: () => void
  dispose: () => void
}

/**
 * WebGL draws the whole field in one call. Without a GPU it would be emulated
 * on the CPU, so those machines get plain 2D copies instead.
 */
export function createRainRenderer(
  canvas: HTMLCanvasElement,
  onRestore: () => void
): RainRenderer | null {
  const gl = canvas.getContext('webgl2', {
    antialias: false,
    depth: false,
    failIfMajorPerformanceCaveat: true,
    powerPreference: 'low-power',
  })
  if (gl) return createWebGLRenderer(canvas, gl, onRestore)

  const context = canvas.getContext('2d')
  return context ? create2DRenderer(canvas, context) : null
}

function create2DRenderer(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D
): RainRenderer {
  let atlas: RainAtlas | null = null

  return {
    setAtlas(next) {
      atlas = next
    },
    begin() {
      context.clearRect(0, 0, canvas.width, canvas.height)
    },
    add({ left, top, size }, centerX, centerY, alpha) {
      if (!atlas) return
      context.globalAlpha = alpha
      const x = centerX - size / 2
      const y = centerY - size / 2
      context.drawImage(atlas.canvas, left, top, size, size, x, y, size, size)
    },
    end() {
      context.globalAlpha = 1
    },
    dispose() {},
  }
}

const VERTEX_SHADER = `#version 300 es
uniform vec2 view;
layout(location = 0) in vec2 center;
layout(location = 1) in vec3 region;
layout(location = 2) in float alpha;
out vec3 vRegion;
out float vAlpha;
void main() {
  vec2 clip = center / view * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  gl_PointSize = region.z;
  vRegion = region;
  vAlpha = alpha;
}`

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
uniform sampler2D atlas;
in vec3 vRegion;
in float vAlpha;
out vec4 color;
void main() {
  vec2 texel = vRegion.xy + gl_PointCoord * vRegion.z;
  color = texture(atlas, texel / vec2(textureSize(atlas, 0))) * vAlpha;
}`

/** Center x and y, sprite left, top, and size, then alpha. */
const FLOATS_PER_SPRITE = 6

function createWebGLRenderer(
  canvas: HTMLCanvasElement,
  gl: WebGL2RenderingContext,
  onRestore: () => void
): RainRenderer {
  let data = new Float32Array(4096 * FLOATS_PER_SPRITE)
  let count = 0
  let atlas: RainAtlas | null = null
  let release = () => {}
  let view: WebGLUniformLocation | null = null

  const uploadAtlas = () => {
    if (!atlas) return
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas)
  }

  const setup = () => {
    const program = gl.createProgram()
    const shaders = [
      [gl.VERTEX_SHADER, VERTEX_SHADER] as const,
      [gl.FRAGMENT_SHADER, FRAGMENT_SHADER] as const,
    ].map(([type, source]) => {
      const shader = gl.createShader(type)
      if (!shader) return null
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      return shader
    })
    gl.linkProgram(program)
    for (const shader of shaders) gl.deleteShader(shader)
    gl.useProgram(program)
    view = gl.getUniformLocation(program, 'view')

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    const stride = FLOATS_PER_SPRITE * 4
    const attributes = [
      [2, 0],
      [3, 8],
      [1, 20],
    ] as const
    attributes.forEach(([size, offset], location) => {
      gl.enableVertexAttribArray(location)
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset)
    })

    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    uploadAtlas()

    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

    release = () => {
      gl.deleteTexture(texture)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    }
  }

  const onLost = (event: Event) => event.preventDefault()
  const onRestored = () => {
    setup()
    onRestore()
  }
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)
  setup()

  return {
    setAtlas(next) {
      atlas = next
      uploadAtlas()
    },
    begin() {
      count = 0
    },
    add({ left, top, size }, centerX, centerY, alpha) {
      const offset = count * FLOATS_PER_SPRITE
      if (offset === data.length) {
        const grown = new Float32Array(data.length * 2)
        grown.set(data)
        data = grown
      }
      data[offset] = centerX
      data[offset + 1] = centerY
      data[offset + 2] = left
      data[offset + 3] = top
      data[offset + 4] = size
      data[offset + 5] = alpha
      count += 1
    },
    end() {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(view, canvas.width, canvas.height)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, count * FLOATS_PER_SPRITE), gl.STREAM_DRAW)
      gl.drawArrays(gl.POINTS, 0, count)
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      release()
    },
  }
}
