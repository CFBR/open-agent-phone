import { getConfigPath, getConfigDir, configExists } from '../../config.js';
import { title, warn, muted, fail, field, hint } from '../../theme.js';

/**
 * Config path command - Show configuration file location
 * @returns {Promise<void>}
 */
export async function configPathCommand() {
  console.log(title('Configuration location'));

  const configPath = getConfigPath();
  const configDir = getConfigDir();

  if (!configExists()) {
    console.log(fail('Configuration not found'));
    console.log(field('Expected location', configPath));
    console.log(hint('Run "claude-phone setup" to create configuration') + '\n');
    return;
  }

  console.log(field('Config directory', configDir));
  console.log(field('Config file', configPath));
  console.log();

  console.log(warn('This file contains API keys and passwords'));
  console.log(muted('  Do not share or commit this file to version control'));
  console.log();
}
