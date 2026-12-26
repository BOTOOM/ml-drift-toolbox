import { crossing, distance, iou, type Detection, type Point } from './geometry'

export interface Track extends Detection {
  id: number
  missed: number
  hits: number
  history: { t: number; p: Point }[]
  counted: boolean
}

/** Bottom-center of the box: the point that touches the ground plane. */
export const anchor = (d: Detection): Point => ({ x: d.x + d.w / 2, y: d.y + d.h * 0.9 })

export class Tracker {
  tracks: Track[] = []
  private nextId = 1
  private maxMissed: number

  constructor(maxMissed = 8) {
    this.maxMissed = maxMissed
  }

  update(detections: Detection[], time: number): Track[] {
    const pairs: { track: Track; index: number; cost: number }[] = []
    for (const track of this.tracks) {
      detections.forEach((d, index) => {
        const overlap = iou(track, d)
        const gap = distance(anchor(track), anchor(d)) / Math.max(1, Math.hypot(track.w, track.h))
        if (overlap > 0.1 || gap < 0.8) pairs.push({ track, index, cost: gap - overlap })
      })
    }
    pairs.sort((a, b) => a.cost - b.cost)

    const usedTracks = new Set<Track>()
    const usedDetections = new Set<number>()
    for (const { track, index } of pairs) {
      if (usedTracks.has(track) || usedDetections.has(index)) continue
      usedTracks.add(track)
      usedDetections.add(index)
      Object.assign(track, detections[index], { missed: 0, hits: track.hits + 1 })
      track.history.push({ t: time, p: anchor(track) })
      if (track.history.length > 30) track.history.shift()
    }

    for (const track of this.tracks) if (!usedTracks.has(track)) track.missed++
    this.tracks = this.tracks.filter((t) => t.missed <= this.maxMissed)

    detections.forEach((d, index) => {
      if (usedDetections.has(index)) return
      this.tracks.push({ ...d, id: this.nextId++, missed: 0, hits: 1, counted: false, history: [{ t: time, p: anchor(d) }] })
    })
    return this.tracks.filter((t) => t.missed === 0)
  }
}

export interface CrossEvent {
  trackId: number
  classId: number
  direction: number
  time: number
  speedKmh: number | null
}

/** Average speed over the recent history, given how many image pixels equal one metre. */
export function speedKmh(track: Track, pixelsPerMeter: number): number | null {
  const h = track.history
  if (h.length < 3 || pixelsPerMeter <= 0) return null
  const first = h[Math.max(0, h.length - 8)]
  const last = h[h.length - 1]
  const dt = last.t - first.t
  if (dt <= 0) return null
  return (distance(first.p, last.p) / pixelsPerMeter / dt) * 3.6
}

export function countCrossings(tracks: Track[], a: Point, b: Point, time: number, pixelsPerMeter: number): CrossEvent[] {
  const events: CrossEvent[] = []
  for (const track of tracks) {
    const h = track.history
    if (track.counted || h.length < 2) continue
    const direction = crossing(h[h.length - 2].p, h[h.length - 1].p, a, b)
    if (!direction) continue
    track.counted = true
    events.push({ trackId: track.id, classId: track.classId, direction, time, speedKmh: speedKmh(track, pixelsPerMeter) })
  }
  return events
}
