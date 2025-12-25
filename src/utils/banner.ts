import type { AppConfig } from '../config/schema';
import { clearScreen } from './formatting';
import { logger } from './logger';

const BANNER_LINES = [
  '    {B}    _____         _____         _____         _____            {R}',
  '    {F} __{B}|{F}_    {B}|__   {F}__{B}|{F}___  {B}|__   {F}__{B}|{F}___  {B}|__   {F2}__{B}|   {F2}_{B} |__   {F2}______ {R}',
  '    {F}|    |      {B}| {F}|   ___|    {B}| {F}|   ___|    {B}| {F2}\\  \\  //    {B}| {F2}|___   |{R}',
  '    {F}|    |      {B}| {F}|   |  |    {B}| {F}|   |__     {B}| |{F2}\\  \\//     {B}| {F2}|___   |{R}',
  '    {F}|____|    {B}__| {F}|______|  {B}__| {F}|______|  {B}__| |_{F2}\\__/    {B}__| {F2}|______|{R}',
  '    {B}   |_____|       |_____|       |_____|       |_____|           {R}',
];

/**
 * Returns the IGCv3 ASCII banner as a string.
 */
export function getBannerString(): string {
  return (
    '\n' +
    BANNER_LINES.map((line) => {
      let colored = line;
      colored = colored.replaceAll('{B}', '\x1b[0m\x1b[90m'); // Bright Black (Gray)
      colored = colored.replaceAll('{F}', '\x1b[1;32m'); // Bold Green
      colored = colored.replaceAll('{F2}', '\x1b[1;31m'); // Red
      colored = colored.replaceAll('{R}', '\x1b[0m'); // Reset
      return colored;
    }).join('\n') +
    '\n'
  );
}

/**
 * Check if banner/clear should be suppressed via environment variables.
 * Respects: CI=true, IGC_NO_BANNER=1, IGC_NO_CLEAR=1
 */
function shouldSuppressBanner(): boolean {
  return (
    process.env.CI === 'true' ||
    process.env.IGC_NO_BANNER === '1' ||
    process.env.IGC_NO_BANNER === 'true'
  );
}

function shouldSuppressClear(): boolean {
  return (
    process.env.CI === 'true' ||
    process.env.IGC_NO_CLEAR === '1' ||
    process.env.IGC_NO_CLEAR === 'true'
  );
}

/**
 * Displays the IGCv3 ASCII banner.
 * Colors:
 * {B} -> Bright Black (Gray)
 * {F} -> Green
 * {F2} -> Red
 * {R} -> Reset
 *
 * Respects environment variables:
 * - CI=true : Suppresses both banner and clear (for CI/CD)
 * - IGC_NO_BANNER=1 : Suppresses banner only
 * - IGC_NO_CLEAR=1 : Suppresses clear only
 */
export function printBanner(config?: AppConfig): void {
  const ui = config?.ui;

  // Check env first, then config (default true if undefined)
  if (!shouldSuppressClear() && ui?.clearOnBanner !== false) {
    clearScreen();
  }

  if (!shouldSuppressBanner() && ui?.showBanner !== false) {
    logger.raw(getBannerString());
  }
}
