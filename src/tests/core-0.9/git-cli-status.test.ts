/**
 * © 2025-2026 MiraNova Studio. All rights reserved.
 */

import { GIT_STATUS_ARGS, parseGitStatusPorcelain, summarizeGitPullMessages, summarizeGitPullOutput } from '../../main/services/git-cli';

describe('GIT_STATUS_ARGS', () => {
  it('asks git not to lock or rewrite the index', () => {
    expect(GIT_STATUS_ARGS[0]).toBe('--no-optional-locks');
    expect(GIT_STATUS_ARGS).toContain('status');
  });
});

describe('parseGitStatusPorcelain', () => {
  it('parses a clean branch that is ahead of origin', () => {
    const status = parseGitStatusPorcelain('## main...origin/main [ahead 1]\n');
    expect(status).toEqual({
      isRepo: true,
      branch: 'main',
      files: [],
      ahead: 1,
      behind: 0,
    });
  });

  it('parses staged, unstaged, and untracked files', () => {
    const status = parseGitStatusPorcelain([
      '## main',
      'M  staged.ts',
      ' M unstaged.ts',
      'MM both.ts',
      '?? new.ts',
      'D  gone.ts',
    ].join('\n'));
    expect(status.files).toEqual([
      { path: 'staged.ts', status: 'modified', staged: true },
      { path: 'unstaged.ts', status: 'modified', staged: false },
      { path: 'both.ts', status: 'modified', staged: true },
      { path: 'both.ts', status: 'modified', staged: false },
      { path: 'new.ts', status: 'untracked', staged: false },
      { path: 'gone.ts', status: 'deleted', staged: true },
    ]);
  });

  it('still reports a repository when there are no file lines', () => {
    const status = parseGitStatusPorcelain('## main...origin/main\n');
    expect(status.isRepo).toBe(true);
    expect(status.files).toEqual([]);
  });
});

describe('summarizeGitPullOutput', () => {
  it('says already up to date', () => {
    expect(summarizeGitPullOutput('Already up to date.\n')).toBe('Already up to date.');
  });

  it('counts files instead of listing them', () => {
    expect(summarizeGitPullOutput([
      'Updating 71387e0..79c36f9',
      'Fast-forward',
      ' deploy.sh | 2 +-',
      ' 1 file changed, 1 insertion(+), 1 deletion(-)',
    ].join('\n'))).toBe('1 file updated.');
  });

  it('stays one line for a large fast-forward', () => {
    const files = Array.from({ length: 40 }, (_, i) => ` src/file${i}.ts | 4 ++++`);
    expect(summarizeGitPullOutput(
      ['Fast-forward', ...files, ' 40 files changed, 160 insertions(+)'].join('\n'),
    )).toBe('40 files updated.');
    expect(summarizeGitPullOutput(
      ['Fast-forward', ...files, ' 40 files changed, 160 insertions(+)'].join('\n'),
    )).not.toContain('file0.ts');
  });

  it('counts remote branches fetched or pruned without naming them', () => {
    expect(summarizeGitPullOutput([
      'From github.com:org/repo',
      '   aaa..bbb  main       -> origin/main',
      '   ccc..ddd  develop    -> origin/develop',
      ' * [new branch]      feat     -> origin/feat',
      ' - [deleted]         (none)    -> origin/old',
      ' * [new tag]         v1.0.0    -> v1.0.0',
      'Already up to date.',
    ].join('\n'))).toBe('Already up to date. 4 remote branches updated.');
  });

  it('combines file and remote counts', () => {
    expect(summarizeGitPullOutput([
      'From github.com:org/repo',
      '   aaa..bbb  main       -> origin/main',
      '   ccc..ddd  release    -> origin/release',
      'Updating aaa..bbb',
      'Fast-forward',
      ' 12 files changed, 80 insertions(+), 3 deletions(-)',
    ].join('\n'))).toBe('12 files updated. 2 remote branches updated.');
  });

  it('returns separate lines so the panel can show them one at a time', () => {
    expect(summarizeGitPullMessages([
      'From github.com:org/repo',
      '   aaa..bbb  main       -> origin/main',
      '   ccc..ddd  release    -> origin/release',
      'Updating aaa..bbb',
      'Fast-forward',
      ' 12 files changed, 80 insertions(+), 3 deletions(-)',
    ].join('\n'))).toEqual([
      '12 files updated.',
      '2 remote branches updated.',
    ]);
  });
});
