// All frames are centred on a 1920x1920 working canvas at true relative scale.
export const C = 1920

export const FRAMES = [
  { id: '9x16', on: true, label: '9x16', w: 1080, h: 1920, color: '#3b1a7a' },
  { id: '4x5', on: true, label: '4x5', w: 1080, h: 1350, color: '#3b1a7a' },
  { id: '1x1', on: true, label: '1x1', w: 1080, h: 1080, color: '#3b1a7a' },
  { id: '16x9', on: true, label: '16x9', w: 1920, h: 1080, color: '#3b1a7a' },
  // other common sizes (off by default)
  { id: '2x3', on: false, label: '2x3', w: 1080, h: 1620, color: '#3b1a7a' },
  { id: '3x4', on: false, label: '3x4', w: 1080, h: 1440, color: '#3b1a7a' },
  { id: '4x3', on: false, label: '4x3', w: 1440, h: 1080, color: '#3b1a7a' },
  { id: '3x2', on: false, label: '3x2', w: 1620, h: 1080, color: '#3b1a7a' },
  { id: '1.91x1', on: false, label: '1.91x1', w: 1920, h: 1005, color: '#3b1a7a' },
  { id: '21x9', on: false, label: '21x9', w: 1920, h: 823, color: '#3b1a7a' },
]

export const frameRect = (f) => ({ x: (C - f.w) / 2, y: (C - f.h) / 2, w: f.w, h: f.h })

// Meta 9:16 safe zone: 14% top, 35% bottom, 6% sides
export const metaSafeRect = () => {
  const r = frameRect(FRAMES[0])
  return { x: r.x + r.w * 0.06, y: r.y + r.h * 0.14, w: r.w * 0.88, h: r.h * 0.51 }
}
