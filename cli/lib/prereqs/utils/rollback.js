import fs from 'fs';
import path from 'path';
import os from 'os';
import { checkNode } from '../checks/node.js';
import { checkDocker } from '../checks/docker.js';
import { checkCompose } from '../checks/compose.js';
import { title, label, muted, ok, fail, warn, bullet } from '../../theme.js';

/**
 * Get state file path
 * @returns {string} Path to state file
 */
function getStateFile() {
  const configDir = path.join(os.homedir(), '.claude-phone');

  // Ensure config directory exists
  if (!fs.existsSync(configDir)) {
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
  }

  return path.join(configDir, 'prereq-state.json');
}

/**
 * Save current prerequisite state before making changes
 * @param {object} platform - Platform info
 * @returns {Promise<object>} Saved state
 */
export async function saveState(platform) {
  const state = {
    timestamp: Date.now(),
    date: new Date().toISOString(),
    platform: {
      os: platform.os,
      distro: platform.distro,
      arch: platform.arch
    },
    prereqs: {}
  };

  // Check Node.js
  try {
    const nodeCheck = await checkNode(platform);
    state.prereqs.node = {
      installed: nodeCheck.version !== null,
      version: nodeCheck.version,
      passed: nodeCheck.passed
    };
  } catch (error) {
    state.prereqs.node = {
      installed: false,
      version: null,
      error: error.message
    };
  }

  // Check Docker
  try {
    const dockerCheck = await checkDocker(platform);
    state.prereqs.docker = {
      installed: dockerCheck.version !== null,
      version: dockerCheck.version,
      passed: dockerCheck.passed
    };
  } catch (error) {
    state.prereqs.docker = {
      installed: false,
      version: null,
      error: error.message
    };
  }

  // Check Docker Compose
  try {
    const composeCheck = await checkCompose(platform);
    state.prereqs.compose = {
      installed: composeCheck.version !== null,
      version: composeCheck.version,
      variant: composeCheck.variant,
      passed: composeCheck.passed
    };
  } catch (error) {
    state.prereqs.compose = {
      installed: false,
      version: null,
      error: error.message
    };
  }

  // Save to file
  const stateFile = getStateFile();
  fs.writeFileSync(stateFile, JSON.stringify(state, null, 2), { mode: 0o600 });

  console.log(`\n${ok(`Saved prerequisite state to ${stateFile}`)}\n`);

  return state;
}

/**
 * Load saved prerequisite state
 * @returns {object|null} Saved state or null if not found
 */
export function loadState() {
  const stateFile = getStateFile();

  if (!fs.existsSync(stateFile)) {
    return null;
  }

  try {
    const content = fs.readFileSync(stateFile, 'utf-8');
    return JSON.parse(content);
  } catch (error) {
    console.error(warn(`Could not load state file: ${error.message}`));
    return null;
  }
}

/**
 * Show rollback information and instructions
 * @param {object} savedState - Previously saved state
 * @returns {void}
 */
export function showRollbackInfo(savedState) {
  console.log(title('Previous state'));

  if (!savedState) {
    console.log(muted('No saved state found') + '\n');
    return;
  }

  const date = new Date(savedState.timestamp);
  console.log(muted(`Saved: ${date.toLocaleString()}`));
  console.log();

  // Node.js
  if (savedState.prereqs.node) {
    const node = savedState.prereqs.node;
    if (node.installed) {
      console.log(muted('  Node.js:') + ` v${node.version}`);
    } else {
      console.log(muted('  Node.js: not installed'));
    }
  }

  // Docker
  if (savedState.prereqs.docker) {
    const docker = savedState.prereqs.docker;
    if (docker.installed) {
      console.log(muted('  Docker:') + ` v${docker.version}`);
    } else {
      console.log(muted('  Docker: not installed'));
    }
  }

  // Docker Compose
  if (savedState.prereqs.compose) {
    const compose = savedState.prereqs.compose;
    if (compose.installed) {
      console.log(muted('  Docker Compose:') + ` v${compose.version} (${compose.variant})`);
    } else {
      console.log(muted('  Docker Compose: not installed'));
    }
  }

  console.log('');
  console.log(warn('Automatic rollback is limited.'));
  console.log(muted('Package uninstallation may require manual intervention.'));
  console.log('');
}

/**
 * Attempt to rollback changes (limited functionality)
 * @param {object} savedState - Previously saved state
 * @returns {Promise<{success: boolean}>}
 */
export async function rollback(savedState) {
  console.log(title('Rollback'));

  if (!savedState) {
    console.log(fail('No saved state found. Cannot rollback.') + '\n');
    return { success: false };
  }

  showRollbackInfo(savedState);

  console.log(warn('Rollback functionality is limited.'));
  console.log(muted('You may need to manually uninstall packages.') + '\n');

  console.log(label('Rollback suggestions:'));
  console.log();

  // Node.js rollback
  if (!savedState.prereqs.node.installed) {
    console.log(label('To remove Node.js:'));
    console.log(bullet('Ubuntu/Debian: sudo apt-get remove nodejs npm'));
    console.log(bullet('Fedora/RHEL: sudo dnf remove nodejs npm'));
    console.log(bullet('Arch: sudo pacman -R nodejs npm'));
    console.log(bullet('macOS: brew uninstall node@20'));
    console.log();
  }

  // Docker rollback
  if (!savedState.prereqs.docker.installed) {
    console.log(label('To remove Docker:'));
    console.log(bullet('Ubuntu/Debian: sudo apt-get remove docker-ce docker-ce-cli containerd.io'));
    console.log(bullet('Fedora/RHEL: sudo dnf remove docker-ce docker-ce-cli containerd.io'));
    console.log(bullet('Arch: sudo pacman -R docker'));
    console.log(bullet('macOS: Uninstall Docker Desktop from Applications'));
    console.log();
  }

  return { success: true };
}

/**
 * Clear saved state
 * @returns {void}
 */
export function clearState() {
  const stateFile = getStateFile();

  if (fs.existsSync(stateFile)) {
    fs.unlinkSync(stateFile);
    console.log(`${ok('Cleared prerequisite state')}\n`);
  }
}
