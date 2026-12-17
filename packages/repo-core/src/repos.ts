// Moved from depstorm (now fujin) src/pipeline.ts (2026-12-16) for Kodo; behaviour unchanged.
import type { ProjectInfo } from "./types.js";


/**
 * A unit of git work: every project that shares one repository, plus the
 * standalone case of a project that is not in a repository at all.
 *
 * The pipeline used to treat a project as the unit, which was correct only
 * while a nested project was mistakenly reported as non-git. Once nesting is
 * recognised, two projects in one repository processed one after the other
 * would have the second branch off the fix branch of the first and stack its
 * commit on top. A repository is stashed, branched and committed once.
 */
export interface RepoGroup {
  /** Repository root, or undefined when these projects are not in one */
  gitRoot?: string;
  projects: ProjectInfo[];
}

/** Group projects by repository, preserving discovery order. */
export function groupByRepository(projects: ProjectInfo[]): RepoGroup[] {
  const groups: RepoGroup[] = [];
  const byRoot = new Map<string, RepoGroup>();

  for (const project of projects) {
    if (project.gitRoot === undefined) {
      groups.push({ projects: [project] });
      continue;
    }

    const existing = byRoot.get(project.gitRoot);
    if (existing) {
      existing.projects.push(project);
      continue;
    }

    const group: RepoGroup = { gitRoot: project.gitRoot, projects: [project] };
    byRoot.set(project.gitRoot, group);
    groups.push(group);
  }

  return groups;
}
