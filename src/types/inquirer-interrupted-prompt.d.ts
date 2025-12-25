/**
 * Type declarations for inquirer-interrupted-prompt v1.x
 */
declare module 'inquirer-interrupted-prompt' {
  import type inquirer from 'inquirer';

  interface InterruptedPromptModule {
    /** Replace all default inquirer prompts with interrupted versions */
    replaceAllDefaults(inquirerInstance: typeof inquirer): void;

    /** Convert a specific prompt class to support ESC key interruption */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    from<T extends new (...args: any[]) => any>(promptClass: T): T;

    /** String thrown when ESC key is pressed */
    EVENT_INTERRUPTED: string;
  }

  const InterruptedPrompt: InterruptedPromptModule;
  export default InterruptedPrompt;
}
