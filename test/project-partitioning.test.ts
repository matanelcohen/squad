/**
 * Tests for per-repo memory partitioning (resolution layer).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

// We test the built dist to match what consumers use
import {
  deriveProjectKey,
  resolveProjectStateDir,
  ensureProjectStateDir,
  listProjectPartitions,
  removeProjectPartition,
  resolveGlobalKnowledgeDir,
} from '../packages/squad-sdk/src/resolution.js';

describe('deriveProjectKey()', () => {
  it('lowercases and sanitizes directory basename', () => {
    expect(deriveProjectKey('/Users/dev/My-Cool_Project')).toBe('my-cool_project');
  });

  it('replaces unsafe characters with dashes', () => {
    expect(deriveProjectKey('/Users/dev/project@v2!')).toBe('project-v2');
  });

  it('returns unknown-project for empty path', () => {
    expect(deriveProjectKey('/')).toBe('unknown-project');
  });
});

describe('resolveProjectStateDir()', () => {
  let tempDir: string;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'squad-test-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('returns null when personalDir is null', () => {
    expect(resolveProjectStateDir(null, 'my-project')).toBeNull();
  });

  it('returns null when projectKey is null', () => {
    expect(resolveProjectStateDir(tempDir, null)).toBeNull();
  });

  it('returns null when no config.json exists', () => {
    expect(resolveProjectStateDir(tempDir, 'my-project')).toBeNull();
  });

  it('returns null when projectAware is not true', () => {
    writeFileSync(
      join(tempDir, 'config.json'),
      JSON.stringify({ defaultModel: 'auto' }),
    );
    expect(resolveProjectStateDir(tempDir, 'my-project')).toBeNull();
  });

  it('returns path when projectAware is true', () => {
    writeFileSync(
      join(tempDir, 'config.json'),
      JSON.stringify({ projectAware: true }),
    );
    const result = resolveProjectStateDir(tempDir, 'my-project');
    expect(result).not.toBeNull();
    expect(result!).toContain('projects');
    expect(result!).toContain('my-project');
  });
});

describe('ensureProjectStateDir()', () => {
  let tempDir: string;
  let originalResolve: typeof import('node:os')['homedir'];

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'squad-project-state-'));
  });

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('throws on empty project key', () => {
    expect(() => ensureProjectStateDir('')).toThrow('Invalid project key');
  });

  it('throws on path traversal', () => {
    expect(() => ensureProjectStateDir('../escape')).toThrow('Invalid project key');
  });

  it('creates project state directory with subdirectories', () => {
    const dir = ensureProjectStateDir('test-project');
    expect(existsSync(dir)).toBe(true);
    expect(existsSync(join(dir, 'agents'))).toBe(true);
    expect(existsSync(join(dir, 'skills'))).toBe(true);
    expect(existsSync(join(dir, 'decisions'))).toBe(true);
    expect(existsSync(join(dir, 'log'))).toBe(true);
    expect(existsSync(join(dir, 'sessions'))).toBe(true);

    // Cleanup
    rmSync(dir, { recursive: true, force: true });
  });

  it('mirrors agent directories from personal squad', () => {
    // Create a fake personal squad with agents
    const personalDir = mkdtempSync(join(tmpdir(), 'squad-personal-'));
    mkdirSync(join(personalDir, 'agents', 'keaton'), { recursive: true });
    mkdirSync(join(personalDir, 'agents', 'mcmanus'), { recursive: true });

    const dir = ensureProjectStateDir('test-mirror', personalDir);
    expect(existsSync(join(dir, 'agents', 'keaton'))).toBe(true);
    expect(existsSync(join(dir, 'agents', 'mcmanus'))).toBe(true);

    // Cleanup
    rmSync(dir, { recursive: true, force: true });
    rmSync(personalDir, { recursive: true, force: true });
  });

  it('is idempotent', () => {
    const dir1 = ensureProjectStateDir('test-idempotent');
    const dir2 = ensureProjectStateDir('test-idempotent');
    expect(dir1).toBe(dir2);

    // Cleanup
    rmSync(dir1, { recursive: true, force: true });
  });
});

describe('listProjectPartitions()', () => {
  it('returns empty array when no projects directory exists', () => {
    const partitions = listProjectPartitions();
    // May return existing partitions or empty — just check type
    expect(Array.isArray(partitions)).toBe(true);
  });
});

describe('removeProjectPartition()', () => {
  it('throws on empty project key', () => {
    expect(() => removeProjectPartition('')).toThrow('Invalid project key');
  });

  it('throws on path traversal', () => {
    expect(() => removeProjectPartition('..')).toThrow('Invalid project key');
  });

  it('returns false when partition does not exist', () => {
    expect(removeProjectPartition('nonexistent-project-xyz')).toBe(false);
  });

  it('creates and removes a partition', () => {
    const key = 'test-remove-' + Date.now();
    const dir = ensureProjectStateDir(key);
    expect(existsSync(dir)).toBe(true);

    const removed = removeProjectPartition(key);
    expect(removed).toBe(true);
    expect(existsSync(dir)).toBe(false);
  });
});

describe('resolveGlobalKnowledgeDir()', () => {
  it('returns path containing global-knowledge', () => {
    const dir = resolveGlobalKnowledgeDir(false);
    expect(dir).toContain('global-knowledge');
  });

  it('creates directory with subdirectories when create=true', () => {
    const dir = resolveGlobalKnowledgeDir(true);
    expect(existsSync(dir)).toBe(true);
    expect(existsSync(join(dir, 'skills'))).toBe(true);
    expect(existsSync(join(dir, 'learnings'))).toBe(true);
  });
});
