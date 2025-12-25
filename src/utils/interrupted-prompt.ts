/**
 * Inquirer ESC key handling utilities.
 * Wraps inquirer prompts to support ESC key for exit/back navigation.
 * @module utils/interrupted-prompt
 */

import inquirer from 'inquirer';
import inquirerFuzzyPath from 'inquirer-fuzzy-path';
import InterruptedPrompt from 'inquirer-interrupted-prompt';
import { logger } from './logger';

// Register all default prompts with ESC key support
InterruptedPrompt.replaceAllDefaults(inquirer);

// Register fuzzypath plugin with ESC key support
inquirer.registerPrompt('fuzzypath', InterruptedPrompt.from(inquirerFuzzyPath));

/** String thrown when ESC key is pressed */
export const EVENT_INTERRUPTED = InterruptedPrompt.EVENT_INTERRUPTED;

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
