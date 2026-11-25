import { executionLanguages } from '../config/playgroundLanguages.js';
import { buildProjectRequest } from '../utils/executionPayload.js';

// The ONE place that talks to the sandboxed executor (PISTON_URL: a Piston-compatible service, or the Cloudflare
// Worker in front of it). The Playground's /execute endpoint and the Code League judge both go through here, so
// there is a single integration to configure and a single set of limits to reason about.
export class ExecutorError extends Error {
  constructor(status, message, provider) {
    super(message);
    this.name = 'ExecutorError';
    this.status = status;
    this.provider = provider;
  }
}

// Judge0-style status ids: 3 ok, 5 time limit, 6 compile error, 7-12 runtime errors, 13 internal error.
const fromPiston = (data) => {
  const compile = data.compile;
  const run = data.run || {};
  if (compile && compile.code !== 0) return { stdout: '', stderr: compile.stderr || '', compile_output: compile.output || compile.stderr || '', status: { id: 6, description: 'Compilation Error' }, time: null, memory: null };
  const killed = run.signal === 'SIGKILL' || run.signal === 'SIGXCPU';
  const id = killed ? 5 : run.code === 0 || run.code === undefined ? 3 : 11;
  return { stdout: run.stdout || '', stderr: run.stderr || '', compile_output: '', status: { id, description: killed ? 'Time Limit Exceeded' : id === 3 ? 'Accepted' : 'Runtime Error' }, time: run.cpu_time != null ? run.cpu_time / 1000 : run.wall_time != null ? run.wall_time / 1000 : null, memory: run.memory != null ? Math.round(run.memory / 1024) : null };
};

// -> { statusId, success, stdout, stderr, compileOutput, status, time, memory, message }   (throws ExecutorError)
export const callExecutor = async ({ config, files, extra = {}, stdin = '', runTimeoutMs = 3_000, runMemoryBytes = 67_108_864, timeoutMs = 12_000, fetchImpl = fetch }) => {
  const baseUrl = (process.env.PISTON_URL || '').replace(/\/$/, '');
  if (!baseUrl) throw new ExecutorError(503, 'Code execution is not configured. Set PISTON_URL on the server.');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (process.env.PISTON_TOKEN) headers.Authorization = `Bearer ${process.env.PISTON_TOKEN}`;
    const response = await fetchImpl(baseUrl, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        language: config.runtime,
        version: '*',
        files,
        ...extra,
        stdin,
        compile_timeout: 8_000,
        run_timeout: runTimeoutMs,
        compile_cpu_time: 8_000,
        run_cpu_time: runTimeoutMs,
        compile_memory_limit: 134_217_728,
        run_memory_limit: runMemoryBytes
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new ExecutorError(502, data.message || 'The execution provider rejected the request.', data);

    // Cloudflare Worker: { judge0Response: { stdout, stderr, compile_output, status: { id, description }, time, memory, message } }
    const result = data.judge0Response || (data.run ? fromPiston(data) : data);
    const statusId = result.status?.id;
    return {
      statusId,
      success: statusId === 3,
      stdout: result.stdout || '',
      stderr: result.stderr || '',
      compileOutput: result.compile_output || '',
      status: result.status?.description || 'error',
      time: result.time ?? null,
      memory: result.memory ?? null,
      message: result.message || ''
    };
  } catch (error) {
    if (error instanceof ExecutorError) throw error;
    throw new ExecutorError(502, error.name === 'AbortError' ? 'The execution service timed out.' : 'Unable to reach the execution service.');
  } finally {
    clearTimeout(timer);
  }
};

// Runs ONE source file (what a Code League submission is) exactly like the Playground's project mode would.
export const runCode = async ({ language, code, stdin = '', timeLimitMs = 2_000, memoryLimitMb = 128, fetchImpl }) => {
  const config = executionLanguages[language];
  if (!config) throw new ExecutorError(400, 'This language is not supported by the execution service.');
  const project = buildProjectRequest(config, language, { files: [{ path: config.filename, type: 'file', content: code }] });
  const extra = Object.fromEntries(Object.entries(project.payload).filter(([key]) => key !== 'files'));
  return callExecutor({
    config,
    files: project.payload.files,
    extra,
    stdin,
    runTimeoutMs: Math.min(10_000, Math.max(1_000, timeLimitMs + 1_000)),
    runMemoryBytes: Math.round(memoryLimitMb * 1024 * 1024),
    fetchImpl
  });
};
