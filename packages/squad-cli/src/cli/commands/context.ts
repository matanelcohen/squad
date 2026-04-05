/**
 * squad context — display what the agent sees (merged global + project knowledge).
 *
 * Usage:
 *   squad context [show]     Show merged context (global + project)
 *   squad context global     Show only global knowledge
 *   squad context local      Show only project-specific knowledge
 *
 * @module cli/commands/context
 */

import path from 'node:path';
import {
  deriveProjectKey,
  resolveGlobalSquadPath,
  resolvePersonalSquadDir,
  resolveProjectStateDir,
  resolveGlobalKnowledgeDir,
  loadSkillsFromDirectory,
  loadSkillsFromDirectories,
  FSStorageProvider,
} from '@bradygaster/squad-sdk';
import { fatal } from '../core/errors.js';

const storage = new FSStorageProvider();

const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';
const GREEN = '\x1b[32m';
const DIM = '\x1b[2m';
const CYAN = '\x1b[36m';

/**
 * Run the context command.
 *
 * @param args - Command-line arguments after 'context'.
 * @param cwd  - Current working directory.
 */
export async function runContext(args: string[], cwd: string): Promise<void> {
  const subcommand = args[0] ?? 'show';

  switch (subcommand) {
    case 'show':
      return handleShow(cwd);
    case 'global':
      return handleGlobal();
    case 'local':
      return handleLocal(cwd);
    default:
      console.log(`
${BOLD}Usage:${RESET}

  ${CYAN}squad context${RESET} [show]     Show merged context (global + project)
  ${CYAN}squad context global${RESET}     Show only global knowledge
  ${CYAN}squad context local${RESET}      Show only project-specific knowledge
      `);
  }
}

async function handleShow(cwd: string): Promise<void> {
  const personalDir = resolvePersonalSquadDir();
  const projectKey = deriveProjectKey(cwd);
  const projectStateDir = resolveProjectStateDir(personalDir, projectKey);
  const globalKnowledgeDir = resolveGlobalKnowledgeDir(false);

  console.log(`\n${BOLD}Squad Context — Merged View${RESET}\n`);
  console.log(`  ${DIM}Project key: ${projectKey}${RESET}`);
  console.log(`  ${DIM}Mode: ${projectStateDir ? 'project-aware' : 'global only'}${RESET}`);
  console.log();

  // Global knowledge
  printSection('Global Knowledge', globalKnowledgeDir, 'skills');

  // Personal squad skills
  if (personalDir) {
    const personalSkillsDir = path.join(personalDir, 'skills');
    printSection('Personal Squad Skills', personalSkillsDir);
  }

  // Project-specific
  if (projectStateDir && storage.existsSync(projectStateDir)) {
    const projectSkillsDir = path.join(projectStateDir, 'skills');
    printSection(`Project Skills (${projectKey})`, projectSkillsDir);

    // Show merged skill count
    const dirs: string[] = [];
    const gkSkills = path.join(globalKnowledgeDir, 'skills');
    if (storage.existsSync(gkSkills)) dirs.push(gkSkills);
    if (personalDir) {
      const ps = path.join(personalDir, 'skills');
      if (storage.existsSync(ps)) dirs.push(ps);
    }
    if (storage.existsSync(projectSkillsDir)) dirs.push(projectSkillsDir);

    if (dirs.length > 0) {
      const merged = loadSkillsFromDirectories(dirs);
      console.log(`  ${BOLD}Merged total:${RESET} ${merged.length} skill(s)\n`);
    }
  }

  // Show agent history sources
  if (personalDir) {
    console.log(`  ${BOLD}Agent History Sources:${RESET}`);
    console.log(`    ${GREEN}●${RESET} Global: ${DIM}${personalDir}/agents/*/history.md${RESET}`);
    if (projectStateDir) {
      console.log(`    ${GREEN}●${RESET} Project: ${DIM}${projectStateDir}/agents/*/history.md${RESET}`);
    }
    console.log();
  }
}

async function handleGlobal(): Promise<void> {
  const personalDir = resolvePersonalSquadDir();
  const globalKnowledgeDir = resolveGlobalKnowledgeDir(false);

  console.log(`\n${BOLD}Squad Context — Global Only${RESET}\n`);

  printSection('Global Knowledge', path.join(globalKnowledgeDir, 'skills'));

  if (personalDir) {
    printSection('Personal Squad Skills', path.join(personalDir, 'skills'));

    // List agents
    const agentsDir = path.join(personalDir, 'agents');
    if (storage.existsSync(agentsDir)) {
      const agents = storage.listSync(agentsDir).filter(
        a => storage.isDirectorySync(path.join(agentsDir, a)),
      );
      if (agents.length > 0) {
        console.log(`  ${BOLD}Personal Agents:${RESET}`);
        for (const agent of agents) {
          console.log(`    🤖 ${agent}`);
        }
        console.log();
      }
    }
  } else {
    console.log(`  ${DIM}No personal squad found. Run "squad init --global" first.${RESET}\n`);
  }
}

async function handleLocal(cwd: string): Promise<void> {
  const personalDir = resolvePersonalSquadDir();
  const projectKey = deriveProjectKey(cwd);
  const projectStateDir = resolveProjectStateDir(personalDir, projectKey);

  console.log(`\n${BOLD}Squad Context — Project: ${projectKey}${RESET}\n`);

  if (!projectStateDir || !storage.existsSync(projectStateDir)) {
    console.log(`  ${DIM}No project partition found for "${projectKey}".${RESET}`);
    console.log(`  ${DIM}Enable with: squad init --global --project-aware${RESET}\n`);
    return;
  }

  printSection('Project Skills', path.join(projectStateDir, 'skills'));

  // Show agent history
  const agentsDir = path.join(projectStateDir, 'agents');
  if (storage.existsSync(agentsDir)) {
    const agents = storage.listSync(agentsDir).filter(
      a => storage.isDirectorySync(path.join(agentsDir, a)),
    );
    if (agents.length > 0) {
      console.log(`  ${BOLD}Agent History:${RESET}`);
      for (const agent of agents) {
        const historyPath = path.join(agentsDir, agent, 'history.md');
        if (storage.existsSync(historyPath)) {
          const content = storage.readSync(historyPath) ?? '';
          const lines = content.split('\n').filter(l => l.trim()).length;
          console.log(`    📝 ${agent} (${lines} lines)`);
        } else {
          console.log(`    ${DIM}📁 ${agent} (no history yet)${RESET}`);
        }
      }
      console.log();
    }
  }
}

function printSection(title: string, dir: string, subdir?: string): void {
  const targetDir = subdir ? path.join(dir, subdir) : dir;

  if (!storage.existsSync(targetDir)) {
    console.log(`  ${BOLD}${title}:${RESET} ${DIM}none${RESET}`);
    return;
  }

  const skills = loadSkillsFromDirectory(targetDir);
  if (skills.length === 0) {
    console.log(`  ${BOLD}${title}:${RESET} ${DIM}none${RESET}`);
  } else {
    console.log(`  ${BOLD}${title}:${RESET} ${skills.length} skill(s)`);
    for (const s of skills) {
      console.log(`    🔧 ${s.name} ${DIM}(${s.domain})${RESET}`);
    }
  }
}
