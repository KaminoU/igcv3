/**
 * Inquirer ESC key handling utilities.
 * Wraps inquirer prompts to support ESC key for exit/back navigation.
 * Pure Node.js implementation - no external dependencies.
 * @module utils/interrupted-prompt
 */

import inquirer from 'inquirer';
import inquirerFuzzyPath from 'inquirer-fuzzy-path';
import readline from 'readline';
import { logger } from './logger';

/** String thrown when ESC key is pressed */
export const EVENT_INTERRUPTED = 'INTERRUPTED_BY_ESC';

// Skip wrapping in test environment to allow Jest mocking
const isTestEnv = process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID !== undefined;

// Store the original prompt module
const originalPromptModule = inquirer.prompt;

/**
 * Enable keypress events on stdin and setup ESC key detection.
 * Returns a cleanup function to restore original state.
 */
function setupEscListener(onEsc: () => void): () => void {
  const stdin = process.stdin;
  const wasRaw = stdin.isRaw;
  const wasListening = stdin.listenerCount('keypress') > 0;

  // Enable keypress events
  readline.emitKeypressEvents(stdin);

  // Set raw mode if we have a TTY
  if (stdin.isTTY && !wasRaw) {
    stdin.setRawMode(true);
  }

  const keypressHandler = (_str: string, key: { name: string; ctrl?: boolean }) => {
    if (key && key.name === 'escape') {
      onEsc();
    }
    // Also handle Ctrl+C for graceful exit (128 + SIGINT = 130)
    if (key && key.ctrl && key.name === 'c') {
      process.exit(130);
    }
  };

  stdin.on('keypress', keypressHandler);

  // Return cleanup function
  return () => {
    stdin.removeListener('keypress', keypressHandler);
    if (stdin.isTTY && !wasRaw) {
      stdin.setRawMode(false);
    }
    // Don't pause stdin if other listeners exist
    if (!wasListening && stdin.listenerCount('keypress') === 0) {
      stdin.pause();
    }
  };
}

/**
 * Wrapped prompt function that supports ESC key interruption.
 * When ESC is pressed, the promise is rejected with EVENT_INTERRUPTED.
 */
function wrappedPrompt(
  questions: Parameters<typeof originalPromptModule>[0],
  answers?: Parameters<typeof originalPromptModule>[1]
): ReturnType<typeof originalPromptModule> {
  let cleanup: (() => void) | null = null;
  let escPressed = false;

  const promptPromise = new Promise((resolve, reject) => {
    cleanup = setupEscListener(() => {
      escPressed = true;
      // Clear the line and move cursor
      process.stdout.write('\x1B[2K\x1B[0G');
      reject(EVENT_INTERRUPTED);
    });

    originalPromptModule(questions, answers)
      .then((result) => {
        if (!escPressed) {
          resolve(result);
        }
      })
      .catch((error) => {
        if (!escPressed) {
          reject(error);
        }
      })
      .finally(() => {
        if (cleanup) {
          cleanup();
          cleanup = null;
        }
      });
  });

  // inquirer.prompt returns a PromptReturnType with an untyped .ui property.
  // This property is used internally by inquirer for UI state management.
  // Cast required due to incomplete @types/inquirer typings.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (promptPromise as any).ui = {};

  return promptPromise as ReturnType<typeof originalPromptModule>;
}

// Create wrapped prompt module preserving all PromptModule properties
// Skip in test environment to allow Jest mocking
if (!isTestEnv) {
  inquirer.prompt = Object.assign(wrappedPrompt, {
    prompts: originalPromptModule.prompts,
    registerPrompt: originalPromptModule.registerPrompt.bind(originalPromptModule),
    restoreDefaultPrompts: originalPromptModule.restoreDefaultPrompts.bind(originalPromptModule),
  }) as typeof originalPromptModule;

  // Register fuzzypath plugin (only in non-test environment)
  inquirer.registerPrompt('fuzzypath', inquirerFuzzyPath);
}

/**
 * Check if an error was caused by ESC key press.
 * @param error - The error to check
 * @returns true if the error was caused by pressing ESC
 */
export const isEscInterrupted = (error: unknown): boolean => {
  return error === EVENT_INTERRUPTED;
};

/**
 * Handle ESC interruption. Returns true if ESC was pressed.
 * Use with message for prompts without EXIT button.
 * Use without message for menus with explicit EXIT button.
 * @param error - The caught error
 * @param message - Optional message to log (silent if omitted)
 * @returns true if ESC was pressed, false otherwise
 */
export const handleEscInterrupt = (error: unknown, message?: string): boolean => {
  if (!isEscInterrupted(error)) return false;
  if (message) logger.info(message);
  return true;
};
