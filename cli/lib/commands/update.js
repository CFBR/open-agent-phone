import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import inquirer from 'inquirer';
import { execSync } from 'child_process';
import { loadConfig, saveConfig, configExists } from '../config.js';
import { title, label, warn, muted, ok, fail, field, hint, accent } from '../theme.js';

/**
 * Check for git repository
 * @param {string} projectRoot - Root directory of claude-phone
 * @returns {boolean} True if git repo
 */
function isGitRepo(projectRoot) {
  try {
    execSync('git rev-parse --is-inside-work-tree', {
      cwd: projectRoot,
      stdio: 'ignore'
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Get current git branch
 * @param {string} projectRoot - Root directory of claude-phone
 * @returns {string} Branch name
 */
function getCurrentBranch(projectRoot) {
  try {
    return execSync('git rev-parse --abbrev-ref HEAD', {
      cwd: projectRoot,
      encoding: 'utf8'
    }).trim();
  } catch {
    return 'unknown';
  }
}

/**
 * Get project root directory (where package.json is)
 * @returns {string} Project root path
 */
function getProjectRoot() {
  // CLI is in cli/lib/commands/, project root is three levels up
  const currentFile = fileURLToPath(import.meta.url);
  const commandsDir = path.dirname(currentFile);
  const libDir = path.dirname(commandsDir);
  const cliDir = path.dirname(libDir);
  const projectRoot = path.dirname(cliDir);
  return fs.realpathSync(projectRoot);
}

/**
 * Fetch latest release info from GitHub
 * @returns {Promise<object>} Release info
 */
async function fetchLatestRelease() {
  try {
    const response = await fetch(
      'https://api.github.com/repos/CFBR/open-agent-phone/releases/latest',
      {
        headers: {
          'User-Agent': 'claude-phone-cli',
          'Accept': 'application/vnd.github.v3+json'
        }
      }
    );

    if (!response.ok) {
      throw new Error(`GitHub API error: ${response.statusText}`);
    }

    return await response.json();
  } catch (error) {
    throw new Error(`Failed to fetch latest release: ${error.message}`);
  }
}

/**
 * Update via git pull
 * @param {string} projectRoot - Root directory
 * @returns {Promise<void>}
 */
async function updateViaGit(projectRoot) {
  console.log(title('Updating from git'));

  try {
    // Check current branch
    const branch = getCurrentBranch(projectRoot);
    console.log(field('Current branch', branch));

    // Fetch latest
    console.log(muted('Fetching latest changes...'));
    execSync('git fetch origin', {
      cwd: projectRoot,
      stdio: 'inherit'
    });

    // Check for uncommitted changes
    const status = execSync('git status --porcelain', {
      cwd: projectRoot,
      encoding: 'utf8'
    });

    if (status.trim()) {
      console.log(`\n${warn('You have uncommitted changes:')}`);
      console.log(muted(status.trim()));
      console.log();
      const { proceed } = await inquirer.prompt([
        {
          type: 'confirm',
          name: 'proceed',
          message: 'Continue with update? (changes will be stashed)',
          default: false
        }
      ]);

      if (!proceed) {
        console.log(`\n${muted('Update cancelled')}\n`);
        return;
      }

      // Stash changes
      execSync('git stash', { cwd: projectRoot, stdio: 'inherit' });
      console.log(ok('Changes stashed'));
    }

    // Pull latest on the branch that is actually checked out.
    const pullTarget = branch && branch !== 'unknown' && branch !== 'HEAD' ? branch : 'main';
    console.log(`\n${muted(`Pulling latest changes from origin/${pullTarget}...`)}`);
    execSync(`git pull origin ${pullTarget}`, {
      cwd: projectRoot,
      stdio: 'inherit'
    });

    console.log(`\n${ok('Update complete')}\n`);
    console.log(hint('Run "claude-phone status" to verify services') + '\n');
  } catch (error) {
    throw new Error(`Git update failed: ${error.message}`);
  }
}

/**
 * Show manual update instructions
 * @param {object} release - Latest release info
 * @returns {void}
 */
function showManualInstructions(release) {
  console.log(title('Manual update instructions'));
  console.log(field('Latest version', release.tag_name));
  console.log(field('Released', release.published_at.split('T')[0]));
  console.log();

  console.log(label('To update manually:'));
  console.log();
  console.log('  1. Stop all services:');
  console.log(accent('     claude-phone stop'));
  console.log();

  console.log('  2. Back up your configuration:');
  console.log(accent('     cp ~/.claude-phone/config.json ~/config.json.backup'));
  console.log();

  console.log('  3. Run the installer:');
  console.log(accent('     curl -sSL https://raw.githubusercontent.com/CFBR/open-agent-phone/main/install.sh | bash'));
  console.log();

  console.log('  4. Start services:');
  console.log(accent('     claude-phone start'));
  console.log();

  console.log(warn('Your configuration will be preserved automatically.'));
  console.log();
}

/**
 * Update command - Update Claude Phone to latest version
 * @returns {Promise<void>}
 */
export async function updateCommand() {
  console.log(title('Update Claude Phone'));

  const projectRoot = getProjectRoot();

  // Backup config before update
  if (configExists()) {
    console.log(muted('Backing up configuration...'));
    const config = await loadConfig();
    const backupPath = `${process.env.HOME}/.claude-phone/config.json.backup`;
    await saveConfig(config); // This creates a backup automatically
    console.log(ok('Config backed up'));
    console.log(field('Location', backupPath));
    console.log();
  }

  // Check if git repo
  if (isGitRepo(projectRoot)) {
    console.log(muted('Detected git installation') + '\n');
    await updateViaGit(projectRoot);
  } else {
    // Non-git installation - show manual instructions
    console.log(muted('Checking for latest release...') + '\n');

    try {
      const release = await fetchLatestRelease();
      showManualInstructions(release);
    } catch (error) {
      console.log(`\n${fail(error.message)}\n`);
      console.log(hint('Visit https://github.com/CFBR/open-agent-phone for manual update') + '\n');
    }
  }
}
