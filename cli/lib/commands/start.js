import fs from 'fs';
import path from 'path';
import { loadConfig, configExists, getInstallationType } from '../config.js';
import { checkDocker, writeDockerConfig, startContainers } from '../docker.js';
import { startServer, isServerRunning, buildApiServerEnv } from '../process-manager.js';
import { isClaudeInstalled, isOpenCodeInstalled, sleep } from '../utils.js';
import { checkClaudeApiServer } from '../network.js';
import { runPrereqChecks } from '../prereqs.js';
import { title, label, warn, muted, ok, fail, field, hint, accent, bullet, spinner } from '../theme.js';

/**
 * Start command - Launch all services
 * @returns {Promise<void>}
 */
export async function startCommand() {
  console.log(title('Starting Claude Phone'));

  // Check if configured
  if (!configExists()) {
    console.log(fail('Configuration not found'));
    console.log(hint('Run "claude-phone setup" first') + '\n');
    process.exit(1);
  }

  // Load config and get installation type
  const config = await loadConfig();
  const installationType = getInstallationType(config);
  const isPiMode = config.deployment?.mode === 'pi-split';
  const typeLabel = installationType === 'api-server'
    ? 'API server'
    : installationType === 'voice-server'
      ? 'Voice server'
      : 'Both (all-in-one)';

  console.log(field('Installation type', typeLabel));
  console.log();

  // Run prerequisite checks for this installation type
  const prereqResult = await runPrereqChecks({ type: installationType });
  if (!prereqResult.success) {
    console.log(`\n${fail('Prerequisites not met')}`);
    console.log(hint('Run "claude-phone setup" to fix') + '\n');
    process.exit(1);
  }

  if (isPiMode) {
    console.log(bullet('Pi split-mode detected') + '\n');
  }

  // Route to type-specific start function
  switch (installationType) {
    case 'api-server':
      await startApiServer(config);
      break;
    case 'voice-server':
      await startVoiceServer(config, isPiMode);
      break;
    case 'both':
    default:
      await startBoth(config, isPiMode);
      break;
  }
}

/**
 * Start API server only
 * @param {object} config - Configuration
 * @returns {Promise<void>}
 */
async function startApiServer(config) {
  // Check Claude CLI only when the Claude backend is selected.
  const aiBackend = config.api?.aiBackend || 'ollama';
  if (aiBackend === 'claude' && !(await isClaudeInstalled())) {
    console.log(warn('Claude CLI not found'));
    console.log(hint('Install from: https://claude.com/download') + '\n');
  } else if (aiBackend === 'opencode' && !(await isOpenCodeInstalled())) {
    console.log(warn('OpenCode CLI not found'));
    console.log(hint('Install from: https://opencode.ai') + '\n');
  }

  // Verify path exists
  if (!fs.existsSync(config.paths.claudeApiServer)) {
    console.log(fail(`Claude API server not found at: ${config.paths.claudeApiServer}`));
    console.log(hint('Update paths in configuration') + '\n');
    process.exit(1);
  }

  // Check if dependencies are installed
  const nodeModulesPath = path.join(config.paths.claudeApiServer, 'node_modules');
  if (!fs.existsSync(nodeModulesPath)) {
    console.log(fail('Dependencies not installed in claude-api-server'));
    console.log();
    console.log(label('Install dependencies:'));
    console.log(accent(`  cd ${config.paths.claudeApiServer} && npm install`));
    console.log();
    process.exit(1);
  }

  // Start claude-api-server
  const startSpinner = spinner('Starting Claude API server...');
  try {
    if (await isServerRunning()) {
      startSpinner.warn('Claude API server already running');
    } else {
      await startServer(
        config.paths.claudeApiServer,
        config.server.claudeApiPort,
        null,
        buildApiServerEnv(config)
      );
      startSpinner.succeed(`Claude API server started on port ${config.server.claudeApiPort}`);
    }
  } catch (error) {
    startSpinner.fail(`Failed to start server: ${error.message}`);
    throw error;
  }

  // Success
  console.log(`\n${ok('API server running')}\n`);
  console.log(label('Service:'));
  console.log(bullet(`Claude API server: ${accent(`http://localhost:${config.server.claudeApiPort}`)}`));
  console.log();
  console.log(muted('Voice servers can connect to this API server.'));
  console.log();
}

/**
 * Start voice server only
 * @param {object} config - Configuration
 * @param {boolean} isPiMode - Is Pi split-mode
 * @returns {Promise<void>}
 */
async function startVoiceServer(config, isPiMode) {
  // Verify voice-app path exists
  if (!fs.existsSync(config.paths.voiceApp)) {
    console.log(fail(`Voice app not found at: ${config.paths.voiceApp}`));
    console.log(hint('Update paths in configuration') + '\n');
    process.exit(1);
  }

  // In Pi mode or voice-server mode, check API server reachability
  const apiServerIp = isPiMode ? config.deployment.pi.macIp : config.deployment.apiServerIp;
  if (apiServerIp) {
    const apiServerUrl = `http://${apiServerIp}:${config.server.claudeApiPort}`;
    const apiSpinner = spinner(`Checking API server at ${apiServerUrl}...`);
    const apiHealth = await checkClaudeApiServer(apiServerUrl);
    if (apiHealth.healthy) {
      apiSpinner.succeed(`API server is healthy at ${apiServerUrl}`);
    } else {
      apiSpinner.warn(`API server not responding at ${apiServerUrl}`);
      console.log(hint('Make sure "claude-phone api-server" is running on your API server') + '\n');
    }
  }

  // Check Docker
  const startSpinner = spinner('Checking Docker...');
  const dockerStatus = await checkDocker();

  if (!dockerStatus.installed || !dockerStatus.running) {
    startSpinner.fail(dockerStatus.error);
    process.exit(1);
  }
  startSpinner.succeed('Docker is ready');

  // Generate Docker config
  startSpinner.start('Generating Docker configuration...');
  try {
    await writeDockerConfig(config);

    // Also write devices.json to voice-app/config
    const devicesPath = path.join(config.paths.voiceApp, 'config', 'devices.json');
    const devicesConfig = {};
    for (const device of config.devices) {
      devicesConfig[device.extension] = device;
    }
    await fs.promises.writeFile(devicesPath, JSON.stringify(devicesConfig, null, 2), { mode: 0o644 });

    startSpinner.succeed('Docker configuration generated');
  } catch (error) {
    startSpinner.fail(`Failed to generate config: ${error.message}`);
    throw error;
  }

  // Start Docker containers
  startSpinner.start('Starting Docker containers...');
  try {
    await startContainers();
    startSpinner.succeed('Docker containers started');
  } catch (error) {
    startSpinner.fail(`Failed to start containers: ${error.message}`);

    if (error.message.includes('port') || error.message.includes('address already in use')) {
      console.log(`\n${warn('Port conflict detected')}\n`);
      console.log(label('Possible causes:'));
      console.log(bullet('3CX SBC is running on the configured port'));
      console.log(bullet('Another service is using the port'));
      console.log();
      console.log(label('Suggested fixes:'));
      console.log(`  1. If 3CX SBC is on port 5060, run ${accent('claude-phone setup')} again`);
      console.log(`  2. Check running containers: ${accent('docker ps')}`);
      console.log(`  3. Stop conflicting services: ${accent('docker compose down')}`);
      console.log();
    }

    throw error;
  }

  // Wait a bit for containers to initialize
  startSpinner.start('Waiting for containers to initialize...');
  await sleep(3000);
  startSpinner.succeed('Containers initialized');

  // Success
  console.log(`\n${ok('Voice server running')}\n`);
  console.log(label('Services:'));
  console.log(bullet('Docker containers: drachtio, freeswitch, voice-app'));
  if (apiServerIp) {
    console.log(bullet(`API server: ${accent(`http://${apiServerIp}:${config.server.claudeApiPort}`)}`));
  }
  console.log(bullet(`Voice app API: ${accent(`http://localhost:${config.server.httpPort}`)}`));
  console.log();
  console.log(muted('Ready to receive calls on:'));
  for (const device of config.devices) {
    console.log(bullet(`${device.name}: extension ${device.extension}`));
  }
  console.log();
}

/**
 * Start both API server and voice server
 * @param {object} config - Configuration
 * @param {boolean} isPiMode - Is Pi split-mode
 * @returns {Promise<void>}
 */
async function startBoth(config, isPiMode) {
  // Verify voice-app path exists
  if (!fs.existsSync(config.paths.voiceApp)) {
    console.log(fail(`Voice app not found at: ${config.paths.voiceApp}`));
    console.log(hint('Update paths in configuration') + '\n');
    process.exit(1);
  }

  // Only check claude-api-server path in standard mode (not Pi mode)
  if (!isPiMode && !fs.existsSync(config.paths.claudeApiServer)) {
    console.log(fail(`Claude API server not found at: ${config.paths.claudeApiServer}`));
    console.log(hint('Update paths in configuration') + '\n');
    process.exit(1);
  }

  // Check if dependencies are installed (not in Pi mode)
  if (!isPiMode) {
    const nodeModulesPath = path.join(config.paths.claudeApiServer, 'node_modules');
    if (!fs.existsSync(nodeModulesPath)) {
      console.log(fail('Dependencies not installed in claude-api-server'));
      console.log();
      console.log(label('Install dependencies:'));
      console.log(accent(`  cd ${config.paths.claudeApiServer} && npm install`));
      console.log();
      process.exit(1);
    }
  }

  // Check Claude CLI only in standard mode and when the Claude backend is selected.
  const aiBackend = config.api?.aiBackend || 'ollama';
  if (!isPiMode && aiBackend === 'claude' && !(await isClaudeInstalled())) {
    console.log(warn('Claude CLI not found'));
    console.log(hint('Install from: https://claude.com/download') + '\n');
  } else if (!isPiMode && aiBackend === 'opencode' && !(await isOpenCodeInstalled())) {
    console.log(warn('OpenCode CLI not found'));
    console.log(hint('Install from: https://opencode.ai') + '\n');
  }

  // In Pi mode, verify API server is reachable
  if (isPiMode) {
    const apiServerUrl = `http://${config.deployment.pi.macIp}:${config.server.claudeApiPort}`;
    const apiSpinner = spinner(`Checking API server at ${apiServerUrl}...`);
    const apiHealth = await checkClaudeApiServer(apiServerUrl);
    if (apiHealth.healthy) {
      apiSpinner.succeed(`API server is healthy at ${apiServerUrl}`);
    } else {
      apiSpinner.warn(`API server not responding at ${apiServerUrl}`);
      console.log(hint('Make sure "claude-phone api-server" is running on your API server') + '\n');
    }
  }

  // Check Docker
  const startSpinner = spinner('Checking Docker...');
  const dockerStatus = await checkDocker();

  if (!dockerStatus.installed || !dockerStatus.running) {
    startSpinner.fail(dockerStatus.error);
    process.exit(1);
  }
  startSpinner.succeed('Docker is ready');

  // Generate Docker config
  startSpinner.start('Generating Docker configuration...');
  try {
    await writeDockerConfig(config);

    // Also write devices.json to voice-app/config
    const devicesPath = path.join(config.paths.voiceApp, 'config', 'devices.json');
    const devicesConfig = {};
    for (const device of config.devices) {
      devicesConfig[device.extension] = device;
    }
    await fs.promises.writeFile(devicesPath, JSON.stringify(devicesConfig, null, 2), { mode: 0o644 });

    startSpinner.succeed('Docker configuration generated');
  } catch (error) {
    startSpinner.fail(`Failed to generate config: ${error.message}`);
    throw error;
  }

  // Start Docker containers
  startSpinner.start('Starting Docker containers...');
  try {
    await startContainers();
    startSpinner.succeed('Docker containers started');
  } catch (error) {
    startSpinner.fail(`Failed to start containers: ${error.message}`);

    // AC25: Detect drachtio port conflict
    if (error.message.includes('port') || error.message.includes('address already in use')) {
      console.log(`\n${warn('Port conflict detected')}\n`);
      console.log(label('Possible causes:'));
      console.log(bullet('3CX SBC is running on the configured port'));
      console.log(bullet('Another service is using the port'));
      console.log();
      console.log(label('Suggested fixes:'));
      console.log(`  1. If 3CX SBC is on port 5060, run ${accent('claude-phone setup')} again`);
      console.log(`  2. Check running containers: ${accent('docker ps')}`);
      console.log(`  3. Stop conflicting services: ${accent('docker compose down')}`);
      console.log();
    }

    throw error;
  }

  // Wait a bit for containers to initialize
  startSpinner.start('Waiting for containers to initialize...');
  await sleep(3000);
  startSpinner.succeed('Containers initialized');

  // Start claude-api-server (only in standard mode - Pi mode uses remote API server)
  if (!isPiMode) {
    startSpinner.start('Starting Claude API server...');
    try {
      if (await isServerRunning()) {
        startSpinner.warn('Claude API server already running');
      } else {
        await startServer(
          config.paths.claudeApiServer,
          config.server.claudeApiPort,
          null,
          buildApiServerEnv(config)
        );
        startSpinner.succeed(`Claude API server started on port ${config.server.claudeApiPort}`);
      }
    } catch (error) {
      startSpinner.fail(`Failed to start server: ${error.message}`);
      throw error;
    }
  }

  // Success
  console.log(`\n${ok('All services running')}\n`);
  console.log(label('Services:'));
  console.log(bullet('Docker containers: drachtio, freeswitch, voice-app'));
  if (isPiMode) {
    console.log(bullet(`API server: ${accent(`http://${config.deployment.pi.macIp}:${config.server.claudeApiPort}`)}`));
  } else {
    console.log(bullet(`Claude API server: ${accent(`http://localhost:${config.server.claudeApiPort}`)}`));
  }
  console.log(bullet(`Voice app API: ${accent(`http://localhost:${config.server.httpPort}`)}`));
  console.log();
  console.log(muted('Ready to receive calls on:'));
  for (const device of config.devices) {
    console.log(bullet(`${device.name}: extension ${device.extension}`));
  }
  console.log();
}
