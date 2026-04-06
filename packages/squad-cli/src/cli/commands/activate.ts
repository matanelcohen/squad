/**
 * squad activate <name> — generate .github/agents/<name>.agent.md for a named squad.
 *
 * This allows `copilot --agent <name>` to discover and use the named squad.
 * The agent file is added to .git/info/exclude so it's never committed.
 *
 * Usage:
 *   squad activate gaia-squad          Generate .github/agents/gaia-squad.agent.md
 *   squad activate gaia-squad --off    Remove the agent file
 *   squad activate --list              List all available squads
 *
 * @module cli/commands/activate
 */

import path from 'node:path';
import {
  resolveNamedSquadDir,
  listNamedSquads,
  resolveGlobalSquadPath,
  FSStorageProvider,
} from '@bradygaster/squad-sdk';
import { fatal } from '../core/errors.js';

const storage = new FSStorageProvider();

const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';
const GREEN = '\x1b[32m';
const DIM = '\x1b[2m';
const CYAN = '\x1b[36m';
const YELLOW = '\x1b[33m';

/**
 * Run the activate command.
 *
 * @param cwd  - Current working directory (project root).
 * @param args - Command-line arguments after 'activate'.
 */
export async function runActivate(cwd: string, args: string[]): Promise<void> {
  if (args.includes('--list') || args[0] === 'list') {
    return handleList();
  }

  const squadName = args.find(a => !a.startsWith('--'));
  if (!squadName) {
    showUsage();
    return;
  }

  const isOff = args.includes('--off');

  if (isOff) {
    return handleDeactivate(cwd, squadName);
  }

  return handleActivate(cwd, squadName);
}

function showUsage(): void {
  console.log(`
${BOLD}Usage:${RESET}

  ${CYAN}squad activate${RESET} <name>          Activate a named squad in this repo
  ${CYAN}squad activate${RESET} <name> --off    Deactivate (remove agent file)
  ${CYAN}squad activate --list${RESET}          List all available squads

${DIM}After activating, use: copilot --agent <name> --yolo${RESET}
  `);
}

async function handleActivate(cwd: string, squadName: string): Promise<void> {
  // Resolve the named squad
  const squadDir = resolveNamedSquadDir(squadName);
  if (!squadDir) {
    fatal(
      `Squad "${squadName}" not found.\n` +
      `   Create it with: squad init --global --name ${squadName}\n` +
      `   Or list available: squad activate --list`,
    );
  }

  // Read the base squad.agent.md template
  const globalDir = resolveGlobalSquadPath();
  const templateSources = [
    path.join(globalDir, '.github', 'agents', 'squad.agent.md'),
    path.join(cwd, '.github', 'agents', 'squad.agent.md'),
  ];

  let templateContent: string | null = null;
  for (const src of templateSources) {
    if (storage.existsSync(src)) {
      templateContent = storage.readSync(src) ?? null;
      break;
    }
  }

  // Fall back to a minimal agent file if no template exists
  if (!templateContent) {
    // Try to find the template from the SDK package
    try {
      const sdkTemplatesDir = path.resolve(
        path.dirname(new URL(import.meta.url).pathname),
        '../../node_modules/@bradygaster/squad-sdk/templates',
      );
      const templatePath = path.join(sdkTemplatesDir, 'squad.agent.md.template');
      if (storage.existsSync(templatePath)) {
        templateContent = storage.readSync(templatePath) ?? null;
      }
    } catch { /* non-fatal */ }
  }

  if (!templateContent) {
    fatal(
      'Could not find squad.agent.md template.\n' +
      '   Run "squad init" in a repo first, or ensure the SDK is installed.',
    );
  }

  // Inject squad name header into the agent file
  const squadHeader = [
    `<!-- squad-name: ${squadName} -->`,
    `<!-- squad-dir: ${squadDir} -->`,
    '',
    `> **Active Squad: ${squadName}**`,
    `> Run \`squad resolve-context --squad ${squadName} --ensure\` at session start.`,
    '',
  ].join('\n');

  // Insert after frontmatter (--- ... ---) or at the top
  let agentContent: string;
  const frontmatterEnd = templateContent.indexOf('---', templateContent.indexOf('---') + 1);
  if (frontmatterEnd !== -1) {
    const afterFrontmatter = frontmatterEnd + 3;
    agentContent = templateContent.slice(0, afterFrontmatter) + '\n\n' + squadHeader + templateContent.slice(afterFrontmatter);
  } else {
    agentContent = squadHeader + templateContent;
  }

  // Write the agent file
  const agentDir = path.join(cwd, '.github', 'agents');
  if (!storage.existsSync(agentDir)) {
    storage.mkdirSync(agentDir, { recursive: true });
  }

  const agentFile = path.join(agentDir, `${squadName}.agent.md`);
  storage.writeSync(agentFile, agentContent);

  // Add to .git/info/exclude
  const gitExclude = path.join(cwd, '.git', 'info', 'exclude');
  const excludeEntry = `.github/agents/${squadName}.agent.md`;
  const excludeDir = path.dirname(gitExclude);

  if (!storage.existsSync(excludeDir)) {
    storage.mkdirSync(excludeDir, { recursive: true });
  }

  let excludeContent = '';
  if (storage.existsSync(gitExclude)) {
    excludeContent = storage.readSync(gitExclude) ?? '';
  }

  if (!excludeContent.includes(excludeEntry)) {
    const block = (excludeContent && !excludeContent.endsWith('\n') ? '\n' : '')
      + `# Squad: ${squadName} agent (local only)\n`
      + excludeEntry + '\n';
    storage.appendSync(gitExclude, block);
  }

  console.log(`${GREEN}${BOLD}✓${RESET} Activated squad "${squadName}" in this repo`);
  console.log(`  ${DIM}Agent file: ${agentFile}${RESET}`);
  console.log(`  ${DIM}Git-excluded (never committed)${RESET}`);
  console.log();
  console.log(`  ${BOLD}Use:${RESET} ${CYAN}copilot --agent ${squadName} --yolo${RESET}`);
  console.log();
}

async function handleDeactivate(cwd: string, squadName: string): Promise<void> {
  const agentFile = path.join(cwd, '.github', 'agents', `${squadName}.agent.md`);

  if (!storage.existsSync(agentFile)) {
    console.log(`${YELLOW}Squad "${squadName}" is not activated in this repo.${RESET}`);
    return;
  }

  storage.deleteSync?.(agentFile);
  console.log(`${GREEN}${BOLD}✓${RESET} Deactivated squad "${squadName}"`);
  console.log(`  ${DIM}Removed: ${agentFile}${RESET}`);
}

async function handleList(): Promise<void> {
  const squads = listNamedSquads();

  console.log(`\n${BOLD}Available Squads${RESET}\n`);

  if (squads.length === 0) {
    console.log(`  ${DIM}No squads found.${RESET}`);
    console.log(`  ${DIM}Create one: squad init --global --name <name>${RESET}`);
    console.log();
    return;
  }

  for (const s of squads) {
    const badges = [
      s.projectAware ? 'project-aware' : null,
      `${s.agentCount} agent${s.agentCount !== 1 ? 's' : ''}`,
    ].filter(Boolean).join(', ');
    console.log(`  ${BOLD}${s.name}${RESET} ${DIM}[${badges}]${RESET}`);
    console.log(`    ${DIM}${s.path}${RESET}`);
    console.log(`    ${DIM}Activate: squad activate ${s.name}${RESET}`);
    console.log(`    ${DIM}Use:      copilot --agent ${s.name} --yolo${RESET}`);
  }
  console.log();
}
