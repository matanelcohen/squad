---
name: Per-Repo Memory Partitioning
description: Route agent memory (history, skills, decisions) to per-repo partitions when using a global/personal squad with projectAware mode
domain: memory, context, knowledge-management
confidence: high
triggers: [history, memory, context, partition, project-aware, global squad, personal squad]
roles: [coordinator, scribe, developer, tester, lead]
source: built-in
---

## Context

When using a global/personal squad (`squad init --global --project-aware`), agent memory is partitioned per repository. This prevents context pollution — a C# expert in Repo A won't leak patterns into Repo B (a Node.js project).

**This skill applies when:** the personal squad has `projectAware: true` in its config. If not set, ignore this skill entirely.

## How It Works

The global squad directory has three zones:

1. **`personal-squad/`** — Agent identity (charters). Always global, never partitioned.
2. **`projects/{project-key}/`** — Per-repo state: history, skills, decisions, logs.
3. **`global-knowledge/`** — Knowledge promoted from any project to be available everywhere.

At runtime, agents see **global + project-specific** context merged. Global loads first, project-specific overlays on top.

## Startup: Resolve Project Context

**Before spawning any agent**, the coordinator MUST resolve the project context:

```
Run: squad resolve-context
```

This outputs JSON like:
```json
{
  "projectAware": true,
  "projectKey": "my-node-api",
  "personalDir": "/Users/me/Library/Application Support/squad/personal-squad",
  "projectStateDir": "/Users/me/Library/Application Support/squad/projects/my-node-api",
  "globalKnowledgeDir": "/Users/me/Library/Application Support/squad/global-knowledge"
}
```

If `projectAware` is `false` or `squad resolve-context` fails, fall back to normal `.squad/` paths.

## Path Routing Rules

When `projectAware` is `true`, use these paths instead of the default `.squad/` paths:

### Reading (merge both sources)

| What | Global Source | Project Source |
|------|-------------|---------------|
| **Charter** | `{personalDir}/agents/{name}/charter.md` | *(charters are always global — never partitioned)* |
| **History** | `{personalDir}/agents/{name}/history.md` | `{projectStateDir}/agents/{name}/history.md` |
| **Skills** | `{personalDir}/skills/` + `{globalKnowledgeDir}/skills/` | `{projectStateDir}/skills/` |
| **Decisions** | `{personalDir}/decisions.md` *(if exists)* | `{projectStateDir}/decisions/` |

**Merge strategy:** Read global first, then project-specific. If both exist, the agent sees both. For skills with the same ID, project version takes priority.

### Writing (always to project partition)

| What | Write To |
|------|----------|
| **History learnings** | `{projectStateDir}/agents/{name}/history.md` |
| **New skills** | `{projectStateDir}/skills/{skill-name}/SKILL.md` |
| **Decisions** | `{projectStateDir}/decisions/{name}-{slug}.md` *(or `.squad/decisions/inbox/` if repo-local squad exists)* |

**Never write project-specific learnings to `{personalDir}/agents/{name}/history.md`** — that's the global history. Write to the project partition.

## Modified Spawn Prompt

When project-aware mode is active, modify the agent spawn prompt:

**Replace:**
```
Read .squad/agents/{name}/history.md (your project knowledge).
```

**With:**
```
Read {personalDir}/agents/{name}/history.md (your global knowledge).
Also read {projectStateDir}/agents/{name}/history.md (your project-specific knowledge for this repo).
```

**Replace:**
```
APPEND to .squad/agents/{name}/history.md under "## Learnings":
```

**With:**
```
APPEND to {projectStateDir}/agents/{name}/history.md under "## Learnings":
```

**For skills, replace:**
```
Check .squad/skills/ for team-level skills.
```

**With:**
```
Check {personalDir}/skills/ for global team skills.
Check {globalKnowledgeDir}/skills/ for promoted global skills.
Check {projectStateDir}/skills/ for project-specific skills.
```

## Creating History Files

If `{projectStateDir}/agents/{name}/history.md` doesn't exist yet (first time this agent works in this repo), create it:

```markdown
# {Name} — Project History ({projectKey})

> Project-specific learnings for {name} in this repository.

## Context

{Describe the project briefly based on what you observe.}

## Learnings

<!-- Project-specific learnings go here -->
```

Also ensure the directory exists: `mkdir -p {projectStateDir}/agents/{name}/`

## Promoting Knowledge

When an agent discovers a pattern that would be useful across ALL projects (not just this one), it should note it:

```
📌 This pattern (e.g., "always use vitest with --reporter=verbose") seems universally useful.
   To promote: `squad promote learning {name} --from {projectKey}`
```

The user (or Ralph) can then decide to promote it.

## Scribe Adjustments

When the Scribe runs its end-of-session routine in project-aware mode:

1. **History writes** go to `{projectStateDir}/agents/{name}/history.md` (not the global history)
2. **Decision inbox** files go to `{projectStateDir}/decisions/` (not `.squad/decisions/inbox/`)
3. **Git commit** — project state files are NOT in the repo's `.squad/`, they're in an external directory. The Scribe should NOT attempt to `git add` them. Instead, the partition is persisted to disk automatically.
4. **History summarization** still applies — but check file size at the project partition path.

## Fallback

If `squad resolve-context` is not available or returns `projectAware: false`:
- Use standard `.squad/` paths (no change from default behavior)
- This skill has no effect
- Do NOT attempt to manually construct global squad paths
