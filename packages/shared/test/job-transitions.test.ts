import { describe, expect, it } from 'vitest';
import {
  JOB_ACTIVE_STATUSES,
  JOB_EDGES,
  JOB_STATUSES,
  nextJobStatus,
  type JobStatus,
} from '../src/job-transitions';

describe('factory job transitions', () => {
  it('walks the happy path and nothing skips a step', () => {
    let s: JobStatus = 'QUEUED';
    for (const a of [
      'ACCEPT',
      'CONFIRM_STOCK',
      'START_PACKING',
      'MARK_READY',
      'HAND_OVER',
    ] as const) {
      const n = nextJobStatus(s, a);
      expect(n).not.toBeNull();
      s = n!;
    }
    expect(s).toBe('HANDED_OVER');
    expect(nextJobStatus('QUEUED', 'START_PACKING')).toBeNull();
    expect(nextJobStatus('ACCEPTED', 'MARK_READY')).toBeNull();
    expect(nextJobStatus('ACCEPTED', 'HAND_OVER')).toBeNull();
  });

  it('terminal states have no way out and only active states can be cancelled', () => {
    for (const t of ['HANDED_OVER', 'REJECTED', 'CANCELLED'] as const) {
      expect(JOB_EDGES.filter((e) => e.from === t)).toEqual([]);
      expect(JOB_ACTIVE_STATUSES).not.toContain(t);
    }
    for (const s of JOB_STATUSES) {
      const canCancel = nextJobStatus(s, 'CANCEL') === 'CANCELLED';
      expect(canCancel).toBe(JOB_ACTIVE_STATUSES.includes(s));
    }
  });

  it('a blocked job can only be resumed or cancelled', () => {
    expect(
      JOB_EDGES.filter((e) => e.from === 'BLOCKED')
        .map((e) => e.action)
        .sort(),
    ).toEqual(['CANCEL', 'RESUME']);
  });
});
