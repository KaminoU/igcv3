import { logger, LogLevel } from './logger';

describe('Logger', () => {
  let stdoutSpy: jest.SpyInstance;
  let stderrSpy: jest.SpyInstance;

  beforeEach(() => {
    // Reset config before each test
    logger.configure({
      level: LogLevel.INFO,
      showTimestamp: false,
      timestampFormat: 'yyyy-MM-dd HH:mm:ss',
      showPid: false,
      showIcons: true,
    });

    const mockStdoutWrite = ((chunk: string | Uint8Array): boolean => {
      void chunk;
      return true;
    }) as unknown as typeof process.stdout.write;

    const mockStderrWrite = ((chunk: string | Uint8Array): boolean => {
      void chunk;
      return true;
    }) as unknown as typeof process.stderr.write;

    stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(mockStdoutWrite);
    stderrSpy = jest.spyOn(process.stderr, 'write').mockImplementation(mockStderrWrite);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('should log info messages by default', () => {
    logger.info('Hello World');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringContaining('Hello World'));
  });

  test('should not log debug messages by default (level INFO)', () => {
    logger.debug('Hidden message');
    expect(stdoutSpy).not.toHaveBeenCalled();
  });

  test('should log debug messages when level is DEBUG', () => {
    logger.setLevel(LogLevel.DEBUG);
    logger.debug('Visible message');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringContaining('Visible message'));
  });

  test('should log error messages to stderr', () => {
    logger.error('Critical failure');
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('Critical failure'));
  });

  test('should respect silent mode for info/warn/debug but NOT for errors', () => {
    logger.setLevel(LogLevel.SILENT);
    logger.info('Shhh');
    logger.warn('Warning');
    logger.debug('Debug');
    expect(stdoutSpy).not.toHaveBeenCalled();
    expect(stderrSpy).not.toHaveBeenCalled();

    // Errors should ALWAYS be logged, even in silent mode
    logger.error('Boom');
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining('Boom'));
  });

  test('should NOT include timestamp when showTimestamp is false', () => {
    logger.configure({ showTimestamp: false });
    logger.info('No time');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringContaining('No time'));
    expect(stdoutSpy).not.toHaveBeenCalledWith(expect.stringMatching(/\d{4}-\d{2}-\d{2}/));
  });

  test('should include timestamp when configured', () => {
    logger.configure({ showTimestamp: true });
    logger.info('Time check');
    // Regex to match YYYY-MM-DD HH:mm:ss format roughly
    expect(stdoutSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/)
    );
  });

  test('should use custom timestamp format', () => {
    logger.configure({ showTimestamp: true, timestampFormat: 'yyyy/MM/dd' });
    logger.info('Custom Time');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringMatching(/\d{4}\/\d{2}\/\d{2}/));
  });

  test('should include PID when configured', () => {
    logger.configure({ showPid: true, showTimestamp: false });
    logger.info('PID check');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringContaining(`PID:${process.pid}`));
  });

  test('should allow custom icons', () => {
    logger.configure({
      icons: { info: '🦄' },
    });
    logger.info('Magic');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringContaining('🦄'));
  });

  test('should allow custom colors', () => {
    logger.configure({
      colors: { info: 'magenta' },
    });
    logger.info('Pinky');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringContaining('Pinky'));
  });

  test('should fallback to white for invalid colors', () => {
    logger.configure({
      colors: { info: 'invalidColorName' },
    });
    logger.info('Fallback');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringContaining('Fallback'));
  });

  test('should return true for isSilent() when level is SILENT', () => {
    logger.setLevel(LogLevel.SILENT);
    expect(logger.isSilent()).toBe(true);
  });

  test('should return false for isSilent() when level is not SILENT', () => {
    logger.setLevel(LogLevel.INFO);
    expect(logger.isSilent()).toBe(false);
    logger.setLevel(LogLevel.DEBUG);
    expect(logger.isSilent()).toBe(false);
    logger.setLevel(LogLevel.ERROR);
    expect(logger.isSilent()).toBe(false);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // raw() and output() tests
  // ─────────────────────────────────────────────────────────────────────────────

  test('raw() should respect silent mode', () => {
    logger.setLevel(LogLevel.SILENT);
    logger.raw('Raw message');
    expect(stdoutSpy).not.toHaveBeenCalled();
  });

  test('raw() should output when level is INFO or below', () => {
    logger.setLevel(LogLevel.INFO);
    logger.raw('Raw message');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringContaining('Raw message'));
  });

  test('output() should always print regardless of log level', () => {
    logger.setLevel(LogLevel.SILENT);
    logger.output('Output message');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringContaining('Output message'));
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // resolveLogLevel() tests
  // ─────────────────────────────────────────────────────────────────────────────

  test('resolveLogLevel() should return SILENT when silent option is true', () => {
    const level = logger.resolveLogLevel({ silent: true }, LogLevel.INFO);
    expect(level).toBe(LogLevel.SILENT);
  });

  test('resolveLogLevel() should return DEBUG when debug option is true', () => {
    const level = logger.resolveLogLevel({ debug: true }, LogLevel.INFO);
    expect(level).toBe(LogLevel.DEBUG);
  });

  test('resolveLogLevel() should prioritize silent over debug', () => {
    const level = logger.resolveLogLevel({ silent: true, debug: true }, LogLevel.INFO);
    expect(level).toBe(LogLevel.SILENT);
  });

  test('resolveLogLevel() should parse logLevel string option', () => {
    expect(logger.resolveLogLevel({ logLevel: 'warn' }, LogLevel.INFO)).toBe(LogLevel.WARN);
    expect(logger.resolveLogLevel({ logLevel: 'error' }, LogLevel.INFO)).toBe(LogLevel.ERROR);
    expect(logger.resolveLogLevel({ logLevel: 'DEBUG' }, LogLevel.INFO)).toBe(LogLevel.DEBUG);
  });

  test('resolveLogLevel() should return current level for invalid logLevel', () => {
    const level = logger.resolveLogLevel({ logLevel: 'invalid' }, LogLevel.WARN);
    expect(level).toBe(LogLevel.WARN);
  });

  test('resolveLogLevel() should return current level when no options', () => {
    const level = logger.resolveLogLevel({}, LogLevel.ERROR);
    expect(level).toBe(LogLevel.ERROR);
  });

  // ─────────────────────────────────────────────────────────────────────────────
  // Style helper tests
  // ─────────────────────────────────────────────────────────────────────────────

  test('style() should apply color', () => {
    const styled = logger.style('Test', { color: 'red' });
    expect(styled).toContain('Test');
  });

  test('bold() should return bold text', () => {
    const bolded = logger.bold('Bold text');
    expect(bolded).toContain('Bold text');
  });

  test('heading() should return styled heading', () => {
    const heading = logger.heading('Title');
    expect(heading).toContain('Title');
  });

  test('label() should return yellow styled text', () => {
    const label = logger.label('Label');
    expect(label).toContain('Label');
  });

  test('muted() should return gray styled text', () => {
    const muted = logger.muted('Muted');
    expect(muted).toContain('Muted');
  });

  test('success() should log success message', () => {
    logger.success('Operation completed');
    expect(stdoutSpy).toHaveBeenCalledWith(expect.stringContaining('Operation completed'));
  });
});
