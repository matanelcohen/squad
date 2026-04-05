/**
 * Session History Shadows (M1-11)
 * 
 * When importing/spawning remote agents, creates local history shadows that
 * capture project-specific learnings separate from the portable agent definition.
 * 
 * Shadows live at: .squad/agents/{name}/history.md
 * 
 * When project-aware mode is active, history is additionally partitioned per repo:
 *   Global:  personal-squad/agents/{name}/history.md
 *   Project: projects/{projectKey}/agents/{name}/history.md
 * Reads merge both layers (global first, project-specific second).
 */

import type { StorageProvider } from '../storage/storage-provider.js';
import { FSStorageProvider } from '../storage/fs-storage-provider.js';
import type { SquadState } from '../state/squad-state.js';
import * as path from 'path';
import { ConfigurationError } from '../adapter/errors.js';

// ---------------------------------------------------------------------------
// Async mutex — prevents read-modify-write races when multiple agents
// concurrently append to the same history.md (#479).
//
// Two layers of protection:
//   1. In-process async mutex (handles concurrent agents in one Node.js process)
//   2. Write via StorageProvider (implementation determines durability guarantees)
// ---------------------------------------------------------------------------

/**
 * Per-file async mutex.  Keyed by resolved file path so concurrent calls
 * targeting the same history.md are serialized, while calls to different
 * files run in parallel.
 * @private
 */
const fileLocks = new Map<string, Promise<void>>();

/**
 * Execute `fn` while holding an in-process async mutex for `filePath`.
 *
 * Concurrent callers for the same path are queued — each waits for the
 * previous to finish before starting.  Different paths run in parallel.
 *
 * @private
 */
async function withFileLock<T>(
  filePath: string,
  fn: () => Promise<T>,
): Promise<T> {
  // Normalize path to prevent two representations of the same file
  const key = path.resolve(filePath);

  // Chain: wait for whoever holds the lock right now
  const prev = fileLocks.get(key) ?? Promise.resolve();

  let releaseLock!: () => void;
  const gate = new Promise<void>(resolve => {
    releaseLock = resolve;
  });
  fileLocks.set(key, gate);

  // Wait until the previous holder finishes
  await prev;

  try {
    return await fn();
  } finally {
    releaseLock();
    // Clean up if we are the last in the chain
    if (fileLocks.get(key) === gate) {
      fileLocks.delete(key);
    }
  }
}

/**
 * Write file content via the StorageProvider abstraction.
 * Previously used temp-file + rename for atomicity; now delegates to
 * StorageProvider.write(). Race condition tracked in #479.
 * @private
 */
async function atomicWriteFile(
  storage: StorageProvider,
  filePath: string,
  content: string,
): Promise<void> {
  await storage.write(filePath, content);
}

/**
 * Standard history sections that agents maintain.
 */
export type HistorySection =
  | 'Context'
  | 'Learnings'
  | 'Decisions'
  | 'Patterns'
  | 'Issues'
  | 'References';

/**
 * Parsed history content by section.
 */
export interface ParsedHistory {
  /** Context section: project-specific background */
  context?: string;
  /** Learnings section: what the agent has learned */
  learnings?: string;
  /** Decisions section: key decisions made */
  decisions?: string;
  /** Patterns section: recurring patterns observed */
  patterns?: string;
  /** Issues section: problems encountered */
  issues?: string;
  /** References section: important files/links */
  references?: string;
  /** Full raw content */
  fullContent: string;
}

/**
 * Create a history shadow for an agent.
 * 
 * Initializes the shadow file at `.squad/agents/{name}/history.md` with
 * project-specific context. This is separate from the agent's portable
 * charter and captures session-specific learnings.
 * 
 * @param teamRoot - Path to team root directory
 * @param agentName - Name of the agent
 * @param initialContext - Initial context to seed the history
 * @returns Path to created history shadow
 */
export async function createHistoryShadow(
  teamRoot: string,
  agentName: string,
  initialContext?: string,
  storage: StorageProvider = new FSStorageProvider(),
): Promise<string> {
  try {
    const shadowDir = path.join(teamRoot, '.squad', 'agents', agentName);
    const shadowPath = path.join(shadowDir, 'history.md');
    
    // Check if shadow already exists
    // StorageProvider.write() creates parent dirs, so no explicit mkdir needed
    if (await storage.exists(shadowPath)) {
      // Shadow exists, return path without overwriting
      return shadowPath;
    }
    
    // Create initial shadow content
    const timestamp = new Date().toISOString();
    const initialContent = `# ${capitalize(agentName)} — Session History

> **Shadow History**: Project-specific learnings for ${agentName} in this repository.
> This file is separate from the agent's portable charter and captures session context.

**Created:** ${timestamp}

## Context

${initialContext || 'No initial context provided.'}

## Learnings

<!-- Add project-specific learnings here -->

## Decisions

<!-- Record key decisions made by this agent -->

## Patterns

<!-- Note recurring patterns observed -->

## Issues

<!-- Track problems encountered and resolutions -->

## References

<!-- Important files, documentation, or external resources -->
`;
    
    await storage.write(shadowPath, initialContent);
    
    return shadowPath;
    
  } catch (error) {
    throw new ConfigurationError(
      `Failed to create history shadow for agent '${agentName}': ${error instanceof Error ? error.message : String(error)}`,
      {
        agentName,
        operation: 'createHistoryShadow',
        timestamp: new Date(),
        metadata: { teamRoot },
      },
      error instanceof Error ? error : undefined
    );
  }
}

/**
 * Append content to a specific section of an agent's history shadow.
 * 
 * If the section doesn't exist, it will be created.
 * Content is appended with a timestamp.
 * 
 * When `projectStateDir` is provided, writes go to the project-specific
 * partition instead of the team root. This enables per-repo memory isolation
 * for global/personal squads.
 * 
 * @param teamRoot - Path to team root directory
 * @param agentName - Name of the agent
 * @param section - Section to append to
 * @param content - Content to append
 * @param storage - Storage provider (defaults to FSStorageProvider)
 * @param projectStateDir - Optional project state directory for per-repo partitioning
 */
export async function appendToHistory(
  teamRoot: string,
  agentName: string,
  section: HistorySection,
  content: string,
  storage: StorageProvider = new FSStorageProvider(),
  projectStateDir?: string | null,
): Promise<void> {
  try {
    // Use project-specific partition if provided, otherwise fall back to team root
    const historyRoot = projectStateDir ?? teamRoot;
    const shadowPath = path.join(historyRoot, '.squad', 'agents', agentName, 'history.md');
    // For project-state dirs that don't have .squad/ prefix
    const effectivePath = projectStateDir
      ? path.join(projectStateDir, 'agents', agentName, 'history.md')
      : shadowPath;
    
    // Acquire file lock before the read-modify-write cycle (#479)
    await withFileLock(effectivePath, async () => {
      // Read existing history (inside lock to prevent races)
      let historyContent = await storage.read(effectivePath);
      if (historyContent === undefined) {
        // Auto-create history file for project partition
        if (projectStateDir) {
          const parentDir = path.dirname(effectivePath);
          if (!(await storage.exists(parentDir))) {
            await storage.write(effectivePath, `# ${capitalize(agentName)} — Project History\n\n`);
          } else {
            await storage.write(effectivePath, `# ${capitalize(agentName)} — Project History\n\n`);
          }
          historyContent = await storage.read(effectivePath) ?? '';
        } else {
          throw new ConfigurationError(
            `History shadow not found for agent '${agentName}'. Create it first with createHistoryShadow().`,
            {
              agentName,
              operation: 'appendToHistory',
              timestamp: new Date(),
              metadata: { shadowPath: effectivePath },
            },
          );
        }
      }
      
      // Find section or create it
      const sectionHeader = `## ${section}`;
      const sectionRegex = new RegExp(`^${sectionHeader}\\s*$([\\s\\S]*?)(?=^##\\s|\\Z)`, 'm');
      const match = historyContent.match(sectionRegex);
      
      const timestamp = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
      const entry = `\n### ${timestamp}\n\n${content}\n`;
      
      let updatedContent: string;
      
      if (match) {
        // Section exists, append to it
        const fullMatch = match[0];
        const sectionContent = match[1];
        const updatedSection = `${sectionHeader}\n${sectionContent!.trimEnd()}${entry}`;
        updatedContent = historyContent.replace(fullMatch, updatedSection);
      } else {
        // Section doesn't exist, create it at the end
        updatedContent = historyContent.trimEnd() + `\n\n${sectionHeader}${entry}`;
      }
      
      // Write via StorageProvider (serialized by in-process file lock)
      await atomicWriteFile(storage, effectivePath, updatedContent);
    });
    
  } catch (error) {
    if (error instanceof ConfigurationError) {
      throw error;
    }
    
    throw new ConfigurationError(
      `Failed to append to history for agent '${agentName}': ${error instanceof Error ? error.message : String(error)}`,
      {
        agentName,
        operation: 'appendToHistory',
        timestamp: new Date(),
        metadata: { section, teamRoot },
      },
      error instanceof Error ? error : undefined
    );
  }
}

/**
 * Read and parse an agent's history shadow.
 * 
 * When `projectStateDir` is provided, reads both the global (team root) history
 * and the project-specific history, merging them with global content first.
 * 
 * @param teamRoot - Path to team root directory
 * @param agentName - Name of the agent
 * @param storage - Storage provider (defaults to FSStorageProvider)
 * @param state - Optional SquadState for state-aware reads
 * @param projectStateDir - Optional project state directory for per-repo partitioning
 * @returns Parsed history with sections (merged if project-aware)
 */
export async function readHistory(
  teamRoot: string,
  agentName: string,
  storage: StorageProvider = new FSStorageProvider(),
  state?: SquadState,
  projectStateDir?: string | null,
): Promise<ParsedHistory> {
  try {
    const shadowPath = path.join(teamRoot, '.squad', 'agents', agentName, 'history.md');
    
    // Use SquadState agents collection when available
    let historyContent: string | undefined;
    if (state) {
      try {
        const entries = await state.agents.get(agentName).history();
        historyContent = await storage.read(shadowPath);
      } catch {
        historyContent = await storage.read(shadowPath);
      }
    } else {
      historyContent = await storage.read(shadowPath);
    }

    // Read project-specific history if project-aware
    let projectContent: string | undefined;
    if (projectStateDir) {
      const projectHistoryPath = path.join(projectStateDir, 'agents', agentName, 'history.md');
      projectContent = await storage.read(projectHistoryPath);
    }

    // Merge global + project content
    const globalPart = historyContent ?? '';
    const projectPart = projectContent ?? '';
    const mergedContent = mergeHistoryContent(globalPart, projectPart);

    if (!mergedContent) {
      return { fullContent: '' };
    }
    
    const parsed: ParsedHistory = {
      fullContent: mergedContent,
    };
    
    // Extract sections
    const sections: Record<string, keyof ParsedHistory> = {
      'Context': 'context',
      'Learnings': 'learnings',
      'Decisions': 'decisions',
      'Patterns': 'patterns',
      'Issues': 'issues',
      'References': 'references',
    };
    
    for (const [sectionName, key] of Object.entries(sections)) {
      const sectionRegex = new RegExp(`^##\\s+${sectionName}\\s*$([\\s\\S]*?)(?=^##\\s|\\Z)`, 'm');
      const match = mergedContent.match(sectionRegex);
      
      if (match) {
        parsed[key] = match[1]!.trim();
      }
    }
    
    return parsed;
    
  } catch (error) {
    throw new ConfigurationError(
      `Failed to read history for agent '${agentName}': ${error instanceof Error ? error.message : String(error)}`,
      {
        agentName,
        operation: 'readHistory',
        timestamp: new Date(),
        metadata: { teamRoot },
      },
      error instanceof Error ? error : undefined
    );
  }
}

/**
 * Check if a history shadow exists for an agent.
 * 
 * @param teamRoot - Path to team root directory
 * @param agentName - Name of the agent
 * @returns True if shadow exists
 */
export async function shadowExists(
  teamRoot: string,
  agentName: string,
  storage: StorageProvider = new FSStorageProvider(),
): Promise<boolean> {
  const shadowPath = path.join(teamRoot, '.squad', 'agents', agentName, 'history.md');
  return storage.exists(shadowPath);
}

/**
 * Delete a history shadow for an agent.
 * 
 * @param teamRoot - Path to team root directory
 * @param agentName - Name of the agent
 */
export async function deleteHistoryShadow(
  teamRoot: string,
  agentName: string,
  storage: StorageProvider = new FSStorageProvider(),
): Promise<void> {
  try {
    const shadowPath = path.join(teamRoot, '.squad', 'agents', agentName, 'history.md');
    await storage.delete(shadowPath);
  } catch (error) {
    throw new ConfigurationError(
      `Failed to delete history shadow for agent '${agentName}': ${error instanceof Error ? error.message : String(error)}`,
      {
        agentName,
        operation: 'deleteHistoryShadow',
        timestamp: new Date(),
        metadata: { teamRoot },
      },
      error instanceof Error ? error : undefined
    );
  }
}

/**
 * Merge global and project-specific history content.
 *
 * If both are present, returns global content followed by a separator and
 * the project-specific content. If only one is present, returns that one.
 * Returns empty string if both are empty/undefined.
 *
 * @private
 */
function mergeHistoryContent(globalContent: string, projectContent: string): string {
  const hasGlobal = globalContent.trim().length > 0;
  const hasProject = projectContent.trim().length > 0;

  if (hasGlobal && hasProject) {
    return `${globalContent.trimEnd()}\n\n---\n\n<!-- Project-specific history -->\n\n${projectContent.trimStart()}`;
  }
  if (hasGlobal) return globalContent;
  if (hasProject) return projectContent;
  return '';
}

/**
 * Capitalize first letter of a string.
 * @private
 */
function capitalize(str: string): string {
  if (!str) return str;
  return str.charAt(0).toUpperCase() + str.slice(1);
}
