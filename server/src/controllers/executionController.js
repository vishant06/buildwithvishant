import { executionLanguages } from '../config/playgroundLanguages.js';
import { buildProjectRequest } from '../utils/executionPayload.js';
import { ExecutorError, callExecutor } from '../services/codeRunner.js';
import { WorkspaceError } from '../utils/workspaceCore.js';

const MAX_CODE_LENGTH = 100_000;
const MAX_INPUT_LENGTH = 20_000;

export const execute = async (req, res) => {
  const language = String(req.body.language || '');
  const stdin = String(req.body.stdin || '');

  const config = executionLanguages[language];

  if (!config) {
    return res.status(400).json({
      message: 'This language is not supported by the execution service.'
    });
  }

  if (stdin.length > MAX_INPUT_LENGTH) {
    return res.status(400).json({
      message: 'Code or standard input is too large.'
    });
  }

  // Two request shapes:
  //  - project:  { language, files: [{ path, content }], entryFile?, stdin }
  //  - classic:  { language, code, stdin }  (older clients and the mobile app)
  let files;
  let extra = {};
  let entry = config.filename;

  if (Array.isArray(req.body.files)) {
    try {
      const project = buildProjectRequest(config, language, req.body);
      files = project.payload.files;
      entry = project.entry;
      extra = Object.fromEntries(
        Object.entries(project.payload).filter(([key]) => key !== 'files')
      );
    } catch (error) {
      if (error instanceof WorkspaceError) {
        return res.status(422).json({
          message: error.message,
          errors: error.details || undefined
        });
      }
      console.error('Project payload error:', error);
      return res.status(400).json({ message: 'The project could not be read.' });
    }
  } else {
    const code = String(req.body.code || '');

    if (!code.trim() || code.length > MAX_CODE_LENGTH) {
      return res.status(400).json({
        message: 'Code or standard input is too large.'
      });
    }

    files = [{ name: config.filename, content: code }];
  }

  try {
    // the executor call itself lives in services/codeRunner.js (shared with the Code League judge)
    const result = await callExecutor({ config, files, extra, stdin });

    return res.json({
      success: result.success,
      stdout: result.stdout,
      stderr: result.stderr,
      compileOutput: result.compileOutput,
      status: result.status,
      time: result.time,
      memory: result.memory,
      message: result.message,
      entry
    });
  } catch (error) {
    if (error instanceof ExecutorError && error.status !== 502) return res.status(error.status).json({ message: error.message });
    if (error instanceof ExecutorError && error.provider) return res.status(502).json({ message: error.message, provider: error.provider });
    console.error('Execution error:', error);
    return res.status(502).json({ message: error.message || 'Unable to reach the execution service.' });
  }
};