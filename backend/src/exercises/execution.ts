import { hiddenTests, privateWindowTests, problem } from './catalog';
import { sourceHash, validateArtifact } from './artifacts';
import { WorkflowError } from '../interviews/contracts';

// Trusted preparation only. This module has no execution/provider adapter.
export const suiteVersion = 'coding-suite-v1';
export function executionSuite(problemId: string, version: number) {
  if (version !== 1 || !['pair-sum', 'longest-unique-window'].includes(problemId)) {
    throw new WorkflowError(409, 'Execution fixture version is unavailable');
  }
  const p = problem('CODING', '', problemId === 'pair-sum' ? 'medium' : 'hard');
  if (!('publicTests' in p)) throw new WorkflowError(409, 'Coding fixtures unavailable');
  const cases = [
    ...p.publicTests!.map(t => ({ ...t, visibility: 'PUBLIC' })),
    ...(problemId === 'pair-sum' ? hiddenTests : privateWindowTests).map(t => ({ ...t, visibility: 'HIDDEN' })),
  ];
  const suite = { problemId, problemVersion: version, suiteVersion, comparatorVersion: 'semantic-v1', cases };
  // Return a fresh copy; callers cannot mutate the catalog or later snapshots.
  return { ...structuredClone(suite), suiteHash: sourceHash(suite) };
}

// Future trusted supervisor comparator. Candidate output never supplies expected values or verdicts.
// This is not an execution result and is not wired to an accepting HTTP endpoint.
export function outputMatches(problemId: string, input: any, expected: unknown, output: unknown): boolean {
  if (problemId === 'longest-unique-window') {
    return Number.isSafeInteger(output) && typeof output === 'number' && output >= 0 && output === expected;
  }
  if (problemId !== 'pair-sum') return false;
  if (expected === null) return output === null;
  if (!Array.isArray(output) || output.length !== 2 || !Array.isArray(input?.values)) return false;
  const [i, j] = output;
  return Number.isSafeInteger(i) && Number.isSafeInteger(j) && i !== j && i >= 0 && j >= 0 &&
    i < input.values.length && j < input.values.length && input.values[i] + input.values[j] === input.target;
}

export function unavailableExecution(artifact: any) {
  const data = validateArtifact(artifact.data, 'CODING');
  if (artifact.kind !== 'CODING' || sourceHash(data) !== artifact.sourceHash) {
    throw new WorkflowError(409, 'Artifact integrity check failed');
  }
  const version = artifact.problem?.version;
  // Catalog v2 adds browser-only languages/templates, not a qualified server
  // runtime. Reuse the unchanged v1 fixture set only for UNAVAILABLE metadata;
  // executionSuite deliberately continues rejecting v2 server execution.
  if (version !== 1 && version !== 2) throw new WorkflowError(409, 'Execution fixture version is unavailable');
  const legacy = executionSuite(artifact.problem?.id, 1);
  const { suiteHash: legacyHash, ...definition } = legacy;
  const suite = version === 1 ? legacy : { ...definition, problemVersion: 2,
    suiteHash: sourceHash({ ...definition, problemVersion: 2 }) };
  // Only fingerprints cross the public event boundary. No private case IDs/inputs/expected values.
  return { status: 'UNAVAILABLE', reason: 'No verified isolated runner is available.',
    policyVersion: 'isolated-runner-v1', problemId: suite.problemId, problemVersion: suite.problemVersion,
    suiteVersion, suiteHash: suite.suiteHash, comparatorVersion: suite.comparatorVersion,
    artifactSourceHash: artifact.sourceHash, language: data.language,
    testVerdict: null, cpuMs: null, memoryBytes: null, wallMs: null, exitCode: null, output: null };
}
