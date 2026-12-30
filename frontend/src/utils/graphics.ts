/**
 * What this computer can draw. 'none': no WebGL at all. 'slow': WebGL without
 * a graphics card behind it, or a machine with little memory or few cores.
 */
export type Graphics = 'good' | 'slow' | 'none'

function detect(): Graphics {
  const context = (options?: WebGLContextAttributes) => {
    const gl = document.createElement('canvas').getContext('webgl2', options)
    // Browsers keep only a few contexts alive; hand this one back at once.
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(gl)
  }
  try {
    if (!context({ failIfMajorPerformanceCaveat: true })) return context() ? 'slow' : 'none'
  } catch {
    return 'none'
  }
  const { deviceMemory = 8 } = navigator as Navigator & { deviceMemory?: number }
  return deviceMemory <= 4 || (navigator.hardwareConcurrency || 8) <= 2 ? 'slow' : 'good'
}

let known: Graphics | undefined

export const graphicsLevel = (): Graphics => (known ??= detect())
