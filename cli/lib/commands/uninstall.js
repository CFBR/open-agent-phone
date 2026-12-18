import fs from 'fs';
import path from 'path';
import os from 'os';
import inquirer from 'inquirer';
import { getConfigDir, configExists } from '../config.js';
import { stopContainers } from '../docker.js';
import { stopServer, isServerRunning } from '../process-manager.js';
import { title, label, warn, muted, ok, spinner, bullet, accent } from '../theme.js';

/**
 * Get the CLI install directory path
 * @returns {string} Path to ~/.claude-phone-cli
 */
function getCliInstallDir() {
  return path.join(os.homedir(), '.claude-phone-cli');
}

/**
 * Find symlink location
 * @returns {Promise<string|null>} Symlink path or null if not found
 */
async function findSymlink() {
  const possiblePaths = [
    '/usr/local/bin/claude-phone',
    path.join(os.homedir(), '.local/bin/claude-phone')
  ];

  for (const symlinkPath of possiblePaths) {
    try {
      const stats = await fs.promises.lstat(symlinkPath);
      if (stats.isSymbolicLink()) {
        return symlinkPath;
      }
    } catch (error) {
      // Path doesn't exist, continue
    }
  }

  return null;
}

/**
 * Remove directory recursively
 * @param {string} dirPath - Directory path to remove
 * @returns {Promise<void>}
 */
async function removeDirectory(dirPath) {
  if (fs.existsSync(dirPath)) {
    await fs.promises.rm(dirPath, { recursive: true, force: true });
  }
}

/**
 * Uninstall command - Complete removal of Claude Phone
 * @returns {Promise<void>}
 */
export async function uninstallCommand() {
  console.log(title('Uninstall Claude Phone'));

  const configDir = getConfigDir();
  const cliDir = getCliInstallDir();
  const hasConfig = configExists();
  const symlinkPath = await findSymlink();

  // Show what will be removed
  console.log(label('The following will be removed:'));
  console.log();

  if (hasConfig || fs.existsSync(configDir)) {
    console.log(bullet('Configuration directory:'));
    console.log(muted(`    ${configDir}`));
    console.log(muted('    (includes config.json, backups, generated files)'));
  }

  if (fs.existsSync(cliDir)) {
    console.log(bullet('CLI installation:'));
    console.log(muted(`    ${cliDir}`));
  }

  if (symlinkPath) {
    console.log(bullet('Symlink:'));
    console.log(muted(`    ${symlinkPath}`));
  }

  console.log(bullet('Docker containers: voice-app, drachtio, freeswitch'));
  console.log();

  // First confirmation: Remove Claude Phone?
  console.log(warn('This action cannot be undone.') + '\n');

  const { confirmUninstall } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmUninstall',
      message: 'Remove Claude Phone?',
      default: false
    }
  ]);

  if (!confirmUninstall) {
    console.log(`\n${muted('Uninstall cancelled.')}\n`);
    return;
  }

  // Second confirmation: Delete configuration and backups?
  if (hasConfig || fs.existsSync(configDir)) {
    const { confirmConfig } = await inquirer.prompt([
      {
        type: 'confirm',
        name: 'confirmConfig',
        message: 'Delete configuration and backups? (This will remove API keys and all backups)',
        default: false
      }
    ]);

    if (!confirmConfig) {
      console.log(`\n${muted('Uninstall cancelled. Configuration preserved.')}\n`);
      return;
    }
  }

  console.log(title('Removing Claude Phone'));

  // Step 1: Stop services
  let uninstallSpinner = spinner('Stopping Claude API server...');
  try {
    if (await isServerRunning()) {
      await stopServer();
      uninstallSpinner.succeed('Claude API server stopped');
    } else {
      uninstallSpinner.info('Claude API server not running');
    }
  } catch (error) {
    uninstallSpinner.warn(`Could not stop server: ${error.message}`);
  }

  uninstallSpinner = spinner('Stopping Docker containers...');
  try {
    await stopContainers();
    uninstallSpinner.succeed('Docker containers stopped');
  } catch (error) {
    uninstallSpinner.warn(`Could not stop containers: ${error.message}`);
  }

  // Step 2: Remove configuration directory
  if (fs.existsSync(configDir)) {
    uninstallSpinner = spinner('Removing configuration directory...');
    try {
      await removeDirectory(configDir);
      uninstallSpinner.succeed('Configuration directory removed');
    } catch (error) {
      uninstallSpinner.fail(`Failed to remove config directory: ${error.message}`);
    }
  }

  // Step 3: Remove CLI installation
  if (fs.existsSync(cliDir)) {
    uninstallSpinner = spinner('Removing CLI installation...');
    try {
      await removeDirectory(cliDir);
      uninstallSpinner.succeed('CLI installation removed');
    } catch (error) {
      uninstallSpinner.fail(`Failed to remove CLI directory: ${error.message}`);
    }
  }

  // Step 4: Remove symlink
  if (symlinkPath) {
    uninstallSpinner = spinner('Removing symlink...');
    try {
      await fs.promises.unlink(symlinkPath);
      uninstallSpinner.succeed('Symlink removed');
    } catch (error) {
      uninstallSpinner.warn(`Could not remove symlink: ${error.message}`);
    }
  }

  console.log(`\n${ok('Claude Phone uninstalled')}\n`);
  console.log(muted('Docker images were not removed. To clean them up, run:'));
  console.log(accent('  docker image rm drachtio/drachtio-server:latest'));
  console.log(accent('  docker image rm drachtio/drachtio-freeswitch-mrf:latest'));
  console.log();
}
