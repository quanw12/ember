import L from 'leaflet'
import type { Run } from '../../db'

const POINTS_PER_LINE = 256
const style: L.PolylineOptions = { color: '#E8232A', weight: 4, lineCap: 'round' }

export function liveRoute(map: L.Map) {
  let drawn = 0
  let breaks = new Set<number>()
  let breakCount = -1
  let points: L.LatLngTuple[] = []
  let line: L.Polyline | undefined
  let dirty = false

  const paint = () => {
    if (!dirty || points.length < 2) return
    if (line) line.setLatLngs(points)
    else line = L.polyline(points, style).addTo(map)
    dirty = false
  }

  return (route: Run['points'], segmentStarts: number[]) => {
    if (breakCount !== segmentStarts.length) {
      breaks = new Set(segmentStarts)
      breakCount = segmentStarts.length
    }
    for (; drawn < route.length; drawn++) {
      const [lat, lng] = route[drawn]
      if (breaks.has(drawn) || points.length === POINTS_PER_LINE) {
        paint()
        // Keep a joint between adjacent chunks in the same GPS segment.
        points = breaks.has(drawn) ? [] : points.slice(-1)
        line = undefined
      }
      points.push([lat, lng])
      dirty = true
    }
    paint()
  }
}
