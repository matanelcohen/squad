/**
 * Tests for skill loader with multi-directory merging.
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import {
  loadSkillsFromDirectory,
  loadSkillsFromDirectories,
  parseSkillFile,
} from '../packages/squad-sdk/src/skills/skill-loader.js';

describe('loadSkillsFromDirectories()', () => {
  let dir1: string;
  let dir2: string;

  beforeEach(() => {
    dir1 = mkdtempSync(join(tmpdir(), 'skills-global-'));
    dir2 = mkdtempSync(join(tmpdir(), 'skills-project-'));
  });

  afterEach(() => {
    rmSync(dir1, { recursive: true, force: true });
    rmSync(dir2, { recursive: true, force: true });
  });

  it('merges skills from multiple directories', () => {
    // Global skill
    mkdirSync(join(dir1, 'typescript-testing'));
    writeFileSync(
      join(dir1, 'typescript-testing', 'SKILL.md'),
      `---
name: TypeScript Testing
domain: testing
triggers: [vitest, jest]
roles: [tester]
---
Global TypeScript testing knowledge.
`,
    );

    // Project skill
    mkdirSync(join(dir2, 'react-patterns'));
    writeFileSync(
      join(dir2, 'react-patterns', 'SKILL.md'),
      `---
name: React Patterns
domain: frontend
triggers: [react, component]
roles: [developer]
---
Project-specific React patterns.
`,
    );

    const skills = loadSkillsFromDirectories([dir1, dir2]);
    expect(skills).toHaveLength(2);
    expect(skills.map(s => s.id).sort()).toEqual(['react-patterns', 'typescript-testing']);
  });

  it('later directories override earlier ones for same id', () => {
    // Global version
    mkdirSync(join(dir1, 'auth'));
    writeFileSync(
      join(dir1, 'auth', 'SKILL.md'),
      `---
name: Auth (Global)
domain: security
triggers: [auth]
roles: [developer]
---
Global auth patterns.
`,
    );

    // Project version overrides
    mkdirSync(join(dir2, 'auth'));
    writeFileSync(
      join(dir2, 'auth', 'SKILL.md'),
      `---
name: Auth (Project)
domain: security
triggers: [auth, oauth]
roles: [developer]
---
Project-specific auth patterns using OAuth.
`,
    );

    const skills = loadSkillsFromDirectories([dir1, dir2]);
    expect(skills).toHaveLength(1);
    expect(skills[0]!.name).toBe('Auth (Project)');
    expect(skills[0]!.triggers).toContain('oauth');
  });

  it('handles empty directories gracefully', () => {
    const skills = loadSkillsFromDirectories([dir1, dir2]);
    expect(skills).toHaveLength(0);
  });

  it('handles nonexistent directories gracefully', () => {
    const skills = loadSkillsFromDirectories(['/nonexistent/path']);
    expect(skills).toHaveLength(0);
  });
});
