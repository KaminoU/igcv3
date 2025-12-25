import os from 'os';
import { alignRows } from './formatting';
import { logger } from './logger';

export const showSystemInfo = (configPath?: string) => {
  const resolvedConfigPath = configPath || 'Default (Internal)';
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pkg = require('../../package.json');

  logger.output(logger.heading('ℹ️  System Information'));
  logger.output(logger.muted('----------------------------------------'));

  const info = [
    { label: 'Name', value: pkg.name },
    { label: 'Description', value: pkg.description },
    { label: 'Author', value: pkg.author },
    { label: 'Version', value: pkg.version },
    { label: 'Node.js', value: process.version },
    { label: 'OS', value: `${os.type()} ${os.release()} (${os.arch()})` },
    { label: 'Config', value: resolvedConfigPath },
    { label: 'CWD', value: process.cwd() },
  ];

  logger.output(alignRows(info));
  logger.output(logger.muted('----------------------------------------\n'));
};
