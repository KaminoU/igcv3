import fs from 'fs';
import inquirer from 'inquirer';
import { PromptUtils } from './prompts';
import type { ConfigPreset } from '../config/schema';

jest.mock('fs');
jest.mock('inquirer');

const promptMock = inquirer.prompt as unknown as jest.MockedFunction<typeof inquirer.prompt>;

describe('PromptUtils', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('createPathExcludeFilter', () => {
    test('excludes standard directories', () => {
      const filter = PromptUtils.createPathExcludeFilter(['.pem']);
      expect(filter('node_modules')).toBe(true);
      expect(filter('.git')).toBe(true);
    });

    test('allows directories to be traversed', () => {
      (fs.statSync as jest.Mock).mockReturnValue({ isDirectory: () => true });
      const filter = PromptUtils.createPathExcludeFilter(['.pem']);
      expect(filter('certs')).toBe(false);
    });

    test('allows files with matching extensions', () => {
      (fs.statSync as jest.Mock).mockReturnValue({ isDirectory: () => false });
      const filter = PromptUtils.createPathExcludeFilter(['.pem']);
      expect(filter('certs/test.pem')).toBe(false);
    });

    test('excludes files with non-matching extensions', () => {
      (fs.statSync as jest.Mock).mockReturnValue({ isDirectory: () => false });
      const filter = PromptUtils.createPathExcludeFilter(['.pem']);
      expect(filter('certs/test.txt')).toBe(true);
    });

    test('excludes when statSync throws', () => {
      (fs.statSync as jest.Mock).mockImplementation(() => {
        throw new Error('boom');
      });
      const filter = PromptUtils.createPathExcludeFilter(['.pem']);
      expect(filter('certs/test.pem')).toBe(true);
    });
  });

  describe('promptFuzzyPath', () => {
    test('returns selected value', async () => {
      promptMock.mockResolvedValue({ file: 'cert.pem' });
      const result = await PromptUtils.promptFuzzyPath({ name: 'file', type: 'fuzzypath' });
      expect(result).toBe('cert.pem');
    });

    test('throws when no answer is provided', async () => {
      promptMock.mockResolvedValue({});
      await expect(
        PromptUtils.promptFuzzyPath({ name: 'file', type: 'fuzzypath' })
      ).rejects.toThrow('No answer provided');
    });
  });

  describe('selectPreset', () => {
    test('returns chosen preset', async () => {
      promptMock.mockResolvedValue({ presetName: 'web-standard' });
      const presets: ConfigPreset[] | Record<string, ConfigPreset> = {
        'web-standard': { description: 'Web' },
      };
      const result = await PromptUtils.selectPreset(presets as Record<string, ConfigPreset>);
      expect(result).toBe('web-standard');
      expect(inquirer.prompt).toHaveBeenCalled();
    });
  });

  describe('promptManualDetails', () => {
    test('returns answers with keyAlgo=rsa', async () => {
      promptMock.mockResolvedValue({
        organizationName: 'Org',
        organizationalUnitName: 'IT',
        countryName: 'FR',
        stateOrProvinceName: 'IDF',
        localityName: 'Paris',
        validityDays: 365,
        sanInput: '',
        keySize: 2048,
      });
      const result = await PromptUtils.promptManualDetails({
        organizationName: 'Org',
        organizationalUnitName: 'IT',
        countryName: 'FR',
        stateOrProvinceName: 'IDF',
        localityName: 'Paris',
        validityDays: 365,
      });
      expect(result.keyAlgo).toBe('rsa');
      expect(result.keySize).toBe(2048);
    });
  });

  describe('promptForVariables', () => {
    test('skips variables already provided', async () => {
      const preset: ConfigPreset = {
        description: 'preset',
        variables: {
          PROJECT: { type: 'input', message: 'Project' },
          ENV: { type: 'input', message: 'Env' },
        },
      };
      promptMock.mockResolvedValue({ ENV: 'prod' });
      const result = await PromptUtils.promptForVariables(preset, { PROJECT: 'foo' });
      expect(inquirer.prompt).toHaveBeenCalledTimes(1);
      expect(result).toEqual({ ENV: 'prod' });
    });

    test('returns empty when no variables', async () => {
      const preset: ConfigPreset = { description: 'preset' };
      const result = await PromptUtils.promptForVariables(preset, {});
      expect(result).toEqual({});
      expect(inquirer.prompt).not.toHaveBeenCalled();
    });

    test('builds validation and filter for variables', async () => {
      const preset: ConfigPreset = {
        description: 'preset',
        variables: {
          PROJECT: { type: 'input', message: 'Project', validate: '^[a-z]+$' },
        },
      };

      promptMock.mockImplementation(async (questions: unknown) => {
        const [question] = questions as Array<{
          name: string;
          validate: (input: string) => true | string;
          filter: (input: string) => string;
        }>;
        if (!question) {
          throw new Error('Expected a question to be provided');
        }
        expect(question.name).toBe('PROJECT');
        expect(question.validate('bad1')).toBe('Invalid format. Expected pattern: ^[a-z]+$');
        expect(question.validate('ok')).toBe(true);
        expect(question.filter('  trim  ')).toBe('trim');
        return { PROJECT: 'ok' };
      });

      const result = await PromptUtils.promptForVariables(preset, {});

      expect(result).toEqual({ PROJECT: 'ok' });
    });
  });
});
