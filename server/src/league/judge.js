import { limits } from './config.js';

// Server-side judging. The browser never sends a verdict: it sends code, and everything below runs here.
//  - samples (visible) run first, then the hidden tests, in order; judging stops at the first failure
//  - outputs are compared after line-ending / trailing-space normalisation (so "5\r\n" equals "5")
//  - compile errors, runtime errors, time and memory limits each get their own verdict
//  - an executor outage is an INTERNAL error, never blamed on the person's code and never a rejected answer

export const normalizeOutput = (text) =>
  String(text ?? '').replace(/\r\n?/g, '\n').split('\n').map((line) => line.replace(/[ \t]+$/, '')).join('\n').replace(/\n+$/, '');

const tokens = (text) => normalizeOutput(text).split(/\s+/).filter(Boolean);

export const outputsMatch = (expected, actual, { checker = 'exact', floatTolerance = 1e-6 } = {}) => {
  if (checker === 'tokens') {
    const a = tokens(expected);
    const b = tokens(actual);
    return a.length === b.length && a.every((token, i) => token === b[i]);
  }
  if (checker === 'float') {
    const a = tokens(expected);
    const b = tokens(actual);
    if (a.length !== b.length) return false;
    return a.every((token, i) => {
      const x = Number(token);
      const y = Number(b[i]);
      if (Number.isFinite(x) && Number.isFinite(y)) return Math.abs(x - y) <= floatTolerance * Math.max(1, Math.abs(x));
      return token === b[i];
    });
  }
  return normalizeOutput(expected) === normalizeOutput(actual);
};

const clip = (text, max = 600) => String(text ?? '').slice(0, max);
const MEMORY_HINT = /(MemoryError|OutOfMemory|std::bad_alloc|Cannot allocate memory|heap out of memory|java\.lang\.OutOfMemoryError)/i;

// One executor result -> ok | compile_error | time_limit | memory_limit | runtime_error | internal_error
export const classify = (result, problem) => {
  const id = result.statusId;
  if (id === 6) return { kind: 'compile_error', message: clip(result.compileOutput || result.stderr) };
  if (id === 13 || id === undefined) return { kind: 'internal_error', message: 'The judge could not run this test.' };
  const timeMs = result.time != null ? Math.round(Number(result.time) * 1000) : null;
  const memoryKb = result.memory != null ? Number(result.memory) : null;
  if (id === 5 || (timeMs != null && timeMs > problem.timeLimitMs)) return { kind: 'time_limit', timeMs, memoryKb };
  if ((memoryKb != null && memoryKb > problem.memoryLimitMb * 1024) || MEMORY_HINT.test(result.stderr || '')) return { kind: 'memory_limit', timeMs, memoryKb };
  if (id !== 3) return { kind: 'runtime_error', message: clip(result.stderr || result.message), timeMs, memoryKb };
  return { kind: 'ok', timeMs, memoryKb };
};

const runInChunks = async (tasks, size) => {
  const results = [];
  for (let i = 0; i < tasks.length; i += size) {
    const chunk = await Promise.all(tasks.slice(i, i + size).map((task) => task()));
    results.push(...chunk);
    if (chunk.some((entry) => entry.failed)) break; // later tests would be wasted executor calls
  }
  return results;
};

// problem: { samples, testCases, timeLimitMs, memoryLimitMb, checker, floatTolerance }
// runner:  ({ language, code, stdin, timeLimitMs, memoryLimitMb }) -> executor result (services/codeRunner.js)
// mode 'samples' runs only the visible examples; 'full' also runs the hidden tests.
export const judge = async ({ problem, language, code, runner, mode = 'full', concurrency = limits().judgeConcurrency }) => {
  const samples = (problem.samples || []).map((s, i) => ({ ...s, hidden: false, label: `Sample ${i + 1}` }));
  const hidden = mode === 'full' ? (problem.testCases || []).map((t, i) => ({ ...t, hidden: true, label: `Test ${i + 1}` })) : [];
  const tests = [...samples, ...hidden];
  const summary = { verdict: 'accepted', testsPassed: 0, testsTotal: tests.length, failedTest: null, failedKind: null, timeMs: null, memoryKb: null, message: '', detail: null };
  if (!tests.length) return { ...summary, verdict: 'internal_error', message: 'This problem has no test cases yet.' };

  const tasks = tests.map((test, index) => async () => {
    try {
      const result = await runner({ language, code, stdin: test.input, timeLimitMs: problem.timeLimitMs, memoryLimitMb: problem.memoryLimitMb });
      const outcome = classify(result, problem);
      if (outcome.kind === 'ok' && !outputsMatch(test.output, result.stdout, problem)) {
        return { index, test, failed: true, verdict: 'wrong_answer', timeMs: outcome.timeMs, memoryKb: outcome.memoryKb, actual: result.stdout };
      }
      return { index, test, failed: outcome.kind !== 'ok', verdict: outcome.kind === 'ok' ? 'accepted' : outcome.kind, ...outcome, actual: result.stdout };
    } catch {
      return { index, test, failed: true, verdict: 'internal_error', message: 'The judge could not run this test.' };
    }
  });

  const results = await runInChunks(tasks, Math.max(1, concurrency));
  for (const entry of results) {
    if (entry.timeMs != null) summary.timeMs = Math.max(summary.timeMs ?? 0, entry.timeMs);
    if (entry.memoryKb != null) summary.memoryKb = Math.max(summary.memoryKb ?? 0, entry.memoryKb);
  }
  const failure = results.filter((entry) => entry.failed).sort((a, b) => a.index - b.index)[0];
  summary.testsPassed = results.filter((entry) => !entry.failed && entry.index < (failure ? failure.index : Infinity)).length;
  if (!failure) return summary;

  summary.verdict = failure.verdict === 'accepted' ? 'internal_error' : failure.verdict;
  summary.failedTest = failure.index + 1;
  summary.failedKind = failure.test.hidden ? 'hidden' : 'sample';
  summary.message = failure.message || '';
  // Only VISIBLE samples may show expected vs actual. Hidden tests reveal nothing but their number.
  if (!failure.test.hidden && failure.verdict === 'wrong_answer') summary.detail = { input: failure.test.input, expected: failure.test.output, actual: clip(failure.actual, 1000) };
  return summary;
};
