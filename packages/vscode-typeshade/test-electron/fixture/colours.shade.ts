"use typeshade"

class Camera {
  pos: vec4
}

class Ray {
  reach: f32 = 1.
  point(t: f32): f32 {
    return this.reach * t
  }
}

declare const cam: uniform<Camera>
declare const data: storage<array<f32>, "read_write">

@pure declare function project(p: vec2, h: f32): vec4;

@fragment
export function fs(uv: location<0, vec2>): vec4 {
  const ray = new Ray()
  const gain = f32(2) * ray.point(uv.x)
  return cam.pos * gain
}

@compute([8, 8, 1])
export function cs(id: builtin<"global_invocation_id", vec3<u32>>) {
  data[id.x] = 1.
}
