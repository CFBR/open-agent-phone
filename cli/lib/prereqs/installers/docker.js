import inquirer from 'inquirer';
import { execSync } from 'child_process';
import { withSudo } from '../utils/sudo.js';
import { checkDocker } from '../checks/docker.js';
import { title, muted, ok, fail, warn, hint, accent } from '../../theme.js';

/**
 * Install Docker on Linux
 * @param {object} platform - Platform info from detectPlatform()
 * @returns {Promise<{success: boolean, cancelled?: boolean}>}
 */
export async function installDocker(platform) {
  console.log(title('Docker installation'));

  // Confirm installation
  const { confirmed } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: 'Install Docker automatically?',
      default: false
    }
  ]);

  if (!confirmed) {
    showDockerManualInstructions(platform);
    return { success: false, cancelled: true };
  }

  // Route to platform-specific installer
  let result;

  switch (platform.packageManager) {
    case 'apt':
      result = await installDockerApt();
      break;
    case 'dnf':
    case 'yum':
      result = await installDockerDnf(platform.packageManager);
      break;
    case 'pacman':
      result = await installDockerPacman();
      break;
    default:
      console.error(`\n${fail(`Unsupported package manager: ${platform.packageManager}`)}`);
      showDockerManualInstructions(platform);
      return { success: false };
  }

  if (!result.success) {
    return result;
  }

  // Add user to docker group
  await addUserToDockerGroup();

  // Start Docker daemon
  await startDockerDaemon();

  // Verify installation
  console.log(`\n${muted('Verifying Docker installation...')}`);
  const check = await checkDocker(platform);

  if (check.passed) {
    console.log(`${ok(`Docker v${check.version} installed successfully`)}\n`);
    console.log(warn('You may need to log out and back in for group changes to take effect.'));
    return { success: true };
  } else {
    console.error(`\n${fail('Docker installation verification failed')}`);
    return { success: false };
  }
}

/**
 * Install Docker on Ubuntu/Debian
 * @returns {Promise<{success: boolean}>}
 */
async function installDockerApt() {
  console.log(`\n${muted('Installing Docker via apt...')}`);

  const commands = [
    // Install prerequisites
    'apt-get update',
    'apt-get install -y ca-certificates curl gnupg',

    // Add Docker GPG key
    'install -m 0755 -d /etc/apt/keyrings',
    'curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc',
    'chmod a+r /etc/apt/keyrings/docker.asc',

    // Add Docker repository
    'echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" | tee /etc/apt/sources.list.d/docker.list > /dev/null',

    // Install Docker
    'apt-get update',
    'apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin'
  ];

  return await withSudo(commands);
}

/**
 * Install Docker on RHEL/Fedora
 * @param {string} packageManager - 'dnf' or 'yum'
 * @returns {Promise<{success: boolean}>}
 */
async function installDockerDnf(packageManager) {
  console.log(`\n${muted(`Installing Docker via ${packageManager}...`)}`);

  const commands = [
    // Install prerequisites
    `${packageManager} install -y ${packageManager}-plugins-core`,

    // Add Docker repository
    `${packageManager} config-manager --add-repo https://download.docker.com/linux/fedora/docker-ce.repo`,

    // Install Docker
    `${packageManager} install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin`
  ];

  return await withSudo(commands);
}

/**
 * Install Docker on Arch Linux
 * @returns {Promise<{success: boolean}>}
 */
async function installDockerPacman() {
  console.log(`\n${muted('Installing Docker via pacman...')}`);

  const commands = [
    'pacman -Sy --noconfirm docker docker-compose'
  ];

  return await withSudo(commands);
}

/**
 * Add current user to docker group
 * @returns {Promise<void>}
 */
async function addUserToDockerGroup() {
  try {
    const username = execSync('whoami', { encoding: 'utf-8' }).trim();

    console.log(`\n${muted(`Adding user '${username}' to docker group...`)}`);

    const commands = [
      'groupadd -f docker',
      `usermod -aG docker ${username}`
    ];

    await withSudo(commands, { skipConfirm: true });
  } catch (error) {
    console.log(warn('Could not add user to docker group'));
    console.log(hint('Run: sudo usermod -aG docker $USER'));
    console.log();
  }
}

/**
 * Start Docker daemon
 * @returns {Promise<void>}
 */
async function startDockerDaemon() {
  try {
    console.log(`\n${muted('Starting Docker daemon...')}`);

    // Try systemctl first
    try {
      execSync('systemctl --version', { stdio: 'pipe' });

      const commands = [
        'systemctl enable docker',
        'systemctl start docker'
      ];

      await withSudo(commands, { skipConfirm: true });
    } catch (e) {
      // Fall back to service command
      const commands = ['service docker start'];
      await withSudo(commands, { skipConfirm: true });
    }

    console.log(ok('Docker daemon started'));
  } catch (error) {
    console.log(warn('Could not start Docker daemon automatically'));
    console.log(hint('Try running: sudo systemctl start docker'));
    console.log();
  }
}

/**
 * Show manual installation instructions for Docker
 * @param {object} platform - Platform info
 * @returns {void}
 */
function showDockerManualInstructions(platform) {
  console.log(title('Manual Docker installation'));

  switch (platform.packageManager) {
    case 'apt':
      console.log(muted('For Ubuntu/Debian:'));
      console.log(muted('  # Add Docker repository'));
      console.log(accent('  curl -fsSL https://get.docker.com -o get-docker.sh'));
      console.log(accent('  sudo sh get-docker.sh'));
      console.log();
      console.log(muted('  # Add user to docker group'));
      console.log(accent('  sudo usermod -aG docker $USER'));
      console.log();
      break;

    case 'dnf':
    case 'yum':
      console.log(muted('For RHEL/Fedora:'));
      console.log(accent('  sudo dnf install docker-ce docker-ce-cli containerd.io'));
      console.log(accent('  sudo systemctl start docker'));
      console.log(accent('  sudo usermod -aG docker $USER'));
      console.log();
      break;

    case 'pacman':
      console.log(muted('For Arch Linux:'));
      console.log(accent('  sudo pacman -Sy docker docker-compose'));
      console.log(accent('  sudo systemctl start docker'));
      console.log(accent('  sudo usermod -aG docker $USER'));
      console.log();
      break;

    default:
      console.log(muted('See:') + ' ' + accent('https://docs.docker.com/engine/install/'));
      console.log();
  }

  console.log(muted('After installation, log out and back in, then run "claude-phone setup" again.') + '\n');
}
