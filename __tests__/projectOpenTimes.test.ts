import {MAX_PROJECTS_PER_HARNESS, sanitizeProjectOpenTimes} from '../src/projects/projectOpenTimes';

describe('sanitizeProjectOpenTimes', () => {
  it('keeps valid folder names and times per harness', () => {
    expect(sanitizeProjectOpenTimes({opencode: {s1: 5, s3: 9}, claude: {s3: 2}})).toEqual({opencode: {s1: 5, s3: 9}, claude: {s3: 2}});
  });

  it('drops unsafe names, bad times and odd shapes', () => {
    expect(sanitizeProjectOpenTimes({opencode: {'..': 5, 'a/b': 6, ok: -1, fine: 3, bad: '4'}, 'Bad Key': {x: 1}, codex: []})).toEqual({opencode: {fine: 3}});
    expect(sanitizeProjectOpenTimes('nope')).toEqual({});
    expect(sanitizeProjectOpenTimes(null)).toEqual({});
  });

  it('keeps only the newest folders per harness', () => {
    const many = Object.fromEntries(Array.from({length: MAX_PROJECTS_PER_HARNESS + 5}, (_, index) => [`p${index}`, index + 1]));
    const kept = sanitizeProjectOpenTimes({claude: many}).claude ?? {};
    expect(Object.keys(kept)).toHaveLength(MAX_PROJECTS_PER_HARNESS);
    expect(kept[`p${MAX_PROJECTS_PER_HARNESS + 4}`]).toBe(MAX_PROJECTS_PER_HARNESS + 5);
    expect(kept.p0).toBeUndefined();
  });
});
