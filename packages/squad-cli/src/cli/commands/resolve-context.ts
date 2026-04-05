/**
 * squad resolve-context — output resolved project context as JSON.
 *
 * Used by Copilot agents (via the per-repo-memory skill) to discover
 * the correct paths for project-aware memory partitioning.
 *
 * Output format:
 * {
 *   "projectAware": true,
 *   "projectKey": "my-project",
 *   "personalDir": "/abs/path/to/personal-squad",
 *   "projectStateDir": "/abs/path/to/projects/my-project",
 *   "globalKnowledgeDir": "/abs/path/to/global-knowledge",
 *   "agents": ["keaton", "mcmanus"]
 * }
 *
 * @module cli/commands/resolve-context
 */

import path from 'node:path';
import {
  deriveProjectKey,
  resolvePersonalSquadDir,
  resolveProjectStateDir,
  resolveGlobalKnowledgeDir,
  ensureProjectStateDir,
  FSStorageProvider,
} from '@bradygaster/squad-sdk';

const storage = new FSStorageProvider();

export interface ResolvedContext {
  projectAware: boolean;
  projectKey: string;
  personalDir: string | null;
  projectStateDir: string | null;
  globalKnowledgeDir: string;
  agents: string[];
}

/**
 * Run the resolve-context command.
 *
 * @param cwd  - Current working directory for project key derivation.
 * @param args - Command-line arguments (supports --ensure to create dirs).
 */
export async function runResolveContext(cwd: string, args: string[]): Promise<void> {
  const shouldEnsure = args.includes('--ensure');

  const personalDir = resolvePersonalSquadDir();
  const projectKey = deriveProjectKey(cwd);
  let projectStateDir = resolveProjectStateDir(personalDir, projectKey);
  const globalKnowledgeDir = resolveGlobalKnowledgeDir(false);

  // If --ensure and project-aware, create the partition
  if (shouldEnsure && personalDir && !projectStateDir) {
    // Check if personal squad has projectAware
    const configPath = path.join(personalDir, 'config.json');
    if (storage.existsSync(configPath)) {
      try {
        const config = JSON.parse(storage.readSync(configPath) ?? '{}');
        if (config.projectAware) {
          projectStateDir = ensureProjectStateDir(projectKey, personalDir);
        }
      } catch {
        // Non-fatal
      }
    }
  } else if (shouldEnsure && projectStateDir) {
    ensureProjectStateDir(projectKey, personalDir);
  }

  // List agents from personal squad
  const agents: string[] = [];
  if (personalDir) {
    const agentsDir = path.join(personalDir, 'agents');
    if (storage.existsSync(agentsDir)) {
      try {
        const entries = storage.listSync(agentsDir);
        for (const entry of entries) {
          if (storage.isDirectorySync(path.join(agentsDir, entry))) {
            agents.push(entry);
          }
        }
      } catch {
        // Non-fatal
      }
    }
  }

  const result: ResolvedContext = {
    projectAware: projectStateDir !== null,
    projectKey,
    personalDir,
    projectStateDir,
    globalKnowledgeDir,
    agents,
  };

  console.log(JSON.stringify(result, null, 2));
}
