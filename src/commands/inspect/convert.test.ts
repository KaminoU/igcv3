import fsPromises from 'fs/promises';
import { writeConversionOutput } from './convert';

jest.mock('fs/promises', () => {
  const writeFile = jest.fn();
  return {
    __esModule: true,
    default: { writeFile },
    writeFile,
  };
});

jest.mock('../../utils/file', () => ({
  ensureParentDirAsync: jest.fn(),
}));

const { ensureParentDirAsync } = jest.requireMock('../../utils/file');

describe('writeConversionOutput', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('accepts Windows-style output paths when allowed', async () => {
    const outPath = 'C:\\Users\\test\\out.pem';
    const writeMock = fsPromises.writeFile as jest.MockedFunction<typeof fsPromises.writeFile>;
    writeMock.mockResolvedValue();
    ensureParentDirAsync.mockResolvedValue(false);

    await writeConversionOutput('data', 'pem', outPath, ['C:\\']);

    expect(writeMock).toHaveBeenCalledWith(outPath, 'data');
  });
});
