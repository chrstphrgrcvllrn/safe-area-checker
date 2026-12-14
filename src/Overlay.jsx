import { C, FRAMES, frameRect, metaSafeRect } from './frames'

const labelStyle = { fontFamily: 'sans-serif', fontWeight: 700, stroke: '#fffc', strokeWidth: 4, paintOrder: 'stroke' }

export default function Overlay({ active, dim, meta, svgRef }) {
  const on = FRAMES.filter((f) => active[f.id])
  const m = metaSafeRect()
  const sq = FRAMES.find((f) => f.id === '1x1')
  const square = active['1x1'] ? frameRect(sq) : null
  return (
    <svg ref={svgRef} viewBox={`0 0 ${C} ${C}`}>
      <defs>
        <mask id="m">
          <rect width={C} height={C} fill="#fff" />
          {on.map((f) => {
            const r = frameRect(f)
            return <rect key={f.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="#000" />
          })}
        </mask>
        <mask id="x">
          <rect width={C} height={C} fill="#000" />
          {on.filter((f) => f.id !== '1x1').map((f) => {
            const r = frameRect(f)
            return <rect key={f.id} x={r.x} y={r.y} width={r.w} height={r.h} fill="#fff" />
          })}
          {square && <rect x={square.x} y={square.y} width={square.w} height={square.h} fill="#000" />}
        </mask>
      </defs>
      {dim && <rect width={C} height={C} fill="rgba(226,208,244,.82)" mask="url(#m)" />}
      {dim && square && <rect width={C} height={C} fill="rgba(168,85,247,.28)" mask="url(#x)" />}
      {on.map((f) => {
        const r = frameRect(f)
        return (
          <g key={f.id}>
            <rect x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={f.color} strokeWidth="3" />
            <rect x={r.x} y={r.y} width={f.label.length * 19 + 28} height="44" fill="#2e1065" />
            <text x={r.x + 14} y={r.y + 31} fill="#fff" fontSize="26" fontWeight="700" letterSpacing="1" fontFamily="-apple-system, 'Segoe UI', Roboto, sans-serif">{f.label}</text>
          </g>
        )
      })}
      {meta && (
        <g>
          <rect x={m.x} y={m.y} width={m.w} height={m.h} fill="none" stroke="#2e1065" strokeWidth="4" />
          <text x={m.x + 10} y={m.y + m.h - 12} fill="#2e1065" fontSize="26" style={labelStyle}>
            Meta safe {Math.round(m.w)}×{Math.round(m.h)}
          </text>
        </g>
      )}
    </svg>
  )
}
