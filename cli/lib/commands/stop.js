import { loadConfig, configExists, getInstallationType } from '../config.js';
import { stopContainers } from '../docker.js';
import { stopServer, isServerRunning } from '../process-manager.js';
import { title, field, warn, ok, spinner } from '../theme.js';

/**
 * Stop command - Shut down all services
 * @returns {Promise<void>}
 */
export async function stopCommand() {
  console.log(title('Stopping Claude Phone'));

  // Check if configured
  if (!configExists()) {
    console.log(warn('Not configured. Nothing to stop.') + '\n');
    return;
  }

  // Load config and get installation type
  const config = await loadConfig();
  const installationType = getInstallationType(config);
  const typeLabel = installationType === 'api-server'
    ? 'API server'
    : installationType === 'voice-server'
      ? 'Voice server'
      : 'Both (all-in-one)';

  console.log(field('Installation type', typeLabel));
  console.log();

  // Route to type-specific stop function
  switch (installationType) {
    case 'api-server':
      await stopApiServer();
      break;
    case 'voice-server':
      await stopVoiceServer();
      break;
    case 'both':
    default:
      await stopBoth();
      break;
  }

  console.log(`\n${ok('Services stopped')}\n`);
}

/**
 * Stop API server only
 * @returns {Promise<void>}
 */
async function stopApiServer() {
  const stopSpinner = spinner('Stopping Claude API server...');
  try {
    if (await isServerRunning()) {
      await stopServer();
      stopSpinner.succeed('Claude API server stopped');
    } else {
      stopSpinner.info('Claude API server not running');
    }
  } catch (error) {
    stopSpinner.fail(`Failed to stop server: ${error.message}`);
  }
}

/**
 * Stop voice server only
 * @returns {Promise<void>}
 */
async function stopVoiceServer() {
  const stopSpinner = spinner('Stopping Docker containers...');
  try {
    await stopContainers();
    stopSpinner.succeed('Docker containers stopped');
  } catch (error) {
    stopSpinner.fail(`Failed to stop containers: ${error.message}`);
  }
}

/**
 * Stop both API server and voice server
 * @returns {Promise<void>}
 */
async function stopBoth() {
  // Stop claude-api-server
  const stopSpinner = spinner('Stopping Claude API server...');
  try {
    if (await isServerRunning()) {
      await stopServer();
      stopSpinner.succeed('Claude API server stopped');
    } else {
      stopSpinner.info('Claude API server not running');
    }
  } catch (error) {
    stopSpinner.fail(`Failed to stop server: ${error.message}`);
  }

  // Stop Docker containers
  stopSpinner.start('Stopping Docker containers...');
  try {
    await stopContainers();
    stopSpinner.succeed('Docker containers stopped');
  } catch (error) {
    stopSpinner.fail(`Failed to stop containers: ${error.message}`);
  }
}
