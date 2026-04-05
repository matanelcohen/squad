/**
 * squad promote / demote — move knowledge between project partitions and global.
 *
 * Usage:
 *   squad promote skill <skill-id> [--from <project-key>]
 *   squad promote learning <agent-name> [--section <section>] [--from <project-key>]
 *   squad demote skill <skill-id>
 *   squad promote list
 *
 * @module cli/commands/promote
 */

import {
  promoteSkill,
  demoteSkill,
  promoteLearning,
  listPromotedSkills,
  deriveProjectKey,
  listProjectPartitions,
} from '@bradygaster/squad-sdk';
import { fatal } from '../core/errors.js';

const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';
const GREEN = '\x1b[32m';
const DIM = '\x1b[2m';
const CYAN = '\x1b[36m';
const YELLOW = '\x1b[33m';

/**
 * Run the promote/demote command.
 *
 * @param args - Command-line arguments after 'promote' or 'demote'.
 * @param cwd  - Current working directory (for deriving default project key).
 * @param isDemote - True when invoked as 'squad demote'.
 */
export async function runPromote(
  args: string[],
  cwd: string,
  isDemote: boolean = false,
): Promise<void> {
  if (isDemote) {
    return handleDemote(args);
  }

  const subcommand = args[0];

  switch (subcommand) {
    case 'skill':
      return handlePromoteSkill(args.slice(1), cwd);
    case 'learning':
      return handlePromoteLearning(args.slice(1), cwd);
    case 'list':
      return handleList();
    default:
      showUsage();
  }
}

function showUsage(): void {
  console.log(`
${BOLD}Usage:${RESET}

  ${CYAN}squad promote skill${RESET} <skill-id> [--from <project-key>]
  ${CYAN}squad promote learning${RESET} <agent-name> [--section <section>] [--from <project-key>]
  ${CYAN}squad promote list${RESET}
  ${CYAN}squad demote skill${RESET} <skill-id>

${DIM}Promotes knowledge from a project partition to global.
Demotes removes knowledge from global (keeps project copy).${RESET}
  `);
}

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

async function handlePromoteSkill(args: string[], cwd: string): Promise<void> {
  const skillId = args.find(a => !a.startsWith('--'));
  if (!skillId) {
    fatal('Missing skill ID. Usage: squad promote skill <skill-id>');
  }

  const projectKey = getArg(args, '--from') ?? deriveProjectKey(cwd);

  try {
    const result = promoteSkill(projectKey, skillId);
    console.log(`${GREEN}${BOLD}✓${RESET} Promoted skill "${skillId}" from project "${projectKey}" to global knowledge`);
    if (result.replaced) {
      console.log(`${YELLOW}  ⚠ Replaced existing global skill${RESET}`);
    }
    console.log(`${DIM}  Path: ${result.destinationPath}${RESET}`);
  } catch (err: any) {
    fatal(err.message);
  }
}

async function handlePromoteLearning(args: string[], cwd: string): Promise<void> {
  const agentName = args.find(a => !a.startsWith('--'));
  if (!agentName) {
    fatal('Missing agent name. Usage: squad promote learning <agent-name>');
  }

  const projectKey = getArg(args, '--from') ?? deriveProjectKey(cwd);
  const section = getArg(args, '--section') ?? 'Learnings';

  try {
    const result = promoteLearning(projectKey, agentName, section);
    console.log(`${GREEN}${BOLD}✓${RESET} Promoted "${section}" from agent "${agentName}" (project: ${projectKey}) to global knowledge`);
    console.log(`${DIM}  Path: ${result.destinationPath}${RESET}`);
  } catch (err: any) {
    fatal(err.message);
  }
}

async function handleDemote(args: string[]): Promise<void> {
  const type = args[0];
  const id = args[1];

  if (type !== 'skill' || !id) {
    console.log(`${BOLD}Usage:${RESET} squad demote skill <skill-id>`);
    return;
  }

  const result = demoteSkill(id);
  if (result.removed) {
    console.log(`${GREEN}${BOLD}✓${RESET} Demoted skill "${id}" from global knowledge`);
    console.log(`${DIM}  Project copies are preserved.${RESET}`);
  } else {
    console.log(`${YELLOW}Skill "${id}" not found in global knowledge.${RESET}`);
  }
}

async function handleList(): Promise<void> {
  const skills = listPromotedSkills();
  const partitions = listProjectPartitions();

  console.log(`\n${BOLD}Global Knowledge${RESET}\n`);

  if (skills.length === 0) {
    console.log(`  ${DIM}No promoted skills yet.${RESET}`);
  } else {
    console.log(`  ${BOLD}Skills:${RESET}`);
    for (const skill of skills) {
      const from = skill.promotedFrom ? ` ${DIM}(from: ${skill.promotedFrom})${RESET}` : '';
      console.log(`    • ${skill.skillId}${from}`);
    }
  }

  console.log();

  if (partitions.length === 0) {
    console.log(`  ${DIM}No project partitions yet.${RESET}`);
  } else {
    console.log(`  ${BOLD}Project Partitions:${RESET}`);
    for (const p of partitions) {
      const badges = [
        p.hasAgents ? 'agents' : null,
        p.hasSkills ? 'skills' : null,
      ].filter(Boolean).join(', ');
      console.log(`    • ${p.projectKey} ${DIM}[${badges || 'empty'}]${RESET}`);
    }
  }

  console.log();
}
