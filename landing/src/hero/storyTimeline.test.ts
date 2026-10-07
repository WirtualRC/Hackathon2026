import { describe, expect, it } from 'vitest';
import {
  type Pose,
  activeChapter,
  chapterWindows,
  introPose,
  keyframes,
  MAX_REWIND,
  poseAt,
  poses,
  storyFx,
} from './storyTimeline';
import { riseScale, waveFront, waveStart, WAVE_RADIUS, WAVE_SPREAD } from './wave';

function expectPose(a: Pose, b: Pose): void {
  for (const k of Object.keys(b) as (keyof Pose)[]) expect(a[k]).toBeCloseTo(b[k], 6);
}

describe('story timeline', () => {
  it('keeps chapter windows ordered and non-overlapping', () => {
    for (let i = 1; i < chapterWindows.length; i++) {
      expect(chapterWindows[i][0]).toBeGreaterThan(chapterWindows[i - 1][1]);
    }
    expect(keyframes.map((k) => k.at)).toEqual(
      [...keyframes.map((k) => k.at)].sort((a, b) => a - b),
    );
  });

  it('starts on the hero pose and ends on the exit pose', () => {
    expectPose(poseAt(0), poses.hero);
    expectPose(poseAt(1), poses.exit);
  });

  it('holds the camera close to the chapter pose inside a chapter', () => {
    const [a] = chapterWindows[2];
    expectPose(poseAt(a), poses.incident);
  });

  it('moves the camera continuously', () => {
    let prev = poseAt(0);
    for (let p = 0.002; p <= 1; p += 0.002) {
      const cur = poseAt(p);
      expect(Math.abs(cur.r - prev.r)).toBeLessThan(40);
      expect(Math.abs(cur.az - prev.az)).toBeLessThan(0.08);
      prev = cur;
    }
  });

  it('switches to dispatch mode inside the story and back to day at both ends', () => {
    expect(storyFx(0).dispatch).toBe(0);
    expect(storyFx(0.5).dispatch).toBe(1);
    expect(storyFx(1).dispatch).toBe(0);
  });

  it('rewinds deepest at the end of the history chapter and returns to live after it', () => {
    const [, b] = chapterWindows[3];
    expect(storyFx(b).rewind).toBeCloseTo(MAX_REWIND, 0);
    expect(storyFx(chapterWindows[4][0]).rewind).toBe(0);
  });

  it('reports the visible chapter', () => {
    expect(activeChapter(0)).toBe(-1);
    chapterWindows.forEach(([a, b], i) => expect(activeChapter((a + b) / 2)).toBe(i));
  });

  it('tilts from a top view to the hero angle during the intro', () => {
    expect(introPose(0).polar).toBeLessThan(0.01);
    expectPose(introPose(1), poses.hero);
  });
});

describe('rise wave', () => {
  it('starts in the centre and reaches the edge within the spread', () => {
    expect(waveStart(0, 0)).toBe(0);
    expect(waveStart(WAVE_RADIUS * 2, 0)).toBe(WAVE_SPREAD);
  });

  it('grows every object to full height by the end', () => {
    expect(riseScale(0, 0, 0)).toBeCloseTo(0, 9);
    expect(riseScale(1, 200, 100)).toBe(1);
    expect(riseScale(1, -300, -300)).toBe(1);
  });

  it('puts the ground ring where objects start rising', () => {
    const rise = 0.3;
    const r = waveFront(rise);
    expect(waveStart(r, 0)).toBeCloseTo(rise, 5);
  });
});
