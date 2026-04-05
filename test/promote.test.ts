/**
 * Tests for knowledge promotion/demotion (sharing/promote.ts).
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  promoteSkill,
  demoteSkill,
  promoteLearning,
  listPromotedSkills,
} from '../packages/squad-sdk/src/sharing/promote.js';
import {
  resolveGlobalSquadPath,
  resolveGlobalKnowledgeDir,
} from '../packages/squad-sdk/src/resolution.js';

describe('promoteSkill()', () => {
  let projectKey: string;
  let projectDir: string;

  beforeEach(() => {
    projectKey = `test-promote-${Date.now()}`;
    const globalDir = resolveGlobalSquadPath();
    projectDir = join(globalDir, 'projects', projectKey);
    mkdirSync(join(projectDir, 'skills', 'my-skill'), { recursive: true });
    writeFileSync(
      join(projectDir, 'skills', 'my-skill', 'SKILL.md'),
      `---
name: My Skill
domain: testing
triggers: [test]
roles: [tester]
---
Test skill content.
`,
    );
  });

  afterEach(() => {
    rmSync(projectDir, { recursive: true, force: true });
    // Clean up promoted skill
    const knowledgeDir = resolveGlobalKnowledgeDir(false);
    const skillDir = join(knowledgeDir, 'skills', 'my-skill');
    if (existsSync(skillDir)) {
      rmSync(skillDir, { recursive: true, force: true });
    }
  });

  it('copies skill to global knowledge', () => {
    const result = promoteSkill(projectKey, 'my-skill');
    expect(result.type).toBe('skill');
    expect(result.sourceProject).toBe(projectKey);
    expect(result.itemId).toBe('my-skill');
    expect(result.replaced).toBe(false);
    expect(existsSync(result.destinationPath)).toBe(true);
    expect(existsSync(join(result.destinationPath, 'SKILL.md'))).toBe(true);
    expect(existsSync(join(result.destinationPath, '.promoted-from'))).toBe(true);
  });

  it('throws when skill does not exist', () => {
    expect(() => promoteSkill(projectKey, 'nonexistent')).toThrow(
      'not found',
    );
  });
});

describe('demoteSkill()', () => {
  it('returns removed=false when skill does not exist in global', () => {
    const result = demoteSkill('nonexistent-skill-xyz');
    expect(result.removed).toBe(false);
  });
});

describe('promoteLearning()', () => {
  let projectKey: string;
  let projectDir: string;

  beforeEach(() => {
    projectKey = `test-learn-${Date.now()}`;
    const globalDir = resolveGlobalSquadPath();
    projectDir = join(globalDir, 'projects', projectKey);
    mkdirSync(join(projectDir, 'agents', 'keaton'), { recursive: true });
    writeFileSync(
      join(projectDir, 'agents', 'keaton', 'history.md'),
      `# Keaton — Project History

## Learnings

### 2026-01-15
Discovered that the project uses ESM modules exclusively.

### 2026-02-01
Found that vitest is the preferred test runner.

## Patterns

Some patterns here.
`,
    );
  });

  afterEach(() => {
    rmSync(projectDir, { recursive: true, force: true });
    const knowledgeDir = resolveGlobalKnowledgeDir(false);
    const learningsFile = join(knowledgeDir, 'learnings', 'keaton.md');
    if (existsSync(learningsFile)) {
      rmSync(learningsFile, { force: true });
    }
  });

  it('promotes learnings section to global knowledge', () => {
    const result = promoteLearning(projectKey, 'keaton', 'Learnings');
    expect(result.type).toBe('learning');
    expect(result.sourceProject).toBe(projectKey);
    expect(existsSync(result.destinationPath)).toBe(true);

    const content = readFileSync(result.destinationPath, 'utf-8');
    expect(content).toContain('ESM modules');
    expect(content).toContain('vitest');
    expect(content).toContain(projectKey);
  });

  it('throws when agent history does not exist', () => {
    expect(() => promoteLearning(projectKey, 'nonexistent', 'Learnings')).toThrow(
      'No history found',
    );
  });

  it('throws when section is empty', () => {
    expect(() => promoteLearning(projectKey, 'keaton', 'Issues')).toThrow(
      'empty or not found',
    );
  });
});

describe('listPromotedSkills()', () => {
  it('returns array', () => {
    const skills = listPromotedSkills();
    expect(Array.isArray(skills)).toBe(true);
  });
});
