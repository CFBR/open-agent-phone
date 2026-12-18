import { loadConfig, configExists } from '../../config.js';
import { title, label, field, muted, fail, bullet, hint } from '../../theme.js';

/**
 * Redact sensitive values for display
 * @param {string} value - Value to redact
 * @returns {string} Redacted value
 */
function redactValue(value) {
  if (!value || typeof value !== 'string') {
    return '[not set]';
  }

  // For API keys (typically long strings)
  if (value.length > 20) {
    const prefix = value.slice(0, 4);
    const suffix = value.slice(-4);
    return `${prefix}...${suffix}`;
  }

  // For passwords and shorter secrets
  return '••••••••';
}

/**
 * Config show command - Display configuration with redacted secrets
 * @returns {Promise<void>}
 */
export async function configShowCommand() {
  console.log(title('Claude Phone configuration'));

  // Check if configured
  if (!configExists()) {
    console.log(fail('Configuration not found'));
    console.log(hint('Run "claude-phone setup" first') + '\n');
    return;
  }

  const config = await loadConfig();

  // API Keys
  console.log(label('API keys:'));
  console.log(field('OpenRouter API key', redactValue(config.api?.openrouter?.apiKey)));
  console.log(field('ElevenLabs API key', redactValue(config.api?.elevenlabs?.apiKey)));
  console.log();

  // Providers
  const ttsProvider = config.api?.ttsProvider || 'elevenlabs';
  console.log(label('Providers:'));
  console.log(field('TTS', ttsProvider));
  if (['openai', 'openrouter', 'nanogpt', 'custom'].includes(ttsProvider)) {
    console.log(field('TTS base URL', config.api.ttsBaseUrl || '[not set]'));
    console.log(field('TTS model', config.api.ttsModel || '[not set]'));
    console.log(field('TTS voice', config.api.ttsVoice || '[not set]'));
  }
  console.log(field('STT', config.api?.sttProvider || 'openrouter'));
  console.log(field('AI backend', config.api?.aiBackend || 'ollama'));
  if (config.api?.aiBackend === 'opencode' && config.api.opencodeModel) {
    console.log(field('OpenCode model', config.api.opencodeModel));
  }
  console.log();

  // 3CX Configuration
  console.log(label('3CX configuration:'));
  console.log(field('SIP domain', config.sip.domain));
  console.log(field('SIP registrar', config.sip.registrar));
  console.log();

  // Server Configuration
  const isPiSplit = config.deployment?.mode === 'pi-split';
  const remoteHost = isPiSplit
    ? config.deployment?.pi?.macIp
    : config.deployment?.apiServerIp;
  const claudeApiUrl = remoteHost
    ? `http://${remoteHost}:${config.server.claudeApiPort}`
    : `http://localhost:${config.server.claudeApiPort}`;

  console.log(label('Server:'));
  console.log(field('External IP', config.server.externalIp));
  console.log(field('Voice app port', config.server.httpPort || config.server.voiceAppPort || 3000));
  console.log(field('Claude API port', config.server.claudeApiPort));
  console.log(field('Claude API URL', claudeApiUrl));
  console.log();

  // Devices
  console.log(label('Devices:'));
  if (!config.devices || config.devices.length === 0) {
    console.log(muted('  (none configured)'));
  } else {
    for (const device of config.devices) {
      console.log(bullet(`${device.name} (extension ${device.extension})`));
      console.log(field('Auth ID', device.authId, '    '));
      console.log(field('Password', redactValue(device.password), '    '));
      console.log(field('Voice ID', device.voiceId || device.elevenlabsVoiceId || '[not set]', '    '));
      if (device.prompt) {
        const shortPrompt = device.prompt.length > 50
          ? device.prompt.slice(0, 50) + '...'
          : device.prompt;
        console.log(field('Prompt', shortPrompt, '    '));
      }
    }
  }

  console.log();
  console.log(hint('To view the raw config file, run "claude-phone config path"'));
  console.log();
}
