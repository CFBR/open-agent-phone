import { loadConfig, configExists, getInstallationType } from '../config.js';
import { getContainerStatus } from '../docker.js';
import { isServerRunning, getServerPid } from '../process-manager.js';
import { checkClaudeApiServer } from '../network.js';
import { title, label, field, muted, warn, fail, hint, bullet, state } from '../theme.js';

/**
 * Status command - Show service status
 * @returns {Promise<void>}
 */
export async function statusCommand() {
  console.log(title('Claude Phone status'));

  // Check if configured
  if (!configExists()) {
    console.log(fail('Not configured'));
    console.log(hint('Run "claude-phone setup" first') + '\n');
    return;
  }

  const config = await loadConfig();
  const installationType = getInstallationType(config);
  const isPiSplit = config.deployment && config.deployment.mode === 'pi-split';

  // Show installation type
  const typeLabel = installationType === 'api-server'
    ? 'API server'
    : installationType === 'voice-server'
      ? 'Voice server'
      : 'Both (all-in-one)';
  console.log(field('Installation type', typeLabel));
  console.log();

  // Show type-appropriate status
  if (installationType === 'api-server' || installationType === 'both') {
    await showApiServerStatus(config, isPiSplit);
  }

  if (installationType === 'voice-server' || installationType === 'both') {
    await showVoiceServerStatus(config, isPiSplit, installationType);
  }

  console.log();
}

/**
 * Show API server status
 * @param {object} config - Configuration
 * @param {boolean} isPiSplit - Is Pi split mode
 * @returns {Promise<void>}
 */
async function showApiServerStatus(config, isPiSplit) {
  console.log(label('Claude API server:'));

  if (isPiSplit) {
    // Pi-split mode: Check remote API server
    const apiUrl = `http://${config.deployment.pi.macIp}:${config.server.claudeApiPort}`;
    const apiHealth = await checkClaudeApiServer(apiUrl);

    if (apiHealth.healthy) {
      console.log(state(true, `Connected to API server (${config.deployment.pi.macIp}:${config.server.claudeApiPort})`));
      console.log(bullet('Remote API server is healthy', '    '));
    } else {
      console.log(state(false, 'Cannot reach API server'));
      console.log(field('Tried', apiUrl, '    '));
      console.log(hint('Run "claude-phone api-server" on your API server', '    '));
    }
  } else {
    // Standard mode: Check local server
    const serverRunning = await isServerRunning();
    if (serverRunning) {
      const pid = getServerPid();
      console.log(state(true, `Running (PID: ${pid})`));
      console.log(field('Port', config.server.claudeApiPort, '    '));
    } else {
      console.log(state(false, 'Not running'));
    }
  }
  console.log();
}

/**
 * Show voice server status
 * @param {object} config - Configuration
 * @param {boolean} isPiSplit - Is Pi split mode
 * @param {string} installationType - Installation type
 * @returns {Promise<void>}
 */
async function showVoiceServerStatus(config, isPiSplit, installationType) {
  // Docker Containers
  console.log(label('Docker containers:'));
  const containers = await getContainerStatus();

  if (containers.length === 0) {
    console.log(state(false, 'No containers running'));
  } else {
    for (const container of containers) {
      const isRunning = container.status.toLowerCase().includes('up') ||
                        container.status.toLowerCase().includes('running');
      console.log(state(isRunning, `${container.name}: ${container.status}`));
    }
  }
  console.log();

  // Devices
  console.log(label('Configured devices:'));
  if (config.devices && config.devices.length > 0) {
    for (const device of config.devices) {
      console.log(bullet(`${device.name} (extension ${device.extension})`));
    }
  } else {
    console.log(muted('  (none configured)'));
  }
  console.log();

  // Network
  console.log(label('Network:'));
  if (isPiSplit) {
    console.log(field('Deployment mode', 'Pi split'));
    console.log(field('Pi IP', config.server.externalIp));
    console.log(field('API server IP', config.deployment.pi.macIp));
    console.log(field('Drachtio port', config.deployment.pi.drachtioPort));
    if (config.deployment.pi.has3cxSbc) {
      console.log(warnLine('3CX SBC detected (using port 5070)'));
    }
  } else if (installationType === 'voice-server') {
    console.log(field('Deployment mode', 'Voice server'));
    console.log(field('Server IP', config.server.externalIp));
    if (config.deployment.apiServerIp) {
      console.log(field('API server IP', config.deployment.apiServerIp));
    }
  } else {
    console.log(field('Deployment mode', 'Both (all-in-one)'));
    console.log(field('External IP', config.server.externalIp));
  }

  if (config.sip) {
    console.log(field('SIP domain', config.sip.domain));
    console.log(field('SIP registrar', config.sip.registrar));
  }
}

/**
 * Indented warning line for status details.
 * @param {string} text - Warning text
 * @returns {string}
 */
function warnLine(text) {
  return `  ${warn(text)}`;
}
