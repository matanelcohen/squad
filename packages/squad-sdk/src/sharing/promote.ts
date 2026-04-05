/**
 * Knowledge promotion and demotion between project partitions and global knowledge.
 *
 * - promoteSkill(): Copy a skill from a project partition to global-knowledge/skills/
 * - demoteSkill(): Remove a skill from global-knowledge/skills/
 * - promoteLearning(): Copy a history entry from project partition to global-knowledge/learnings/
 *
 * Promoted items are tagged with source metadata so provenance is preserved.
 *
 * @module sharing/promote
 */

import path from 'node:path';
import { FSStorageProvider } from '../storage/fs-storage-provider.js';
import {
  resolveGlobalKnowledgeDir,
  resolveExternalStateDir,
  resolveGlobalSquadPath,
} from '../resolution.js';

const storage = new FSStorageProvider();

// ============================================================================
// Types
// ============================================================================

export interface PromoteResult {
  /** What was promoted */
  type: 'skill' | 'learning';
  /** Source project key */
  sourceProject: string;
  /** Identifier of the promoted item */
  itemId: string;
  /** Destination path */
  destinationPath: string;
  /** Whether this replaced an existing item */
  replaced: boolean;
}

export interface DemoteResult {
  /** What was demoted */
  type: 'skill' | 'learning';
  /** Identifier of the demoted item */
  itemId: string;
  /** Whether the item was found and removed */
  removed: boolean;
}

// ============================================================================
// Skill promotion
// ============================================================================

/**
 * Promote a skill from a project partition to global knowledge.
 *
 * Copies the entire skill directory (`SKILL.md` and any supporting files)
 * from `{globalDir}/projects/{projectKey}/skills/{skillId}/`
 * to `{globalDir}/global-knowledge/skills/{skillId}/`.
 *
 * Adds a `.promoted-from` metadata file to track provenance.
 *
 * @param projectKey - Source project key.
 * @param skillId    - Skill directory name to promote.
 * @returns Result indicating what was promoted.
 * @throws If the skill doesn't exist in the source project.
 */
export function promoteSkill(projectKey: string, skillId: string): PromoteResult {
  const globalDir = resolveGlobalSquadPath();
  const sourceDir = path.join(globalDir, 'projects', projectKey, 'skills', skillId);

  if (!storage.existsSync(sourceDir)) {
    throw new Error(
      `Skill "${skillId}" not found in project "${projectKey}" at ${sourceDir}`,
    );
  }

  const knowledgeDir = resolveGlobalKnowledgeDir(true);
  const destDir = path.join(knowledgeDir, 'skills', skillId);
  const replaced = storage.existsSync(destDir);

  // Copy skill directory
  copyDirRecursive(sourceDir, destDir);

  // Write provenance metadata
  const meta = {
    promotedFrom: projectKey,
    promotedAt: new Date().toISOString(),
    skillId,
  };
  storage.writeSync(
    path.join(destDir, '.promoted-from'),
    JSON.stringify(meta, null, 2) + '\n',
  );

  return {
    type: 'skill',
    sourceProject: projectKey,
    itemId: skillId,
    destinationPath: destDir,
    replaced,
  };
}

/**
 * Remove a skill from global knowledge (demote).
 *
 * Does NOT remove the skill from any project partition — only from global.
 *
 * @param skillId - Skill directory name to demote.
 * @returns Result indicating whether the item was found and removed.
 */
export function demoteSkill(skillId: string): DemoteResult {
  const knowledgeDir = resolveGlobalKnowledgeDir(false);
  const skillDir = path.join(knowledgeDir, 'skills', skillId);

  if (!storage.existsSync(skillDir)) {
    return { type: 'skill', itemId: skillId, removed: false };
  }

  storage.deleteDirSync?.(skillDir);
  return { type: 'skill', itemId: skillId, removed: true };
}

// ============================================================================
// Learning promotion
// ============================================================================

/**
 * Promote a learning (history entry) from a project partition to global knowledge.
 *
 * Reads the specified agent's project-specific `history.md`, extracts the given
 * section content, and appends it to `{globalDir}/global-knowledge/learnings/{agentName}.md`.
 *
 * @param projectKey - Source project key.
 * @param agentName  - Agent whose learning to promote.
 * @param section    - Section name to promote (e.g., 'Learnings', 'Patterns').
 * @returns Result indicating what was promoted.
 * @throws If the agent history doesn't exist in the source project.
 */
export function promoteLearning(
  projectKey: string,
  agentName: string,
  section: string = 'Learnings',
): PromoteResult {
  const globalDir = resolveGlobalSquadPath();
  const historyPath = path.join(
    globalDir, 'projects', projectKey, 'agents', agentName, 'history.md',
  );

  if (!storage.existsSync(historyPath)) {
    throw new Error(
      `No history found for agent "${agentName}" in project "${projectKey}"`,
    );
  }

  const content = storage.readSync(historyPath) ?? '';

  // Extract the specified section (match until next ## heading or end of string)
  const sectionRegex = new RegExp(
    `^##\\s+${section}\\s*\\n([\\s\\S]*?)(?=\\n##\\s|\\Z)`,
    'm',
  );
  const match = content.match(sectionRegex);
  const sectionContent = match?.[1]?.trim();

  if (!sectionContent) {
    throw new Error(
      `Section "${section}" is empty or not found in history for agent "${agentName}" in project "${projectKey}"`,
    );
  }

  // Write/append to global learnings file
  const knowledgeDir = resolveGlobalKnowledgeDir(true);
  const learningsDir = path.join(knowledgeDir, 'learnings');
  if (!storage.existsSync(learningsDir)) {
    storage.mkdirSync(learningsDir, { recursive: true });
  }

  const destPath = path.join(learningsDir, `${agentName}.md`);
  const replaced = storage.existsSync(destPath);

  const entry = [
    `\n## From: ${projectKey} (${new Date().toISOString().split('T')[0]})`,
    '',
    sectionContent,
    '',
  ].join('\n');

  if (replaced) {
    const existing = storage.readSync(destPath) ?? '';
    storage.writeSync(destPath, existing.trimEnd() + '\n' + entry);
  } else {
    const header = `# ${capitalize(agentName)} — Global Learnings\n\n`;
    storage.writeSync(destPath, header + entry);
  }

  return {
    type: 'learning',
    sourceProject: projectKey,
    itemId: `${agentName}/${section}`,
    destinationPath: destPath,
    replaced,
  };
}

// ============================================================================
// List promoted items
// ============================================================================

/**
 * List all globally promoted skills.
 *
 * @returns Array of skill IDs with their provenance metadata.
 */
export function listPromotedSkills(): Array<{
  skillId: string;
  promotedFrom?: string;
  promotedAt?: string;
}> {
  const knowledgeDir = resolveGlobalKnowledgeDir(false);
  const skillsDir = path.join(knowledgeDir, 'skills');

  if (!storage.existsSync(skillsDir)) return [];

  const results: Array<{
    skillId: string;
    promotedFrom?: string;
    promotedAt?: string;
  }> = [];

  try {
    const entries = storage.listSync(skillsDir);
    for (const entry of entries) {
      const entryPath = path.join(skillsDir, entry);
      if (!storage.isDirectorySync(entryPath)) continue;

      const metaPath = path.join(entryPath, '.promoted-from');
      let meta: { promotedFrom?: string; promotedAt?: string } = {};
      if (storage.existsSync(metaPath)) {
        try {
          meta = JSON.parse(storage.readSync(metaPath) ?? '{}');
        } catch {
          // Ignore malformed metadata
        }
      }

      results.push({ skillId: entry, ...meta });
    }
  } catch {
    // Non-fatal
  }

  return results;
}

// ============================================================================
// Helpers
// ============================================================================

function copyDirRecursive(src: string, dest: string): void {
  storage.mkdirSync(dest, { recursive: true });
  const entries = storage.listSync?.(src) ?? [];
  for (const entry of entries) {
    const srcPath = path.join(src, entry);
    const destPath = path.join(dest, entry);
    if (storage.isDirectorySync(srcPath)) {
      copyDirRecursive(srcPath, destPath);
    } else {
      const content = storage.readSync(srcPath);
      if (content != null) {
        storage.writeSync(destPath, content);
      }
    }
  }
}

function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}
