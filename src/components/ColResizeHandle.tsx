import type { PointerEvent as ReactPointerEvent } from 'react'

/**
 * Drag handle on a header cell's right edge: drag to resize the column,
 * double-click to reset it. The header cell must be `relative`.
 */
export default function ColResizeHandle({ width, onResize, onReset }: {
  width: number
  onResize: (px: number) => void
  onReset: () => void
}) {
  function start(e: ReactPointerEvent<HTMLSpanElement>) {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = width
    const move = (ev: PointerEvent) => onResize(startW + ev.clientX - startX)
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize column (double-click to reset)"
      title="Drag to resize · double-click to reset"
      onPointerDown={start}
      onDoubleClick={e => { e.stopPropagation(); onReset() }}
      onClick={e => e.stopPropagation()}
      className="absolute right-0 top-0 h-full w-2 cursor-col-resize select-none touch-none group/rz"
    >
      <span className="absolute right-0.5 top-1/4 h-1/2 w-px bg-gray-300 group-hover/rz:bg-gray-500" />
    </span>
  )
}
