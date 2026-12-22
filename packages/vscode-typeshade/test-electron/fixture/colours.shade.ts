"use typeshade"

class Camera {
  pos: vec4
}

declare const cam: uniform<Camera>
declare const data: storage<array<f32>, "read_write">

@fragment
export function fs(uv: location<0, vec2>): vec4 {
  const gain = uv.x
  return cam.pos * gain
}

@compute([8, 8, 1])
export function cs(id: builtin<"global_invocation_id", vec3<u32>>) {
  data[id.x] = 1.
}
