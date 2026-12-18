import fs from 'fs';
import path from 'path';
import inquirer from 'inquirer';
import { getConfigPath, getConfigDir } from '../config.js';
import { title, label, warn, muted, ok, field, hint, spinner } from '../theme.js';

/**
 * Get the backups directory path
 * @returns {string} Path to ~/.claude-phone/backups
 */
function getBackupsDir() {
  return path.join(getConfigDir(), 'backups');
}

/**
 * Format file size in human-readable format
 * @param {number} bytes - File size in bytes
 * @returns {string} Formatted size string
 */
function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(2)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

/**
 * Parse timestamp from backup filename
 * @param {string} filename - Backup filename
 * @returns {Date|null} Parsed date or null
 */
function parseBackupTimestamp(filename) {
  // Extract timestamp from format: config.YYYY-MM-DD.HHmmss.json
  const match = filename.match(/config\.(\d{4}-\d{2}-\d{2})\.(\d{6})\.json/);
  if (!match) return null;

  const datePart = match[1];
  const timePart = match[2];

  // Parse: YYYY-MM-DD and HHmmss
  const year = datePart.substring(0, 4);
  const month = datePart.substring(5, 7);
  const day = datePart.substring(8, 10);
  const hour = timePart.substring(0, 2);
  const minute = timePart.substring(2, 4);
  const second = timePart.substring(4, 6);

  return new Date(`${year}-${month}-${day}T${hour}:${minute}:${second}`);
}

/**
 * Format date in readable format
 * @param {Date} date - Date object
 * @returns {string} Formatted date string
 */
function formatDate(date) {
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

/**
 * Restore command - Restore configuration from backup
 * @returns {Promise<void>}
 */
export async function restoreCommand() {
  console.log(title('Restore configuration'));

  const backupsDir = getBackupsDir();

  // Check if backups directory exists
  if (!fs.existsSync(backupsDir)) {
    console.log(warn('No backups directory found'));
    console.log(hint('Create a backup first with "claude-phone backup"') + '\n');
    return;
  }

  // List available backups
  const files = await fs.promises.readdir(backupsDir);
  const backups = files.filter(f => f.startsWith('config.') && f.endsWith('.json'));

  if (backups.length === 0) {
    console.log(warn('No backups found'));
    console.log(hint('Create a backup first with "claude-phone backup"') + '\n');
    return;
  }

  // Sort backups by timestamp (newest first)
  backups.sort().reverse();

  // Get backup details
  const backupChoices = await Promise.all(
    backups.map(async (filename) => {
      const filepath = path.join(backupsDir, filename);
      const stats = await fs.promises.stat(filepath);
      const date = parseBackupTimestamp(filename);
      const dateStr = date ? formatDate(date) : 'Unknown date';
      const size = formatSize(stats.size);

      return {
        name: `${dateStr} (${size})`,
        value: filename,
        short: filename
      };
    })
  );

  // Let user select backup
  const { selectedBackup } = await inquirer.prompt([
    {
      type: 'list',
      name: 'selectedBackup',
      message: 'Select backup to restore:',
      choices: backupChoices,
      pageSize: 10
    }
  ]);

  const backupPath = path.join(backupsDir, selectedBackup);

  // Show what will be restored
  const stats = await fs.promises.stat(backupPath);
  console.log();
  console.log(label('Restore details:'));
  console.log(field('Source', selectedBackup));
  console.log(field('Size', formatSize(stats.size)));
  console.log();

  // Confirm restoration
  const { confirmed } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: 'This will replace your current configuration. Continue?',
      default: false
    }
  ]);

  if (!confirmed) {
    console.log(`\n${muted('Restore cancelled.')}\n`);
    return;
  }

  const restoreSpinner = spinner('Restoring configuration...');

  try {
    const configPath = getConfigPath();

    // Backup current config before overwriting (safety)
    if (fs.existsSync(configPath)) {
      const safetyBackup = configPath + '.pre-restore';
      await fs.promises.copyFile(configPath, safetyBackup);
      restoreSpinner.text = 'Current config backed up, restoring...';
    }

    // Restore selected backup
    await fs.promises.copyFile(backupPath, configPath);

    restoreSpinner.succeed('Configuration restored');

    console.log(`\n${ok('Configuration restored successfully')}\n`);
    console.log(hint('Run "claude-phone start" to apply changes') + '\n');
  } catch (error) {
    restoreSpinner.fail(`Restore failed: ${error.message}`);
    throw error;
  }
}
