import { DEFAULT_CONFIG } from '../config/defaults';
import type { AppConfig } from '../config/schema';
import { resolveOutputPath } from '../utils/output-path';
import { inferFormatFromExtension } from '../utils/formatting';

type OutputFormat = 'pem' | 'der';

const buildConfig = (allowedDirs: string[]): AppConfig => {
  const fallbackOutput = DEFAULT_CONFIG.storage.paths.output ?? './certs';
  const outputDir = allowedDirs[0] ?? fallbackOutput;
  const finalAllowedDirs = allowedDirs.length ? allowedDirs : [outputDir];

  return {
    ...DEFAULT_CONFIG,
    storage: {
      ...DEFAULT_CONFIG.storage,
      paths: {
        ...DEFAULT_CONFIG.storage.paths,
        output: outputDir,
        allowedOutputDirs: finalAllowedDirs,
      },
    },
  };
};

const getOutputFilePath = async (
  hostname: string,
  isChain: boolean,
  outOption: string | undefined,
  config: AppConfig
): Promise<{ filePath: string; format: OutputFormat }> => {
  const defaultOutputDir = config.storage?.paths?.output || './certs';
  const allowedDirs = config.storage.paths.allowedOutputDirs;

  const inferredFormat = outOption ? inferFormatFromExtension(outOption) : undefined;
  const format: OutputFormat = inferredFormat || 'pem';
  const extension = format === 'der' ? '.der' : '.pem';
  const defaultFilename = isChain ? `${hostname}-chain${extension}` : `${hostname}${extension}`;

  const resolved = await resolveOutputPath({
    out: outOption,
    defaultDir: defaultOutputDir,
    defaultFilename,
    extension,
    createDir: false,
    allowedDirs,
  });

  return { filePath: resolved.filePath, format };
};

describe('get output path resolution (unit)', () => {
  test('defaults to PEM with chain suffix', async () => {
    const config = buildConfig(['./certs']);
    const result = await getOutputFilePath('example.com', true, undefined, config);

    expect(result.format).toBe('pem');
    expect(result.filePath).toContain('example.com-chain.pem');
  });

  test('infers DER format from .der output', async () => {
    const config = buildConfig(['./certs']);
    const result = await getOutputFilePath('example.com', false, './certs/cert.der', config);

    expect(result.format).toBe('der');
    expect(result.filePath).toContain('cert.der');
  });
});
