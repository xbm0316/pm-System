import { useEffect, type RefObject } from 'react'

const rest = { bodyX: 0, bodyY: 0, gazeX: 0, gazeY: 0 }
const axes = ['bodyX', 'bodyY', 'gazeX', 'gazeY'] as const
const idleDelay = 4200
type Expression = 'sleepy' | 'surprised' | 'dizzy'
type Sample = { x: number; y: number; time: number }

export default function useTodoMascotMotion(
  launcher: RefObject<HTMLDivElement | null>, bounds: RefObject<DOMRect | null>, open: boolean,
) {
  useEffect(() => {
    const node = launcher.current
    if (!node) return
    const element: HTMLDivElement = node
    bounds.current = null

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let active = false
    let inView = true
    let frame = 0
    let idleTimer = 0
    let blinkTimer = 0
    let blinkEnd = 0
    let expressionTimer = 0
    let lastActivity = 0
    let previousFrame = 0
    let pointer: Sample | null = null
    let sampledPointer: Sample | null = null
    let lastSample: Sample | null = null
    let horizontalDirection = 0
    let reversals: number[] = []
    let pose = { ...rest }
    let target = rest

    function paint(next: typeof rest) {
      element.style.setProperty('--mascot-body-x', next.bodyX.toFixed(2) + 'px')
      element.style.setProperty('--mascot-body-y', next.bodyY.toFixed(2) + 'px')
      element.style.setProperty('--mascot-gaze-x', next.gazeX.toFixed(2) + 'px')
      element.style.setProperty('--mascot-gaze-y', next.gazeY.toFixed(2) + 'px')
    }

    function showExpression(expression: Expression, duration?: number) {
      window.clearTimeout(expressionTimer)
      element.dataset.expression = expression
      if (duration) expressionTimer = window.setTimeout(() => { delete element.dataset.expression }, duration)
    }

    function watchIdle() {
      const remaining = idleDelay - (performance.now() - lastActivity)
      if (remaining > 0 || element.hasAttribute('data-pressed')) {
        idleTimer = window.setTimeout(watchIdle, remaining > 0 ? remaining : idleDelay)
      } else showExpression('sleepy')
    }

    function scheduleBlink() {
      blinkTimer = window.setTimeout(() => {
        if (!element.dataset.expression && !element.hasAttribute('data-pressed')) {
          element.dataset.blink = ''
          blinkEnd = window.setTimeout(() => { delete element.dataset.blink }, 190)
        }
        scheduleBlink()
      }, 2400 + Math.random() * 2400)
    }

    function reactToGesture(current: Sample, rect: DOMRect) {
      const elapsed = lastSample ? current.time - lastSample.time : Infinity
      if (elapsed < 24) return
      const x = current.x - rect.left - rect.width / 2
      const y = current.y - rect.top - rect.height / 2
      if (!lastSample || elapsed > 160 || x * x + y * y > 200 ** 2) {
        lastSample = current
        horizontalDirection = 0
        reversals = []
        return
      }
      const dx = current.x - lastSample.x
      const dy = current.y - lastSample.y
      lastSample = current
      const speed = Math.hypot(dx, dy) / elapsed
      const direction = Math.sign(dx)
      if (Math.abs(dx) > 18 && Math.abs(dx) > Math.abs(dy) && speed > 1.6) {
        if (horizontalDirection && direction !== horizontalDirection) reversals.push(current.time)
        horizontalDirection = direction
      }
      reversals = reversals.filter((stamp) => current.time - stamp < 950)
      if (element.dataset.expression === 'dizzy') return
      if (reversals.length >= 4) {
        reversals = []
        showExpression('dizzy', 1100)
      } else if (speed > 3.3 && !element.dataset.expression) showExpression('surprised', 520)
    }

    function animate(time: number) {
      frame = 0
      if (element.hasAttribute('data-pressed')) {
        sampleAtRest()
        return
      }
      if (pointer !== sampledPointer) {
        sampledPointer = pointer
        const rect = bounds.current ??= element.getBoundingClientRect()
        const dx = pointer ? pointer.x - rect.left - rect.width / 2 : 0
        const dy = pointer ? pointer.y - rect.top - rect.height / 2 : 0
        const distance = Math.hypot(dx, dy)
        const body = distance ? Math.min(0.041, 5 / distance) : 0
        const gaze = distance ? Math.min(0.077, 9 / distance) : 0
        target = { bodyX: dx * body, bodyY: dy * body, gazeX: dx * gaze, gazeY: dy * gaze }
      }
      const ease = 1 - Math.exp(-(previousFrame ? Math.min(time - previousFrame, 50) : 16) / 64)
      previousFrame = time
      const settled = axes.every((axis) => Math.abs(pose[axis] - target[axis]) < 0.06)
      if (settled) {
        pose = target
        paint(pose)
        previousFrame = 0
        return
      }
      pose = {
        bodyX: pose.bodyX + (target.bodyX - pose.bodyX) * ease,
        bodyY: pose.bodyY + (target.bodyY - pose.bodyY) * ease,
        gazeX: pose.gazeX + (target.gazeX - pose.gazeX) * ease,
        gazeY: pose.gazeY + (target.gazeY - pose.gazeY) * ease,
      }
      paint(pose)
      schedule()
    }

    function schedule() {
      if (!frame && active) frame = window.requestAnimationFrame(animate)
    }

    function sampleAtRest() {
      pointer = null
      sampledPointer = null
      lastSample = null
      horizontalDirection = 0
      reversals = []
      target = rest
      previousFrame = 0
    }

    function follow(event: PointerEvent) {
      if (!active || event.pointerType === 'touch' || element.hasAttribute('data-pressed')) return
      lastActivity = performance.now()
      if (element.dataset.expression === 'sleepy') {
        delete element.dataset.expression
        idleTimer = window.setTimeout(watchIdle, idleDelay)
      }
      pointer = { x: event.clientX, y: event.clientY, time: lastActivity }
      if (bounds.current) reactToGesture(pointer, bounds.current)
      else lastSample = pointer
      schedule()
    }

    function leavePage(event: PointerEvent) {
      if (event.relatedTarget !== null || !active) return
      sampleAtRest()
      schedule()
    }

    function stop() {
      window.cancelAnimationFrame(frame)
      frame = 0
      for (const timer of [idleTimer, blinkTimer, blinkEnd, expressionTimer]) window.clearTimeout(timer)
      sampleAtRest()
      pose = rest
      delete element.dataset.expression
      delete element.dataset.blink
      paint(rest)
    }

    function syncActivity() {
      const enabled = inView && !document.hidden && !motion.matches
      element.toggleAttribute('data-motion-paused', !enabled)
      const followsPointer = enabled && !open
      if (active === followsPointer) return
      active = followsPointer
      if (active) {
        lastActivity = performance.now()
        idleTimer = window.setTimeout(watchIdle, idleDelay)
        scheduleBlink()
      } else stop()
    }

    function invalidateBounds() { bounds.current = null }

    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      syncActivity()
    })
    observer?.observe(element)
    syncActivity()
    if (!open) {
      window.addEventListener('pointermove', follow, { passive: true })
      window.addEventListener('pointerout', leavePage, { passive: true })
    }
    window.addEventListener('resize', invalidateBounds)
    window.visualViewport?.addEventListener('resize', invalidateBounds)
    document.addEventListener('visibilitychange', syncActivity)
    motion.addEventListener('change', syncActivity)
    return () => {
      active = false
      stop()
      observer?.disconnect()
      window.removeEventListener('pointermove', follow)
      window.removeEventListener('pointerout', leavePage)
      window.removeEventListener('resize', invalidateBounds)
      window.visualViewport?.removeEventListener('resize', invalidateBounds)
      document.removeEventListener('visibilitychange', syncActivity)
      motion.removeEventListener('change', syncActivity)
    }
  }, [launcher, bounds, open])
}
