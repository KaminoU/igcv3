import { ConfigService } from '../config/service';
import { logger } from '../utils/logger';
import { EccProvider } from './ecc-provider';
import { PkiService } from './pki.service';
import { createServiceContainer, getContainer, resetContainer, setContainer } from './container';

describe('service container', () => {
  beforeEach(() => {
    resetContainer();
  });

  test('createServiceContainer lazily caches services', () => {
    const container = createServiceContainer();

    const configA = container.configService;
    const configB = container.configService;
    expect(configA).toBe(configB);

    const eccA = container.eccProvider;
    const eccB = container.eccProvider;
    expect(eccA).toBe(eccB);

    const pkiA = container.pkiService;
    const pkiB = container.pkiService;
    expect(pkiA).toBe(pkiB);
  });

  test('pkiService uses container eccProvider', () => {
    const container = createServiceContainer();
    const pkiService = container.pkiService as unknown as { eccProvider: EccProvider };
    expect(pkiService.eccProvider).toBe(container.eccProvider);
  });

  test('getContainer returns singleton until reset', () => {
    const first = getContainer();
    const second = getContainer();
    expect(first).toBe(second);

    resetContainer();
    const third = getContainer();
    expect(third).not.toBe(first);
  });

  test('setContainer overrides global container', () => {
    const mockContainer = {
      configService: new ConfigService({ isTest: true }),
      logger,
      eccProvider: new EccProvider(),
      pkiService: new PkiService(new EccProvider()),
    };

    setContainer(mockContainer);
    expect(getContainer()).toBe(mockContainer);
  });
});
