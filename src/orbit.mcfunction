# 流光星环 · 12 秒无缝循环
pdraw camera look ~ ~6.6 ~11.3 ~ ~2.5 ~ 38 0
pdraw particle compose stardust at ~ ~3 ~ {
  let sec = time.s
  let turn = TAU * sec / 12
  transform rotate_x(0.26), then rotate_z(0.36)
  repeat 24 as band {
    let k = band.index
    let a = TAU * sample.u + turn
    let wave = 3 * a - 2 * turn
    let twist = wave + 0.19 * k + 0.25 * sin(2 * a + turn)
    let width = 0.52 + 0.24 * cos(2 * a - turn)
    let noise = rand(37 * sample.index + 197 * k)
    let scatter = k < 17 ? 0.05 : 0.92
    let r = 3.15 + width * cos(twist) + scatter * (noise - 0.5)
    let h = width * sin(twist) + 0.35 * cos(wave) + scatter * (rand(k + 15 * sample.index) - 0.5)
    let hue = 0.5 + 0.5 * cos(a - 0.5)
    let tint = mix(rgb(0.075, 0.89, 1), rgb(0.5, 0.26, 1), smoothstep(0.05, 0.62, hue))
    let pulse = pow(0.5 + 0.5 * cos(4 * a - 6 * turn + k * 0.23), 5)
    draw curve vec3(r * cos(a), h, r * sin(a)) render points samples 280 {
      look {
        color = mix(tint, rgb(1, 0.39, 0.52), smoothstep(0.62, 1, hue))
        alpha = (0.55 + 0.45 * pulse) * (k < 17 ? 0.92 : 0.69)
        scale = 0.35 + 1.15 * noise + 0.64 * pulse
        size 0.082
        style soft_dot
        glow additive
      }
    }
  }
  life 240
  burst instanced
}
