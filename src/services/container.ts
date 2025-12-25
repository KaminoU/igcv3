/**
 * Dependency Injection Container - Composition Root for igcv3 services.
 *
 * This module provides a centralized service container that manages the lifecycle
 * and dependencies of all application services. It implements the Composition Root
 * pattern, ensuring that all service wiring happens in a single location.
 *
 * @remarks
 * Benefits of this pattern:
 * - Services are decoupled from their dependencies
 * - Easy to mock services in tests
 * - Single point of configuration for all services
 * - Clear dependency graph
 *
 * @module services/container
 */

import { ConfigService } from '../config/service';
import { logger, type Logger } from '../utils/logger';
import { EccProvider } from './ecc-provider';
import { PkiService } from './pki.service';

/**
 * Service container holding all application service instances.
 *
 * @remarks
 * All services are lazily instantiated on first access and cached for reuse.
 * The container manages the dependency graph and ensures proper initialization order.
 */
export interface ServiceContainer {
  /** Configuration service for app settings */
  readonly configService: ConfigService;
  /** Logger instance */
  readonly logger: Logger;
  /** ECC cryptographic provider */
  readonly eccProvider: EccProvider;
  /** PKI service for key/CSR operations */
  readonly pkiService: PkiService;
}

/**
 * Internal state for lazy service initialization.
 */
interface ServiceState {
  configService?: ConfigService;
  logger?: Logger;
  eccProvider?: EccProvider;
  pkiService?: PkiService;
}

/**
 * Create a new service container with all dependencies wired.
 *
 * This is the composition root for the application. All service dependencies
 * are resolved here, making the dependency graph explicit and testable.
 *
 * @returns A fully configured service container
 *
 * @example
 * ```typescript
 * // Production usage (in index.ts)
 * const container = createServiceContainer();
 * const config = container.configService.getConfig();
 *
 * // Test usage with custom services
 * const mockEccProvider = new EccProvider();
 * const mockPkiService = new PkiService(mockEccProvider);
 * ```
 */
export function createServiceContainer(): ServiceContainer {
  const state: ServiceState = {};

  return {
    get configService(): ConfigService {
      if (!state.configService) {
        state.configService = new ConfigService({ isTest: process.env.NODE_ENV === 'test' });
      }
      return state.configService;
    },

    get logger(): Logger {
      if (!state.logger) {
        state.logger = logger;
      }
      return state.logger;
    },

    get eccProvider(): EccProvider {
      if (!state.eccProvider) {
        state.eccProvider = new EccProvider();
      }
      return state.eccProvider;
    },

    get pkiService(): PkiService {
      if (!state.pkiService) {
        // Ensure eccProvider is created first (dependency)
        state.pkiService = new PkiService(this.eccProvider);
      }
      return state.pkiService;
    },
  };
}

/**
 * Global service container instance.
 *
 * @remarks
 * This is the singleton container used by the application.
 * For testing, use `createServiceContainer()` to create isolated instances,
 * or use `resetContainer()` to reset the global instance.
 */
let globalContainer: ServiceContainer | null = null;

/**
 * Get the global service container, creating it if necessary.
 *
 * @returns The global service container instance
 *
 * @example
 * ```typescript
 * const container = getContainer();
 * const config = container.configService.getConfig();
 * ```
 */
export function getContainer(): ServiceContainer {
  if (!globalContainer) {
    globalContainer = createServiceContainer();
  }
  return globalContainer;
}

/**
 * Reset the global container (for testing).
 *
 * @remarks
 * This function should only be used in tests to ensure a clean state
 * between test cases. It creates a fresh container with new service instances.
 */
export function resetContainer(): void {
  globalContainer = null;
}

/**
 * Set a custom container (for testing with mocks).
 *
 * @param container - Custom container with mock services
 *
 * @example
 * ```typescript
 * // In tests
 * const mockContainer = {
 *   configService: new MockConfigService(),
 *   eccProvider: new MockEccProvider(),
 *   pkiService: new MockPkiService(),
 * };
 * setContainer(mockContainer);
 * ```
 */
export function setContainer(container: ServiceContainer): void {
  globalContainer = container;
}
