import fs from 'fs';
import path from 'path';
import { DEFAULT_CONFIG } from '../config/defaults';
import type { AppConfig } from '../config/schema';
import { INTERNAL_CONFIG_PATH } from '../config/constants';
import * as fileUtils from '../utils/file';
import * as outputPath from '../utils/output-path';
import { runScaffold } from './scaffold';

const baseConfig = (): AppConfig => JSON.parse(JSON.stringify(DEFAULT_CONFIG)) as AppConfig;

describe('runScaffold', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('accepts Windows-style output paths', async () => {
    const config = baseConfig();
    config.storage.paths.allowedOutputDirs = ['C:\\'];

    const fileExistsSpy = jest.spyOn(fileUtils, 'fileExists').mockReturnValue(true);
    const ensureDirSpy = jest.spyOn(fileUtils, 'ensureDir').mockReturnValue(true);
    const assertAllowedSpy = jest
      .spyOn(outputPath, 'assertAllowedOutputPath')
      .mockResolvedValue(undefined);
    const copySpy = jest.spyOn(fs, 'copyFileSync').mockImplementation(() => undefined);

    const configService = {
      getConfig: () => config,
    } as unknown as import('../config/service').ConfigService;

    await runScaffold(
      { template: 'config', out: 'C:\\Users\\test\\igcv3.conf.yml', force: true },
      { configService }
    );

    const expected = path.win32.join('C:\\Users\\test', 'igcv3.conf.yml');
    expect(assertAllowedSpy).toHaveBeenCalledWith(expected, ['C:\\']);
    expect(copySpy).toHaveBeenCalledWith(INTERNAL_CONFIG_PATH, expected);
    expect(ensureDirSpy).toHaveBeenCalledWith(path.win32.resolve('C:\\Users\\test'));
    expect(fileExistsSpy).toHaveBeenCalled();
  });
});
