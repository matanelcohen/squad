/**
 * squad projects — manage per-repo project state partitions.
 *
 * Usage:
 *   squad projects list              List all project partitions
 *   squad projects info <key>        Show details for a partition
 *   squad projects clean <key>       Remove a partition
 *
 * @module cli/commands/projects
 */

import path from 'node:path';
import {
  listProjectPartitions,
  removeProjectPartition,
  resolveGlobalSquadPath,
  FSStorageProvider,
} from '@bradygaster/squad-sdk';
import { fatal } from '../core/errors.js';

const storage = new FSStorageProvider();

const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';
const GREEN = '\x1b[32m';
const DIM = '\x1b[2m';
const YELLOW = '\x1b[33m';
const CYAN = '\x1b[36m';

/**
 * Run the projects command.
 *
 * @param args - Command-line arguments after 'projects'.
 */
export async function runProjects(args: string[]): Promise<void> {
  const subcommand = args[0] ?? 'list';

  switch (subcommand) {
    case 'list':
      return handleList();
    case 'info':
      return handleInfo(args[1]);
    case 'clean':
      return handleClean(args[1]);
    default:
      showUsage();
  }
}

function showUsage(): void {
  console.log(`
${BOLD}Usage:${RESET}

  ${CYAN}squad projects list${RESET}            List all project partitions
  ${CYAN}squad projects info${RESET} <key>       Show details for a partition
  ${CYAN}squad projects clean${RESET} <key>      Remove a partition
  `);
}

async function handleList(): Promise<void> {
  const partitions = listProjectPartitions();

  console.log(`\n${BOLD}Project Partitions${RESET}\n`);

  if (partitions.length === 0) {
    console.log(`  ${DIM}No project partitions found.${RESET}`);
    console.log(`  ${DIM}Enable with: squad init --global --project-aware${RESET}`);
    console.log();
    return;
  }

  for (const p of partitions) {
    const badges = [
      p.hasAgents ? 'agents' : null,
      p.hasSkills ? 'skills' : null,
    ].filter(Boolean).join(', ');
    console.log(`  ${BOLD}${p.projectKey}${RESET} ${DIM}[${badges || 'empty'}]${RESET}`);
    console.log(`    ${DIM}${p.path}${RESET}`);
  }
  console.log();
}

async function handleInfo(projectKey: string | undefined): Promise<void> {
  if (!projectKey) {
    fatal('Missing project key. Usage: squad projects info <key>');
  }

  const globalDir = resolveGlobalSquadPath();
  const projectDir = path.join(globalDir, 'projects', projectKey);

  if (!storage.existsSync(projectDir)) {
    fatal(`Project partition "${projectKey}" not found.`);
  }

  console.log(`\n${BOLD}Project: ${projectKey}${RESET}\n`);
  console.log(`  ${DIM}Path: ${projectDir}${RESET}\n`);

  // List agents with history
  const agentsDir = path.join(projectDir, 'agents');
  if (storage.existsSync(agentsDir)) {
    const agents = storage.listSync(agentsDir).filter(
      a => storage.isDirectorySync(path.join(agentsDir, a)),
    );
    if (agents.length > 0) {
      console.log(`  ${BOLD}Agents with history:${RESET}`);
      for (const agent of agents) {
        const historyPath = path.join(agentsDir, agent, 'history.md');
        const hasHistory = storage.existsSync(historyPath);
        const icon = hasHistory ? '📝' : '📁';
        console.log(`    ${icon} ${agent}`);
      }
      console.log();
    }
  }

  // List skills
  const skillsDir = path.join(projectDir, 'skills');
  if (storage.existsSync(skillsDir)) {
    const skills = storage.listSync(skillsDir).filter(
      s => storage.isDirectorySync(path.join(skillsDir, s)),
    );
    if (skills.length > 0) {
      console.log(`  ${BOLD}Skills:${RESET}`);
      for (const skill of skills) {
        console.log(`    🔧 ${skill}`);
      }
      console.log();
    }
  }

  // Check decisions
  const decisionsDir = path.join(projectDir, 'decisions');
  if (storage.existsSync(decisionsDir)) {
    const files = storage.listSync(decisionsDir);
    if (files.length > 0) {
      console.log(`  ${BOLD}Decisions:${RESET} ${files.length} file(s)`);
      console.log();
    }
  }
}

async function handleClean(projectKey: string | undefined): Promise<void> {
  if (!projectKey) {
    fatal('Missing project key. Usage: squad projects clean <key>');
  }

  const removed = removeProjectPartition(projectKey);
  if (removed) {
    console.log(`${GREEN}${BOLD}✓${RESET} Removed project partition "${projectKey}"`);
  } else {
    console.log(`${YELLOW}Project partition "${projectKey}" not found.${RESET}`);
  }
}
