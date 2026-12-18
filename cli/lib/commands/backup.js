import fs from 'fs';
import path from 'path';
import { getConfigPath, getConfigDir } from '../config.js';
import { title, warn, ok, field, hint, spinner } from '../theme.js';

/**
 * Get the backups directory path
 * @returns {string} Path to ~/.claude-phone/backups
 */
function getBackupsDir() {
  return path.join(getConfigDir(), 'backups');
}

/**
 * Backup command - Create timestamped backup of configuration
 * @returns {Promise<void>}
 */
export async function backupCommand() {
  console.log(title('Backing up configuration'));

  const configPath = getConfigPath();

  // Check if config exists
  if (!fs.existsSync(configPath)) {
    console.log(warn('No configuration found to backup'));
    console.log(hint('Run "claude-phone setup" to create configuration') + '\n');
    return;
  }

  // Create backups directory if it doesn't exist
  const backupsDir = getBackupsDir();
  if (!fs.existsSync(backupsDir)) {
    await fs.promises.mkdir(backupsDir, { recursive: true, mode: 0o700 });
  }

  // Generate timestamp for filename
  const now = new Date();
  const timestamp = now.toISOString()
    .replace(/T/, '.')
    .replace(/:/g, '')
    .replace(/\..+/, '');
  const backupFilename = `config.${timestamp}.json`;
  const backupPath = path.join(backupsDir, backupFilename);

  // Copy config to backup
  const backupSpinner = spinner('Creating backup...');
  try {
    await fs.promises.copyFile(configPath, backupPath);

    // Get file size
    const stats = await fs.promises.stat(backupPath);
    const sizeMB = (stats.size / 1024).toFixed(2);

    backupSpinner.succeed('Backup created');

    // Count existing backups
    const backups = await fs.promises.readdir(backupsDir);
    const configBackups = backups.filter(f => f.startsWith('config.') && f.endsWith('.json'));

    console.log();
    console.log(ok('Configuration backed up successfully'));
    console.log(field('Location', backupPath));
    console.log(field('Size', `${sizeMB} KB`));
    console.log(field('Total backups', configBackups.length));
    console.log();
  } catch (error) {
    backupSpinner.fail(`Backup failed: ${error.message}`);
    throw error;
  }
}
