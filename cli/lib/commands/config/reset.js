import fs from 'fs';
import inquirer from 'inquirer';
import { getConfigPath, getConfigDir, configExists } from '../../config.js';
import { title, warn, muted, fail, ok, field, hint } from '../../theme.js';

/**
 * Config reset command - Reset configuration with confirmation and backup
 * @returns {Promise<void>}
 */
export async function configResetCommand() {
  console.log(title('Reset configuration'));

  // Check if config exists
  if (!configExists()) {
    console.log(warn('No configuration found to reset') + '\n');
    return;
  }

  const configPath = getConfigPath();
  const configDir = getConfigDir();

  // Confirmation prompt
  console.log(warn('This will delete your current configuration:'));
  console.log(field('Path', configPath));
  console.log(muted('A backup will be created before deletion.'));
  console.log();

  const { confirmed } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: 'Are you sure you want to reset?',
      default: false
    }
  ]);

  if (!confirmed) {
    console.log(`\n${muted('Reset cancelled')}\n`);
    return;
  }

  try {
    // Create backup with timestamp
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = `${configPath}.backup-${timestamp}`;
    await fs.promises.copyFile(configPath, backupPath);
    console.log();
    console.log(ok('Backup created'));
    console.log(field('Path', backupPath));

    // Delete config file
    await fs.promises.unlink(configPath);
    console.log(ok('Configuration deleted'));

    // Clean up other generated files
    const filesToClean = [
      'docker-compose.yml',
      '.env',
      'server.pid'
    ];

    for (const file of filesToClean) {
      const filePath = `${configDir}/${file}`;
      if (fs.existsSync(filePath)) {
        await fs.promises.unlink(filePath);
        console.log(field('Removed', file));
      }
    }

    console.log();
    console.log(ok('Configuration reset complete'));
    console.log(hint('Run "claude-phone setup" to configure again') + '\n');
  } catch (error) {
    console.log(`\n${fail(`Reset failed: ${error.message}`)}\n`);
    throw error;
  }
}
