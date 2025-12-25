import path from 'path';
import { getPathModule, isWindowsPath, normalizeSeparators } from './path-utils';

describe('path-utils', () => {
  test('isWindowsPath detects drive letters and UNC paths', () => {
    expect(isWindowsPath('C:\\Users\\test\\file.txt')).toBe(true);
    expect(isWindowsPath('C:/Users/test/file.txt')).toBe(true);
    expect(isWindowsPath('\\\\server\\share\\file.txt')).toBe(true);
    expect(isWindowsPath('/tmp/file.txt')).toBe(false);
  });

  test('getPathModule uses win32 for Windows-style paths', () => {
    expect(getPathModule('C:\\Users\\test')).toBe(path.win32);
    expect(getPathModule('/tmp/test')).toBe(path);
  });

  test('normalizeSeparators replaces mixed separators', () => {
    expect(normalizeSeparators('C:\\Users\\test\\file.txt', '/')).toBe('C:/Users/test/file.txt');
    expect(normalizeSeparators('C:/Users//test\\\\file.txt', '/')).toBe('C:/Users/test/file.txt');
  });
});
