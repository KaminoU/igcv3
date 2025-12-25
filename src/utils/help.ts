import { Command, Help } from 'commander';
import { getBannerString } from './banner';
import { Style } from './style';

export class StyledHelp extends Help {
  formatHelp(cmd: Command, helper: Help): string {
    const output = super.formatHelp(cmd, helper);

    // Check for silent mode in raw args to avoid parsing issues
    const isSilent = process.argv.includes('--silent') || process.argv.includes('-s');

    if (isSilent) {
      return output;
    }

    return getBannerString() + '\n' + output;
  }

  styleTitle(str: string): string {
    return Style.yellow(str);
  }

  styleOptionText(str: string): string {
    return Style.green(str);
  }

  styleArgumentText(str: string): string {
    return Style.magenta(str);
  }

  styleSubcommandText(str: string): string {
    return Style.cyan(str);
  }
}
