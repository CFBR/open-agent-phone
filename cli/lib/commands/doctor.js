import { spawn } from 'child_process';
import axios from 'axios';
import { loadConfig, configExists, getInstallationType } from '../config.js';
import { checkDocker, getContainerStatus } from '../docker.js';
import { isServerRunning, getServerPid } from '../process-manager.js';
import { validateElevenLabsKey, validateOpenRouterKey, validateKokoro, validateOpenAITts } from '../validators.js';
import { isReachable, checkClaudeApiServer as checkClaudeApiHealth } from '../network.js';
import { checkPort } from '../port-check.js';
import { title, field, muted, ok, fail, warn, hint, spinner } from '../theme.js';

/**
 * Check if Claude CLI is installed
 * @returns {Promise<{installed: boolean, version?: string, error?: string}>}
 */
async function checkClaudeCLI() {
  return new Promise((resolve) => {
    const child = spawn('claude', ['--version'], {
      stdio: 'pipe'
    });

    let output = '';
    child.stdout.on('data', (data) => {
      output += data.toString();
    });

    child.stderr.on('data', (data) => {
      output += data.toString();
    });

    child.on('close', (code) => {
      if (code === 0) {
        // Extract version from output
        const versionMatch = output.match(/(\d+\.\d+\.\d+)/);
        resolve({
          installed: true,
          version: versionMatch ? versionMatch[1] : 'unknown'
        });
      } else {
        resolve({
          installed: false,
          error: 'Claude CLI not found in PATH'
        });
      }
    });

    child.on('error', () => {
      resolve({
        installed: false,
        error: 'Claude CLI not found'
      });
    });
  });
}

/**
 * Check if the OpenCode CLI is installed.
 * @returns {Promise<{installed: boolean, version?: string, error?: string}>}
 */
async function checkOpenCodeCLI() {
  return new Promise((resolve) => {
    const child = spawn('opencode', ['--version'], { stdio: 'pipe' });
    let output = '';
    child.stdout.on('data', (data) => { output += data.toString(); });
    child.stderr.on('data', (data) => { output += data.toString(); });
    child.on('close', (code) => {
      if (code === 0) {
        const match = output.match(/(\d+\.\d+\.\d+)/);
        resolve({ installed: true, version: match ? match[1] : 'unknown' });
      } else {
        resolve({ installed: false, error: 'OpenCode CLI not found in PATH' });
      }
    });
    child.on('error', () => {
      resolve({ installed: false, error: 'OpenCode CLI not found' });
    });
  });
}

/**
 * Check ElevenLabs API connectivity
 * @param {string} apiKey - ElevenLabs API key
 * @returns {Promise<{connected: boolean, error?: string}>}
 */
async function checkElevenLabsAPI(apiKey) {
  try {
    const result = await validateElevenLabsKey(apiKey);
    if (result.valid) {
      return { connected: true };
    } else {
      return { connected: false, error: result.error };
    }
  } catch (error) {
    return { connected: false, error: error.message };
  }
}

/**
 * Check OpenRouter API connectivity
 * @param {string} apiKey - OpenRouter API key
 * @returns {Promise<{connected: boolean, error?: string}>}
 */
async function checkOpenRouterAPI(apiKey) {
  try {
    const result = await validateOpenRouterKey(apiKey);
    if (result.valid) {
      return { connected: true };
    } else {
      return { connected: false, error: result.error };
    }
  } catch (error) {
    return { connected: false, error: error.message };
  }
}

/**
 * Check if voice-app container is running
 * @returns {Promise<{running: boolean, error?: string}>}
 */
async function checkVoiceApp() {
  const containers = await getContainerStatus();
  const voiceApp = containers.find(c => c.name.includes('voice-app'));

  if (!voiceApp) {
    return {
      running: false,
      error: 'Container not found'
    };
  }

  const isRunning = voiceApp.status.toLowerCase().includes('up') ||
                    voiceApp.status.toLowerCase().includes('running');

  if (!isRunning) {
    return {
      running: false,
      error: `Container status: ${voiceApp.status}`
    };
  }

  return { running: true };
}

/**
 * Check if claude-api-server is running
 * @param {number} port - Port to check
 * @returns {Promise<{running: boolean, pid?: number, healthy?: boolean, error?: string}>}
 */
async function checkClaudeAPIServer(port) {
  const running = await isServerRunning();

  if (!running) {
    return {
      running: false,
      error: 'Process not running'
    };
  }

  const pid = getServerPid();

  // Try HTTP health check
  try {
    const response = await axios.get(`http://localhost:${port}/health`, {
      timeout: 5000
    });

    if (response.status === 200) {
      return {
        running: true,
        pid,
        healthy: true
      };
    } else {
      return {
        running: true,
        pid,
        healthy: false,
        error: `Health check returned status ${response.status}`
      };
    }
  } catch (error) {
    return {
      running: true,
      pid,
      healthy: false,
      error: 'Health endpoint not responding'
    };
  }
}

/**
 * Doctor command - Run health checks
 * @returns {Promise<void>}
 */
export async function doctorCommand() {
  console.log(title('Claude Phone health check'));

  if (!configExists()) {
    console.log(fail('Not configured'));
    console.log(hint('Run "claude-phone setup" first') + '\n');
    process.exit(1);
  }

  const config = await loadConfig();
  const installationType = getInstallationType(config);
  const isPiSplit = config.deployment && config.deployment.mode === 'pi-split';
  const typeLabel = installationType === 'api-server'
    ? 'API server'
    : installationType === 'voice-server'
      ? 'Voice server'
      : 'Both (all-in-one)';

  console.log(field('Installation type', typeLabel));
  console.log();

  const checks = [];
  let passedCount = 0;

  // Run type-appropriate checks
  if (installationType === 'api-server') {
    const result = await runApiServerChecks(config);
    checks.push(...result.checks);
    passedCount += result.passedCount;
  } else if (installationType === 'voice-server') {
    const result = await runVoiceServerChecks(config, isPiSplit);
    checks.push(...result.checks);
    passedCount += result.passedCount;
  } else {
    // Both - run all checks
    const apiResult = await runApiServerChecks(config);
    checks.push(...apiResult.checks);
    passedCount += apiResult.passedCount;

    const voiceResult = await runVoiceServerChecks(config, isPiSplit);
    checks.push(...voiceResult.checks);
    passedCount += voiceResult.passedCount;
  }

  // Summary
  console.log(`\n${muted(`${passedCount}/${checks.length} checks passed`)}\n`);

  if (passedCount === checks.length) {
    console.log(`${ok('All systems operational')}\n`);
    process.exit(0);
  } else if (passedCount > checks.length / 2) {
    console.log(`${warn('Some issues detected. Review the failures above.')}\n`);
    process.exit(1);
  } else {
    console.log(`${fail('Multiple failures detected. Fix the issues above before using Claude Phone.')}\n`);
    process.exit(1);
  }
}

/**
 * Run API server health checks
 * @param {object} config - Configuration
 * @returns {Promise<{checks: Array, passedCount: number}>}
 */
async function runApiServerChecks(config) {
  const checks = [];
  let passedCount = 0;

  const aiBackend = config.api?.aiBackend || 'ollama';

  // Check the configured AI backend, not Claude CLI unconditionally.
  if (aiBackend === 'claude') {
    const claudeSpinner = spinner('Checking Claude CLI...');
    const claudeResult = await checkClaudeCLI();
    if (claudeResult.installed) {
      claudeSpinner.succeed(`Claude CLI installed (v${claudeResult.version})`);
      passedCount++;
    } else {
      claudeSpinner.fail(`Claude CLI not found: ${claudeResult.error}`);
      console.log(hint('Install Claude CLI: npm install -g @anthropic-ai/claude') + '\n');
    }
    checks.push({ name: 'Claude CLI', passed: claudeResult.installed });
  } else if (aiBackend === 'ollama') {
    const ollamaSpinner = spinner('Checking Ollama...');
    const ollamaUrl = config.api?.ollamaUrl || 'http://127.0.0.1:11434';
    try {
      const response = await axios.get(`${ollamaUrl.replace(/\/$/, '')}/api/version`, { timeout: 5000 });
      ollamaSpinner.succeed(`Ollama connected (${response.data?.version || 'unknown version'})`);
      passedCount++;
      checks.push({ name: 'Ollama', passed: true });
    } catch (error) {
      ollamaSpinner.fail(`Ollama not reachable at ${ollamaUrl}: ${error.message}`);
      console.log(hint('Start Ollama or switch AI_BACKEND in ~/.claude-phone/config.json') + '\n');
      checks.push({ name: 'Ollama', passed: false });
    }
  } else if (aiBackend === 'opencode') {
    const opencodeSpinner = spinner('Checking OpenCode CLI...');
    const opencodeResult = await checkOpenCodeCLI();
    if (opencodeResult.installed) {
      opencodeSpinner.succeed(`OpenCode CLI installed (v${opencodeResult.version})`);
      passedCount++;
    } else {
      opencodeSpinner.fail(`OpenCode CLI not found: ${opencodeResult.error}`);
      console.log(hint('Install OpenCode: curl -fsSL https://opencode.ai/install | bash'));
      console.log(hint('Then run: opencode auth login'));
      console.log();
    }
    checks.push({ name: 'OpenCode CLI', passed: opencodeResult.installed });
  } else {
    const backendSpinner = spinner(`Checking AI backend (${aiBackend})...`);
    backendSpinner.info(`AI backend configured: ${aiBackend}`);
    passedCount++;
    checks.push({ name: `AI backend (${aiBackend})`, passed: true });
  }

  // Check local Claude API server
  const apiServerSpinner = spinner('Checking Claude API server...');
  const apiServerResult = await checkClaudeAPIServer(config.server.claudeApiPort);
  if (apiServerResult.running && apiServerResult.healthy) {
    apiServerSpinner.succeed(`Claude API server running (PID: ${apiServerResult.pid})`);
    passedCount++;
  } else if (apiServerResult.running && !apiServerResult.healthy) {
    apiServerSpinner.warn(`Claude API server running but unhealthy (PID: ${apiServerResult.pid})`);
    console.log(hint(apiServerResult.error) + '\n');
    passedCount++; // Count as partial pass
  } else {
    apiServerSpinner.fail(`Claude API server not running: ${apiServerResult.error}`);
    console.log(hint('Run "claude-phone start" to launch services') + '\n');
  }
  checks.push({ name: 'Claude API server', passed: apiServerResult.running });

  return { checks, passedCount };
}

/**
 * Run voice server health checks
 * @param {object} config - Configuration
 * @param {boolean} isPiSplit - Is Pi split mode
 * @returns {Promise<{checks: Array, passedCount: number}>}
 */
async function runVoiceServerChecks(config, isPiSplit) {
  const checks = [];
  let passedCount = 0;

  // Check Docker
  const dockerSpinner = spinner('Checking Docker...');
  const dockerResult = await checkDocker();
  if (dockerResult.installed && dockerResult.running) {
    dockerSpinner.succeed('Docker is running');
    passedCount++;
  } else {
    dockerSpinner.fail(`Docker check failed: ${dockerResult.error}`);
    console.log(hint('Install Docker Desktop from https://www.docker.com/products/docker-desktop') + '\n');
  }
  checks.push({ name: 'Docker', passed: dockerResult.installed && dockerResult.running });

  // Check ElevenLabs API (only if configured)
  if (config.api && config.api.elevenlabs && config.api.elevenlabs.apiKey) {
    const elevenLabsSpinner = spinner('Checking ElevenLabs API...');
    const elevenLabsResult = await checkElevenLabsAPI(config.api.elevenlabs.apiKey);
    if (elevenLabsResult.connected) {
      elevenLabsSpinner.succeed('ElevenLabs API connected');
      passedCount++;
    } else {
      elevenLabsSpinner.fail(`ElevenLabs API failed: ${elevenLabsResult.error}`);
      console.log(hint('Check your API key in ~/.claude-phone/config.json') + '\n');
    }
    checks.push({ name: 'ElevenLabs API', passed: elevenLabsResult.connected });
  }

  // Check OpenRouter API (only if configured)
  if (config.api && config.api.openrouter && config.api.openrouter.apiKey) {
    const openRouterSpinner = spinner('Checking OpenRouter API...');
    const openRouterResult = await checkOpenRouterAPI(config.api.openrouter.apiKey);
    if (openRouterResult.connected) {
      openRouterSpinner.succeed('OpenRouter API connected');
      passedCount++;
    } else {
      openRouterSpinner.fail(`OpenRouter API failed: ${openRouterResult.error}`);
      console.log(hint('Check your API key in ~/.claude-phone/config.json') + '\n');
    }
    checks.push({ name: 'OpenRouter API', passed: openRouterResult.connected });
  }

  // Check local TTS engine (only if configured)
  if (config.api?.ttsProvider === 'kokoro') {
    const kokoroSpinner = spinner('Checking Kokoro TTS...');
    const kokoroUrl = config.api.kokoroUrl || 'http://127.0.0.1:8880';
    const kokoroResult = await validateKokoro(kokoroUrl);
    if (kokoroResult.valid) {
      kokoroSpinner.succeed(`Kokoro TTS connected at ${kokoroUrl}`);
      passedCount++;
    } else {
      kokoroSpinner.fail(`Kokoro TTS failed: ${kokoroResult.error}`);
      console.log(hint('Start the kokoro-tts container or switch TTS_PROVIDER') + '\n');
    }
    checks.push({ name: 'Kokoro TTS', passed: kokoroResult.valid });
  }

  // Check OpenAI-compatible TTS providers (OpenAI, OpenRouter, Nano-GPT, custom)
  if (['openai', 'openrouter', 'nanogpt', 'custom'].includes(config.api?.ttsProvider)) {
    const ttsSpinner = spinner(`Checking ${config.api.ttsProvider} TTS...`);
    const ttsResult = await validateOpenAITts({
      baseUrl: config.api.ttsBaseUrl,
      apiKey: config.api.ttsApiKey,
      model: config.api.ttsModel,
      voice: config.api.ttsVoice,
      format: config.api.ttsFormat
    });
    if (ttsResult.valid) {
      ttsSpinner.succeed(`${config.api.ttsProvider} TTS endpoint connected`);
      passedCount++;
    } else {
      ttsSpinner.fail(`${config.api.ttsProvider} TTS failed: ${ttsResult.error}`);
      console.log(hint('Check TTS_BASE_URL, TTS_MODEL, and TTS_API_KEY') + '\n');
    }
    checks.push({ name: `${config.api.ttsProvider} TTS`, passed: ttsResult.valid });
  }

  // Check Voice-app container
  const voiceAppSpinner = spinner('Checking voice-app container...');
  const voiceAppResult = await checkVoiceApp();
  if (voiceAppResult.running) {
    voiceAppSpinner.succeed('Voice-app container running');
    passedCount++;
  } else {
    voiceAppSpinner.fail(`Voice-app container not running: ${voiceAppResult.error}`);
    console.log(hint('Run "claude-phone start" to launch services') + '\n');
  }
  checks.push({ name: 'Voice-app container', passed: voiceAppResult.running });

  // Check API server reachability (voice-server mode)
  if (isPiSplit) {
    // Pi-split mode: Check API server IP reachability
    const apiIpSpinner = spinner('Checking API server IP reachability...');
    const apiServerIp = config.deployment.pi.macIp;
    const apiServerPort = config.server.claudeApiPort;
    const apiServerReachable = await isReachable(apiServerIp, apiServerPort);

    if (apiServerReachable) {
      apiIpSpinner.succeed(`API server IP reachable (${apiServerIp})`);
      passedCount++;
    } else {
      apiIpSpinner.fail(`API server IP not reachable: ${apiServerIp}`);
      console.log(hint('Check network connection between Pi and API server') + '\n');
    }
    checks.push({ name: 'API server IP reachability', passed: apiServerReachable });

    // Check Claude API server on remote server
    const apiServerSpinner = spinner('Checking Claude API server...');
    const apiUrl = `http://${apiServerIp}:${config.server.claudeApiPort}`;
    const apiHealth = await checkClaudeApiHealth(apiUrl);

    if (apiHealth.healthy) {
      apiServerSpinner.succeed(`Claude API server healthy at ${apiUrl}`);
      passedCount++;
    } else {
      apiServerSpinner.fail('Claude API server not responding');
      console.log(hint('Run "claude-phone api-server" on your API server') + '\n');
    }
    checks.push({ name: 'Claude API server (remote)', passed: apiHealth.healthy });

    // Check drachtio port availability
    const drachtioPort = config.deployment.pi.drachtioPort || 5060;
    const drachtioSpinner = spinner(`Checking drachtio port ${drachtioPort}...`);
    const drachtioPortCheck = await checkPort(drachtioPort);

    if (drachtioPortCheck.inUse) {
      if (drachtioPort === 5070) {
        drachtioSpinner.succeed(`Port ${drachtioPort} in use (expected - drachtio running)`);
        passedCount++;
      } else {
        drachtioSpinner.warn(`Port ${drachtioPort} in use (may conflict)`);
        passedCount++; // Partial pass
      }
    } else {
      drachtioSpinner.succeed(`Port ${drachtioPort} available`);
      passedCount++;
    }
    checks.push({ name: `Drachtio port ${drachtioPort}`, passed: true });
  } else if (config.deployment && config.deployment.apiServerIp) {
    // Voice server mode (non-Pi): Check remote API server
    const apiServerIp = config.deployment.apiServerIp;
    const apiServerSpinner = spinner('Checking remote API server...');
    const apiUrl = `http://${apiServerIp}:${config.server.claudeApiPort}`;
    const apiHealth = await checkClaudeApiHealth(apiUrl);

    if (apiHealth.healthy) {
      apiServerSpinner.succeed(`API server healthy at ${apiUrl}`);
      passedCount++;
    } else {
      apiServerSpinner.fail('API server not responding');
      console.log(hint('Run "claude-phone api-server" on your API server') + '\n');
    }
    checks.push({ name: 'API server (remote)', passed: apiHealth.healthy });
  }

  return { checks, passedCount };
}
