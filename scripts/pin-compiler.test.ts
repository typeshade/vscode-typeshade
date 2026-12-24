// pin-compiler.sh against scratch repositories: a bare "origin" with the compiler as a
// submodule, a fresh clone per run as the workflow has, and a stand-in for `gh`. The workflow
// runs on Linux only, so a Windows checkout skips these cases.

import { afterEach, describe, expect, it } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./pin-compiler.sh', import.meta.url));
const SUB = 'vendor/typeshade';
const PERSON = {
  GIT_AUTHOR_NAME: 'A Person',
  GIT_AUTHOR_EMAIL: 'person@example.com',
  GIT_COMMITTER_NAME: 'A Person',
  GIT_COMMITTER_EMAIL: 'person@example.com',
};

// A stand-in for the few `gh` calls the script makes, over one JSON file.
const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
const state = JSON.parse(fs.readFileSync(process.env.GH_STATE, 'utf8'));
const after = (flag) => args[args.indexOf(flag) + 1];
const field = (name) => args.find((a) => a.startsWith(name + '='))?.slice(name.length + 1);
let out = '';
if (args[0] === 'pr' && args[1] === 'list') {
  const merged = after('--state') === 'merged';
  out = state.prs
    .filter((p) => (merged ? p.merged : p.open))
    .filter((p) => !args.includes('--head') || p.headRefName === after('--head'));
} else if (args[0] === 'pr' && args[1] === 'create') {
  state.prs.push({ number: 100 + state.prs.length, headRefName: after('--head'), open: true });
} else if (args[0] === 'api') {
  const method = args.includes('-X') ? after('-X') : 'GET';
  const url = args.find((a) => a.startsWith('repos/'));
  const comments = /issues\\/(\\d+)\\/comments/.exec(url);
  const comment = /issues\\/comments\\/(\\d+)/.exec(url);
  const issue = /issues\\/(\\d+)$/.exec(url);
  if (comment) state.comments.find((c) => c.id === +comment[1]).body = field('body');
  else if (comments && method === 'GET') out = state.comments.filter((c) => c.on === +comments[1]);
  else if (comments)
    state.comments.push({
      id: state.comments.length + 1,
      on: +comments[1],
      body: field('body'),
      user: { login: 'github-actions[bot]' },
    });
  else if (issue)
    Object.assign(
      state.issues.find((i) => i.number === +issue[1]),
      field('state') ? { state: field('state') } : { body: field('body') },
    );
  else if (method === 'GET') out = state.issues.filter((i) => i.state === 'open');
  else
    state.issues.push({
      number: 500 + state.issues.length,
      title: field('title'),
      body: field('body'),
      state: 'open',
    });
}
fs.writeFileSync(process.env.GH_STATE, JSON.stringify(state));
if (out !== '') process.stdout.write(JSON.stringify(out));
`;

interface PullRequest {
  number: number;
  headRefName: string;
  open?: boolean;
  merged?: boolean;
  headRefOid?: string;
  isCrossRepository?: boolean;
}

interface GhState {
  prs: PullRequest[];
  comments: { body: string }[];
  issues: { state: string }[];
}

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function world() {
  const root = mkdtempSync(path.join(tmpdir(), 'pin-'));
  roots.push(root);
  const bin = path.join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(bin, 'gh'), FAKE_GH);
  chmodSync(path.join(bin, 'gh'), 0o755);
  const statePath = path.join(root, 'gh.json');
  writeFileSync(statePath, JSON.stringify({ prs: [], comments: [], issues: [] }));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PATH: `${bin}:${process.env['PATH'] ?? ''}`,
    GH_STATE: statePath,
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_COUNT: '2',
    GIT_CONFIG_KEY_0: 'protocol.file.allow',
    GIT_CONFIG_VALUE_0: 'always',
    GIT_CONFIG_KEY_1: 'init.defaultBranch',
    GIT_CONFIG_VALUE_1: 'main',
    RUN_URL: 'https://example.test/run/1',
  };
  const git = (dir: string, ...args: string[]): string =>
    execFileSync('git', ['-C', dir, ...args], {
      env: { ...env, ...PERSON },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  const commit = (dir: string, files: Record<string, string>, message: string): string => {
    for (const [file, text] of Object.entries(files)) writeFileSync(path.join(dir, file), text);
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', message);
    return git(dir, 'rev-parse', 'HEAD');
  };

  const compiler = path.join(root, 'compiler');
  execFileSync('git', ['init', '-q', compiler], { env });
  commit(compiler, { 'v.txt': '1' }, 'compiler 1');

  const origin = path.join(root, 'origin.git');
  execFileSync('git', ['init', '-q', '--bare', origin], { env });
  const person = path.join(root, 'person');
  execFileSync('git', ['clone', '-q', origin, person], { env, stdio: 'ignore' });
  git(person, 'switch', '-qc', 'main');
  git(person, 'submodule', 'add', '-q', compiler, SUB);
  commit(person, { 'page.txt': 'page\n' }, 'editor');
  git(person, 'push', '-q', 'origin', 'main');

  let runs = 0;
  const clone = (): string => {
    const dir = path.join(root, `run${++runs}`);
    execFileSync('git', ['clone', '-q', '--recurse-submodules', origin, dir], {
      env,
      stdio: 'ignore',
    });
    return dir;
  };
  const sh = (dir: string, mode: string, extra: Record<string, string> = {}) => {
    const out = path.join(root, 'out');
    writeFileSync(out, '');
    const result = spawnSync('bash', [SCRIPT, mode], {
      cwd: dir,
      env: { ...env, ...extra, GITHUB_OUTPUT: out },
      encoding: 'utf8',
    });
    const outputs: Record<string, string | undefined> = Object.fromEntries(
      readFileSync(out, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
    );
    return { status: result.status, stderr: result.stderr, outputs };
  };
  // One whole run, as the workflow makes it: a fresh checkout, prepare, then publish.
  const run = () => {
    const dir = clone();
    const prepared = sh(dir, 'prepare');
    if (prepared.status !== 0 || prepared.outputs['changed'] !== 'true') return prepared;
    const { branch, base, open, pr, lease, new: next } = prepared.outputs;
    writeFileSync(path.join(root, 'body.md'), 'body');
    const published = sh(dir, 'publish', {
      BRANCH: branch ?? '',
      OLD: base ?? '',
      NEW: next ?? '',
      OPEN: open ?? '',
      PR: pr ?? '',
      LEASE: lease ?? '',
      BODY_FILE: path.join(root, 'body.md'),
    });
    return { ...published, outputs: prepared.outputs };
  };
  const state = () => JSON.parse(readFileSync(statePath, 'utf8')) as GhState;
  const setState = (change: (s: GhState) => void): void => {
    const s = state();
    change(s);
    writeFileSync(statePath, JSON.stringify(s));
  };
  const bump = (n: number): string => commit(compiler, { 'v.txt': `${n}` }, `compiler ${n}`);
  const tip = (ref: string): string => git(origin, 'rev-parse', ref);
  const pinAt = (ref: string): string => git(origin, 'rev-parse', `${ref}:${SUB}`);
  const push = (branch: string, files: Record<string, string>, message: string): string => {
    git(person, 'fetch', '-q', 'origin');
    git(person, 'switch', '-qC', branch, `origin/${branch}`);
    const sha = commit(person, files, message);
    git(person, 'push', '-q', 'origin', branch);
    return sha;
  };
  const isAncestor = (a: string, b: string): boolean =>
    spawnSync('git', ['-C', origin, 'merge-base', '--is-ancestor', a, b], { env }).status === 0;
  // main moves its own pin, as a hand-made pin pull request does.
  const pinByHand = (): void => {
    git(person, 'switch', '-q', 'main');
    git(path.join(person, SUB), 'pull', '-q', 'origin', 'main');
    git(person, 'commit', '-qam', 'pin by hand');
    git(person, 'push', '-q', 'origin', 'main');
  };
  return {
    git,
    person,
    origin,
    clone,
    sh,
    run,
    state,
    setState,
    bump,
    tip,
    pinAt,
    push,
    pinByHand,
    isAncestor,
  };
}

describe.skipIf(process.platform === 'win32')('pin-compiler.sh', () => {
  it('does nothing while the pin is current', () => {
    const w = world();
    const r = w.run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.outputs['changed']).toBe('false');
    expect(w.state().prs).toHaveLength(0);
  });

  it('starts a pull request from main when there is no branch', () => {
    const w = world();
    const next = w.bump(2);
    const r = w.run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.outputs['open']).toBe('false');
    expect(w.pinAt('pin/compiler')).toBe(next);
    expect(w.isAncestor(w.tip('main'), w.tip('pin/compiler'))).toBe(true);
    expect(w.state().prs[0]?.headRefName).toBe('pin/compiler');
  });

  it('restarts an old merged branch from main', () => {
    const w = world();
    w.bump(2);
    expect(w.run().status).toBe(0);
    // Squash-merged: its commits are not in main, and the merged pull request names its head.
    const head = w.tip('pin/compiler');
    w.setState((s) => Object.assign(s.prs[0]!, { open: false, merged: true, headRefOid: head }));
    w.push('main', { 'page.txt': 'later\n' }, 'later');
    const next = w.bump(3);
    const r = w.run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.outputs['branch']).toBe('pin/compiler');
    expect(w.pinAt('pin/compiler')).toBe(next);
    expect(w.isAncestor(head, w.tip('pin/compiler'))).toBe(false);
  });

  it("takes main into an open pull request and keeps a person's commits", () => {
    const w = world();
    w.bump(2);
    expect(w.run().status).toBe(0);
    const fix = w.push('pin/compiler', { 'fix.txt': 'fix\n' }, 'fix');
    w.push('main', { 'page.txt': 'later\n' }, 'later');
    const next = w.bump(3);
    const r = w.run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.outputs['open']).toBe('true');
    expect(w.isAncestor(fix, w.tip('pin/compiler'))).toBe(true);
    expect(w.isAncestor(w.tip('main'), w.tip('pin/compiler'))).toBe(true);
    expect(w.pinAt('pin/compiler')).toBe(next);
    expect(w.state().prs).toHaveLength(1);
  });

  it('takes main into a stale branch when the compiler did not move', () => {
    const w = world();
    const next = w.bump(2);
    expect(w.run().status).toBe(0);
    const before = w.tip('pin/compiler');
    expect(w.run().outputs['changed']).toBe('false');
    w.push('main', { 'page.txt': 'later\n' }, 'later');
    const r = w.run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.outputs['changed']).toBe('true');
    expect(w.isAncestor(before, w.tip('pin/compiler'))).toBe(true);
    expect(w.isAncestor(w.tip('main'), w.tip('pin/compiler'))).toBe(true);
    expect(w.pinAt('pin/compiler')).toBe(next);
  });

  it('settles a conflict in the pin and moves it again', () => {
    const w = world();
    w.bump(2);
    expect(w.run().status).toBe(0);
    const before = w.tip('pin/compiler');
    w.bump(3);
    w.pinByHand();
    const next = w.bump(4);
    const r = w.run();
    expect(r.status, r.stderr).toBe(0);
    expect(w.pinAt('pin/compiler')).toBe(next);
    expect(w.isAncestor(before, w.tip('pin/compiler'))).toBe(true);
  });

  it("leaves an open pull request alone while main pins the compiler's main", () => {
    const w = world();
    w.bump(2);
    expect(w.run().status).toBe(0);
    const before = w.tip('pin/compiler');
    w.bump(3);
    w.pinByHand();
    const r = w.run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.outputs['changed']).toBe('false');
    expect(w.tip('pin/compiler')).toBe(before);
  });

  it('says any other conflict on the pull request once, and leaves the branch', () => {
    const w = world();
    w.bump(2);
    expect(w.run().status).toBe(0);
    const fix = w.push('pin/compiler', { 'page.txt': 'branch\n' }, 'fix');
    w.push('main', { 'page.txt': 'main\n' }, 'main edit');
    w.bump(3);
    for (let i = 0; i < 2; i++) {
      const r = w.run();
      expect(r.status).not.toBe(0);
      expect(r.outputs['reported']).toBe('true');
    }
    expect(w.tip('pin/compiler')).toBe(fix);
    expect(w.state().comments).toHaveLength(1);
    expect(w.state().comments[0]?.body).toContain('`page.txt`');
    // Once a person merges main in, the next run goes on and says so.
    w.git(w.person, 'switch', '-q', 'pin/compiler');
    w.git(w.person, 'merge', '-q', '-X', 'ours', 'origin/main', '-m', 'resolve');
    w.git(w.person, 'push', '-q', 'origin', 'pin/compiler');
    const r = w.run();
    expect(r.status, r.stderr).toBe(0);
    expect(w.state().comments[0]?.body).toContain('Resolved');
  });

  it("leaves a closed pull request's branch with a person's commits, and uses another", () => {
    const w = world();
    w.bump(2);
    expect(w.run().status).toBe(0);
    const fix = w.push('pin/compiler', { 'fix.txt': 'fix\n' }, 'fix');
    w.setState((s) => (s.prs[0]!.open = false));
    const next = w.bump(3);
    const r = w.run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.outputs['branch']).toBe(`pin/compiler-${next.slice(0, 7)}`);
    expect(w.tip('pin/compiler')).toBe(fix);
    // And the next run adds to that pull request.
    const later = w.bump(4);
    const again = w.run();
    expect(again.status, again.stderr).toBe(0);
    expect(again.outputs['branch']).toBe(r.outputs['branch']);
    expect(w.pinAt(r.outputs['branch']!)).toBe(later);
  });

  it('does not take a fork or another branch for the pin', () => {
    const w = world();
    w.setState((s) =>
      s.prs.push(
        { number: 7, headRefName: 'pin/compiler', isCrossRepository: true, open: true },
        { number: 8, headRefName: 'claude/pin', open: true },
        { number: 9, headRefName: 'pin/compiler-notes', open: true },
      ),
    );
    w.bump(2);
    const r = w.run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.outputs['open']).toBe('false');
  });

  it('keeps one issue for failed runs, and a good run closes it', () => {
    const w = world();
    const dir = w.clone();
    for (let i = 0; i < 2; i++) expect(w.sh(dir, 'report-failure').status).toBe(0);
    expect(w.state().issues).toHaveLength(1);
    expect(w.sh(dir, 'report-success').status).toBe(0);
    expect(w.state().issues[0]?.state).toBe('closed');
  });
});
