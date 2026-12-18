import chalk from 'chalk';
import ora from 'ora';

/**
 * Shared glyph set for CLI output.
 */
export const symbols = {
  ok: '✓',
  fail: '✗',
  warn: '!',
  arrow: '→',
  bullet: '•',
  running: '●',
  stopped: '○'
};

/**
 * Heading with one blank line before and after.
 * @param {string} text - Heading text
 * @returns {string}
 */
export function title(text) {
  return `\n${chalk.bold(text)}\n`;
}

/**
 * Bold section label.
 * @param {string} text - Label text
 * @returns {string}
 */
export function label(text) {
  return chalk.bold(text);
}

/**
 * Muted text.
 * @param {string} text - Text to mute
 * @returns {string}
 */
export function muted(text) {
  return chalk.gray(text);
}

/**
 * Accent text for commands, URLs, and key values.
 * @param {string} text - Text to accent
 * @returns {string}
 */
export function accent(text) {
  return chalk.cyan(text);
}

/**
 * Aligned detail field with muted label and primary value.
 * @param {string} name - Field label
 * @param {string|number} value - Field value
 * @param {string} indent - Leading indentation
 * @returns {string}
 */
export function field(name, value, indent = '  ') {
  return `${muted(`${indent}${name}:`)} ${value}`;
}

/**
 * Success line: green check glyph with plain text.
 * @param {string} text - Status text
 * @returns {string}
 */
export function ok(text) {
  return `${chalk.green(symbols.ok)} ${text}`;
}

/**
 * Failure line: red glyph and red text.
 * @param {string} text - Failure text
 * @returns {string}
 */
export function fail(text) {
  return chalk.red(`${symbols.fail} ${text}`);
}

/**
 * Warning line: yellow glyph and yellow text.
 * @param {string} text - Warning text
 * @returns {string}
 */
export function warn(text) {
  return chalk.yellow(`${symbols.warn} ${text}`);
}

/**
 * Bullet item with muted glyph and primary text.
 * @param {string} text - Item text
 * @param {string} indent - Leading indentation
 * @returns {string}
 */
export function bullet(text, indent = '  ') {
  return `${muted(`${indent}${symbols.bullet}`)} ${text}`;
}

/**
 * Muted arrow hint.
 * @param {string} text - Hint text
 * @param {string} indent - Leading indentation
 * @returns {string}
 */
export function hint(text, indent = '  ') {
  return muted(`${indent}${symbols.arrow} ${text}`);
}

/**
 * Switchboard state dot for service status lines.
 * @param {boolean} running - Whether the service is running
 * @param {string} text - Status text
 * @param {string} indent - Leading indentation
 * @returns {string}
 */
export function state(running, text, indent = '  ') {
  const glyph = running
    ? chalk.green(symbols.running)
    : chalk.red(symbols.stopped);
  return `${indent}${glyph} ${text}`;
}

/**
 * Spinner using the shared glyph set for terminal status methods.
 * Starts immediately on creation.
 * @param {string} text - Initial spinner text
 * @returns {object} Spinner instance
 */
export function spinner(text) {
  const instance = ora({ text, spinner: 'dots' }).start();

  const finish = (symbol, color, message) => {
    instance.stopAndPersist({
      symbol: color(symbol),
      text: message
    });
    return instance;
  };

  instance.succeed = (message = instance.text) =>
    finish(symbols.ok, chalk.green, message);

  instance.fail = (message = instance.text) =>
    finish(symbols.fail, chalk.red, chalk.red(message));

  instance.warn = (message = instance.text) =>
    finish(symbols.warn, chalk.yellow, chalk.yellow(message));

  instance.info = (message = instance.text) =>
    finish(symbols.arrow, chalk.gray, chalk.gray(message));

  return instance;
}
