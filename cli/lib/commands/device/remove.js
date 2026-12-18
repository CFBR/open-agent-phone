import inquirer from 'inquirer';
import { loadConfig, saveConfig, configExists } from '../../config.js';
import { writeDockerConfig } from '../../docker.js';
import { title, label, warn, muted, ok, fail, field, bullet, hint, accent, spinner } from '../../theme.js';

/**
 * Device remove command - Remove a device
 * @param {string} deviceName - Name of device to remove
 * @returns {Promise<void>}
 */
export async function deviceRemoveCommand(deviceName) {
  console.log(title('Remove device'));

  if (!configExists()) {
    console.log(fail('Not configured'));
    console.log(hint('Run "claude-phone setup" first') + '\n');
    process.exit(1);
  }

  const config = await loadConfig();

  // Find device
  const deviceIndex = config.devices.findIndex(
    d => d.name.toLowerCase() === deviceName.toLowerCase()
  );

  if (deviceIndex === -1) {
    console.log(fail(`Device "${deviceName}" not found`));
    console.log();
    console.log(label('Available devices:'));
    for (const device of config.devices) {
      console.log(bullet(device.name));
    }
    console.log();
    process.exit(1);
  }

  const device = config.devices[deviceIndex];

  // Prevent removing last device
  if (config.devices.length === 1) {
    console.log(fail('Cannot remove the last device'));
    console.log(hint('At least one device must be configured') + '\n');
    process.exit(1);
  }

  // Confirm removal
  console.log(label('Device details:'));
  console.log(field('Name', device.name));
  console.log(field('Extension', device.extension));
  console.log(field('Voice ID', device.voiceId));
  console.log();

  const { confirmed } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: `Are you sure you want to remove device "${device.name}"?`,
      default: false
    }
  ]);

  if (!confirmed) {
    console.log(`\n${muted('Cancelled. No changes made.')}\n`);
    return;
  }

  // Remove device
  const removeSpinner = spinner('Removing device...');
  config.devices.splice(deviceIndex, 1);

  // Save config
  await saveConfig(config);

  // Regenerate Docker config without this device
  await writeDockerConfig(config);

  removeSpinner.succeed('Device removed');

  console.log();
  console.log(ok('Device removed'));
  console.log();
  console.log(warn('Restart services to apply changes:'));
  console.log(accent('  claude-phone stop'));
  console.log(accent('  claude-phone start'));
  console.log();
}
