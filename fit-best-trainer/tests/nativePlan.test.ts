import { describe, expect, it } from 'vitest'
import { buildPlanBundle, parsePlan } from '../src/openfit/upstream/frontend/src/lib/plan-share.js'
import { programmeById, programmeSlot, programmeStatus } from '../src/openfit/upstream/frontend/src/lib/programmes.js'
import { changeWeeks, createProgramme, editableProgramme, editLoop, editWeek, runProgramme, setLiftPct, writeProgramme } from '../native-app/planProgramme'
import {
  assignedDays, exerciseMedia, finishSession, importPlan, isDraft, logWorkout, mergeGuestPlan, newSession, portablePlan, readPlanBundle,
  reconcilePlan, removeRoutine, replaceRoutine, stampPlan, syncPlanDocument, toggleSet, type Routine, type Schedule,
} from '../native-app/planModel'

const bench: Routine = {
  id: 'r1', name: '卧推', ex: [{ id: '0025', sets: 2, mode: 'reps', weight: 60, reps: 5, restSec: 45 }],
}
const base: Schedule = { unit: 'kg', routines: [bench], week: { 1: ['r1'], 5: 'r1' } }

describe('Native OpenFit training', () => {
  it('uses only built-in illustrations and clips from the FitBest mobile site on demand', () => {
    expect(exerciseMedia('0025', base, 'https://app.example')).toEqual({
      still: 'https://app.example/fitbest/exercise-media/still/0025.webp',
      clip: 'https://app.example/fitbest/exercise-media/clip/0025.mp4',
    })
    expect(exerciseMedia('0025', { body: 'female' }, 'https://app.example')?.clip).toContain('2440.mp4')
    expect(exerciseMedia('not-in-catalog', base, 'https://app.example')).toBeUndefined()
    expect(exerciseMedia('0025', base)).toBeUndefined()
  })

  it('always sends the required first-write collections without an active draft', () => {
    expect(portablePlan({ favEx: ['0025'], active: {} })).toEqual({ routines: [], customEx: [], workouts: [], favEx: ['0025'] })
  })

  it('rebases a 409 once against the current revision and preserves both added routines', async () => {
    const attempts: number[] = []
    const result = await syncPlanDocument({ rev: 3, dirty: true, state: base }, {
      stale: () => false,
      read: async () => attempts.length ? { rev: 4, state: replaceRoutine({}, { ...bench, id: 'remote' }, [2]) } : { rev: 3, state: {} },
      write: async (rev, state) => {
        attempts.push(rev)
        if (rev === 3) throw Object.assign(new Error('conflict'), { code: 409 })
        return { rev: rev + 1, state }
      },
    })
    expect(attempts).toEqual([3, 4])
    expect(result?.rev).toBe(5)
    expect(result?.state?.routines?.map(r => r.id).sort()).toEqual(['r1', 'remote'])
  })

  it('keeps dirty cache on offline failure and ignores stale responses after a quick edit or identity change', async () => {
    const local = { rev: 3, dirty: true, state: base }
    const read = async () => ({ rev: 3, state: base })
    await expect(syncPlanDocument(local, {
      stale: () => false, read, write: async () => { throw new Error('offline') },
    })).rejects.toThrow('offline')
    expect(local.dirty).toBe(true)
    expect(await syncPlanDocument(local, {
      stale: () => true, read, write: async () => { throw new Error('unexpected write') },
    })).toBeUndefined()
    let stale = false
    const late = await syncPlanDocument(local, {
      stale: () => stale, read, write: async () => { stale = true; return { rev: 4, state: base } },
    })
    expect(late).toBeUndefined()
    expect(local.rev).toBe(3)
  })

  it('preserves concurrent offline favorite removal when a second device adds a routine', () => {
    const original = { ...base, favEx: ['0025'] }
    const local = stampPlan(original, { ...original, favEx: [] })
    const remote = stampPlan(original, replaceRoutine(original, { ...bench, id: 'new' }, [3]))
    const merged = reconcilePlan({ rev: 1, dirty: true, state: local }, { rev: 2, state: remote })
    expect(merged.state?.favEx).not.toContain('0025')
    expect(merged.state?.routines).toHaveLength(2)
    expect(merged.dirty).toBe(true)
  })

  it('runs weeks with preserved load progression, pauses, repeats and restores the prior schedule', () => {
    const plan = { ...createProgramme(base), name: '四周计划', days: { 2: ['r1'] } }
    const first = setLiftPct(editWeek(plan, 0, { rpe: 7 }), 0, '0025', '70')
    const second = editWeek(changeWeeks(first, 3), 1, 'progress')
    const ready = writeProgramme(base, editWeek(second, 2, { deload: true }))
    const started = runProgramme(ready, plan.id, 'start', '2026-12-07')
    expect(started.week).toEqual({ 2: ['r1'] })
    expect(programmeSlot(started, 'r1', '0025', '2026-12-14')).toMatchObject({ pct: 72.5, rpe: 7, week: 2 })
    const paused = runProgramme(started, plan.id, 'pause', '2026-12-15')
    expect(programmeStatus(paused, '2026-12-22')?.paused).toBe(true)
    const resumed = runProgramme(paused, plan.id, 'resume', '2026-12-22')
    expect(programmeSlot(resumed, 'r1', '0025', '2026-12-29')?.deload).toBe(true)
    const repeat = runProgramme(resumed, plan.id, 'repeat', '2027-01-04')
    expect(programmeStatus(repeat, '2027-01-04')?.cycle).toBe(2)
    const end = runProgramme(repeat, plan.id, 'end', '2027-01-05')
    expect(end.week).toEqual(base.week)
    expect(programmeById(end, plan.id)?.weeks).toHaveLength(3)
    expect(() => setLiftPct(plan, 1, '0025', '131')).toThrow(/比例/)
  })

  it('rejects concurrent programme changes and preserves imported loops and unsupported settings', () => {
    const plan = { ...createProgramme(base), name: '循环', sequence: ['r1', 'rest', 'r1'], extra: 42 }
    const state = writeProgramme(base, plan)
    const original = programmeById(state, plan.id)
    const saved = writeProgramme(state, { ...original, name: '改名' }, original)
    expect(programmeById(saved, plan.id)).toMatchObject({ sequence: plan.sequence, extra: 42 })
    expect(() => writeProgramme(saved, original, original)).toThrow(/变更/)
    const future = { ...state, programmes: { [plan.id]: { ...original, weeks: [{ future: 42 }] } } }
    expect(() => writeProgramme(future, original, original)).toThrow(/新版/)
  })

  it('edits a loop by position and preserves other copies of a repeated template across export', () => {
    const state = replaceRoutine(base, { ...bench, id: 'r2', name: '辅助' }, [2])
    const original = { ...createProgramme(state), name: '循环训练', sequence: ['r1', 'r2', 'r1'] }
    const inserted = editLoop(original, 1, { kind: 'insert', id: 'rest' })
    const moved = editLoop(inserted, 2, { kind: 'up' })
    expect(moved.sequence).toEqual(['r1', 'r2', 'rest', 'r1'])
    const saved = writeProgramme(state, moved)
    const parsed = readPlanBundle(JSON.stringify(buildPlanBundle(saved, 'FitBest')), 'kg')
    const imported = importPlan({}, parsed, false)
    const [r1, r2] = imported.routines!.map(r => r.id)
    expect(Object.values(imported.programmes!)[0]).toMatchObject({ sequence: [r1, r2, 'rest', r1] })
    expect(editLoop(moved, 3, { kind: 'remove' }).sequence).toEqual(['r1', 'r2', 'rest'])
    expect(editLoop(moved, 1, { kind: 'down' }).sequence).toEqual(inserted.sequence)
    expect(editLoop(moved, 0, { kind: 'up' })).toBe(moved)
    expect(original.sequence).toEqual(['r1', 'r2', 'r1'])
  })

  it('rejects an empty loop, keeps unknown formats read-only, and locks a loop after it starts', () => {
    const loop = { ...createProgramme(base), name: '循环', sequence: ['r1', 'rest'] }
    expect(() => writeProgramme(base, editLoop(loop, 0, { kind: 'remove' }))).toThrow(/至少/)
    const saved = writeProgramme(base, loop)
    const original = programmeById(saved, loop.id)
    const started = runProgramme(saved, loop.id, 'start')
    expect(() => writeProgramme(started, editLoop(original, 1, { kind: 'remove' }), original)).toThrow(/结束本轮/)
    expect(editableProgramme({ programmes: { [loop.id]: { ...original, sequence: ['r1', { future: true }] } } }, loop.id)).toBe(false)
    expect(editableProgramme({ programmes: { [loop.id]: { ...original, days: { 2: ['r1'] } } } }, loop.id)).toBe(false)
  })

  it('edits legacy and multi-routine weeks without replacing a neighbour or mutating the source', () => {
    const today = replaceRoutine(base, { ...bench, id: 'r2' }, [1])
    const updated = replaceRoutine(today, { ...bench, name: '变化' }, [3, 5])
    expect(assignedDays(updated, 'r1')).toEqual([3, 5])
    expect(updated.week?.[1]).toEqual(['r2'])
    expect(base.week).toEqual({ 1: ['r1'], 5: 'r1' })
  })

  it('recovers a draft, logs only once and advances the next prescription', () => {
    const initial = newSession(base, bench, 's1')
    expect(() => finishSession(initial)).toThrow(/至少一组/)
    const first = toggleSet(initial, 0, 0, null, base, initial.start + 2000)
    expect(first.restUntil).toBe(initial.start + 47000)
    expect(initial.entries[0].sets[0].done).toBe(false)
    const draft = JSON.parse(JSON.stringify(first))
    expect(isDraft(draft, 'r1')).toBe(true)
    expect(isDraft(draft, 'r2')).toBe(false)
    const last = toggleSet(draft, 0, 1, null, base, initial.start + 60000)
    expect(last.restUntil).toBeUndefined()
    const saved = finishSession(last, initial.start + 3600000)
    expect(saved.end).toBe(initial.start + 60000)
    const updated = logWorkout(base, saved)
    expect(logWorkout(updated, saved)).toBe(updated)
    expect(newSession(updated, bench, 's2').entries[0].sets[0].w).toBe(62.5)
  })

  it('keeps side completion independent and rejects missing counts', () => {
    const active = newSession(base, { ...bench, ex: [{ ...bench.ex[0], side: true, reps: 10 }] }, 'side')
    const left = toggleSet(active, 0, 0, 'L', base)
    expect(left.entries[0].sets[0].done).toBe(false)
    expect(finishSession(left).entries[0].sets[0].sides?.L.done).toBe(true)
    const full = toggleSet(left, 0, 0, 'R', base)
    expect(full.entries[0].sets[0].done).toBe(true)
    expect(toggleSet(full, 0, 0, 'L', base).restUntil).toBeUndefined()
    const invalid = newSession(base, bench, 'empty')
    invalid.entries[0].sets[0].r = 0
    expect(() => toggleSet(invalid, 0, 0, null, base)).toThrow(/次数/)
  })

  it('does not trigger a rest timer between members of a superset', () => {
    const group = { ...bench, ex: [{ ...bench.ex[0], sg: 'group' }, { ...bench.ex[0], id: '0026', sg: 'group' }] }
    const active = newSession(base, group, 's3')
    const first = toggleSet(active, 0, 0, null, base)
    expect(first.restUntil).toBeUndefined()
    expect(toggleSet(first, 1, 0, null, base, 1000).restUntil).toBe(46000)
  })

  it('roundtrips a Web bundle with unit conversion, new IDs, optional schedule, and no history', () => {
    const web = buildPlanBundle({ ...base, workouts: [{ id: 'secret-history' }] }, 'FitBest')
    expect(web).not.toHaveProperty('workouts')
    const file = JSON.stringify(web)
    const parsed = readPlanBundle(file, 'lb')
    expect(parsed).toEqual(parsePlan(file, 'lb'))
    const destination: Schedule = { ...base, unit: 'lb' }
    const imported = importPlan(destination, parsed, false)
    expect(imported.routines?.[1].id).not.toBe(bench.id)
    expect(imported.routines?.[1].ex[0].weight).toBeGreaterThan(130)
    expect(imported.week).toEqual(base.week)
    const replaced = importPlan(destination, parsed, true)
    expect(replaced.week?.[1]).toEqual([replaced.routines?.[1].id])
    expect(base.routines).toHaveLength(1)
    expect(() => readPlanBundle('{}', 'kg')).toThrow()
  })

  it('retains offline edits, merges concurrent cloud changes and excludes active sessions from PUT', () => {
    const local = stampPlan(base, replaceRoutine(base, { ...bench, id: 'local' }, [2]))
    const remote = stampPlan(base, replaceRoutine(base, { ...bench, id: 'remote' }, [4]))
    const result = reconcilePlan({ rev: 4, dirty: true, state: local }, { rev: 5, state: remote })
    expect(result.rev).toBe(5)
    expect(result.state?.routines?.map(r => r.id).sort()).toEqual(['local', 'r1', 'remote'])
    expect(portablePlan({ ...result.state, active: { id: 'my-draft' } })).not.toHaveProperty('active')
    expect(reconcilePlan({ rev: 4, state: local }, { rev: 5, state: remote }).state).toEqual(remote)
  })

  it('merges a guest snapshot only into the selected account and keeps its own schedule on shared days', () => {
    const guest = { ...replaceRoutine({}, { ...bench, id: 'guest' }, [1, 3]), active: { id: 'offline' }, favEx: ['0025'] }
    const merged = mergeGuestPlan(base, guest)
    expect(merged.routines).toHaveLength(2)
    expect(merged.favEx).toEqual(['0025'])
    expect(merged.week?.[1]).toEqual(['r1'])
    expect(merged.week?.[3]).toEqual(['guest'])
    expect(merged.active).toBeFalsy()
    expect(guest.active.id).toBe('offline')
    expect(base.routines).toHaveLength(1)
  })

  it('keeps history when a routine and its schedule are removed and converts weights if units changed mid-session', () => {
    const workout = finishSession(toggleSet(newSession(base, bench, 'w1'), 0, 0, null, base))
    const history = logWorkout({ ...base, unit: 'lb', dayPlan: { '2026-12-22': 'r1' } }, workout, 'kg')
    const next = stampPlan(history, removeRoutine(history, 'r1'))
    expect(next.routines).toEqual([])
    expect(next.week).toEqual({})
    expect(next.dayPlan).toEqual({})
    expect(next.workouts?.[0].entries[0].sets[0].w).toBeGreaterThan(130)
    expect(next.deleted).toHaveProperty('routines.r1')
    expect(workout.entries[0].sets[0].w).toBe(60)
  })
})
