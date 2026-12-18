import inquirer from 'inquirer';
import { loadConfig, saveConfig, configExists } from '../../config.js';
import { validateExtension, validateVoiceId } from '../../validators.js';
import { writeDockerConfig } from '../../docker.js';
import { title, label, warn, muted, ok, fail, field, hint, accent, spinner } from '../../theme.js';

const GENERIC_TTS_PROVIDERS = ['openai', 'openrouter', 'nanogpt', 'custom'];

/**
 * Device add command - Add a new SIP device
 * @returns {Promise<void>}
 */
export async function deviceAddCommand() {
  console.log(title('Add device'));

  if (!configExists()) {
    console.log(fail('Not configured'));
    console.log(hint('Run "claude-phone setup" first') + '\n');
    process.exit(1);
  }

  const config = await loadConfig();
  const ttsProvider = config.api?.ttsProvider || 'elevenlabs';

  // Gather device information
  const answers = await inquirer.prompt([
    {
      type: 'input',
      name: 'name',
      message: 'Device name:',
      validate: (input) => {
        if (!input || input.trim() === '') {
          return 'Device name cannot be empty';
        }
        // Check for duplicate names
        const duplicate = config.devices.find(d => d.name.toLowerCase() === input.trim().toLowerCase());
        if (duplicate) {
          return `Device name "${input}" already exists`;
        }
        return true;
      }
    },
    {
      type: 'input',
      name: 'extension',
      message: 'SIP extension (4-5 digits):',
      validate: (input) => {
        if (!validateExtension(input)) {
          return 'Extension must be 4-5 digits';
        }
        // Check for duplicate extensions
        const duplicate = config.devices.find(d => d.extension === input);
        if (duplicate) {
          return `Extension ${input} is already used by device "${duplicate.name}"`;
        }
        return true;
      }
    },
    {
      type: 'input',
      name: 'authId',
      message: 'SIP auth ID (press Enter to use extension):',
      default: (answers) => answers.extension
    },
    {
      type: 'password',
      name: 'password',
      message: 'SIP password:',
      validate: (input) => {
        if (!input || input.trim() === '') {
          return 'Password cannot be empty';
        }
        return true;
      }
    },
    {
      type: 'input',
      name: 'elevenlabsVoiceId',
      message: 'ElevenLabs voice ID:',
      default: config.api.elevenlabs.defaultVoiceId || '',
      when: () => ttsProvider === 'elevenlabs',
      validate: (input) => {
        if (!input || input.trim() === '') {
          return 'Voice ID cannot be empty';
        }
        return true;
      }
    },
    {
      type: 'input',
      name: 'kokoroVoiceId',
      message: 'Kokoro voice ID (e.g., af_heart, am_adam):',
      default: config.api.kokoroVoiceId || 'af_heart',
      when: () => ttsProvider === 'kokoro',
      validate: (input) => {
        if (!input || input.trim() === '') {
          return 'Voice ID cannot be empty';
        }
        return true;
      }
    },
    {
      type: 'input',
      name: 'ttsVoiceId',
      message: 'TTS voice ID for this provider (e.g., alloy):',
      default: config.api.ttsVoice || 'alloy',
      when: () => GENERIC_TTS_PROVIDERS.includes(ttsProvider),
      validate: (input) => {
        if (!input || input.trim() === '') {
          return 'Voice ID cannot be empty';
        }
        return true;
      }
    },
    {
      type: 'input',
      name: 'prompt',
      message: 'System prompt:',
      default: (answers) => `You are ${answers.name}, a helpful AI assistant accessible via phone.`
    }
  ]);

  const elevenlabsVoiceId = answers.elevenlabsVoiceId || '';
  const kokoroVoiceId = answers.kokoroVoiceId
    || config.api.kokoroVoiceId
    || 'af_heart';
  const ttsVoiceId = answers.ttsVoiceId
    || config.api.ttsVoice
    || 'alloy';

  // Validate the ElevenLabs voice only when that provider is active.
  let voiceLabel = kokoroVoiceId;
  if (ttsProvider === 'elevenlabs') {
    const voiceSpinner = spinner('Validating voice ID with ElevenLabs...');
    const voiceResult = await validateVoiceId(config.api.elevenlabs.apiKey, elevenlabsVoiceId);

    if (!voiceResult.valid) {
      voiceSpinner.fail(`Voice ID validation failed: ${voiceResult.error}`);
      console.log(hint('Check your voice ID and try again') + '\n');
      process.exit(1);
    }

    voiceSpinner.succeed(`Voice validated: ${voiceResult.name}`);
    voiceLabel = `${voiceResult.name} (${elevenlabsVoiceId})`;
  } else if (ttsProvider === 'kokoro') {
    console.log(muted(`  Using Kokoro TTS voice: ${kokoroVoiceId} (no API validation needed)`));
  } else {
    voiceLabel = `${ttsVoiceId} (${ttsProvider})`;
    console.log(muted(`  Using ${ttsProvider} TTS voice: ${ttsVoiceId}`));
  }

  // Add device to config
  const newDevice = {
    name: answers.name.trim(),
    extension: answers.extension,
    authId: answers.authId || answers.extension,
    password: answers.password,
    elevenlabsVoiceId: elevenlabsVoiceId,
    kokoroVoiceId: kokoroVoiceId,
    ttsVoiceId: ttsVoiceId,
    voiceId: elevenlabsVoiceId, // legacy ElevenLabs field
    prompt: answers.prompt || `You are ${answers.name}, a helpful AI assistant accessible via phone.`
  };

  config.devices.push(newDevice);

  // Save config
  const saveSpinner = spinner('Saving configuration...');
  await saveConfig(config);

  // Regenerate Docker config with new device
  await writeDockerConfig(config);

  saveSpinner.succeed('Configuration saved');

  console.log();
  console.log(ok('Device added'));
  console.log(label('Device details:'));
  console.log(field('Name', newDevice.name));
  console.log(field('Extension', newDevice.extension));
  console.log(field('Voice', voiceLabel));
  console.log();
  console.log(warn('Restart services to apply changes:'));
  console.log(accent('  claude-phone stop'));
  console.log(accent('  claude-phone start'));
  console.log();
}
