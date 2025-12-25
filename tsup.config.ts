import { copyFileSync, readdirSync } from 'fs';
import { join } from 'path';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['cjs'], // CommonJS for Node.js
  target: 'node18', // Target Node.js 18+
  clean: true, // Clean dist folder before build
  minify: true, // Minify output
  sourcemap: true, // Generate sourcemaps for debugging
  splitting: false, // No code splitting for single CLI file
  async onSuccess() {
    // Copy YAML config files to dist (pure Node.js, no copyfiles dependency)
    const srcDir = 'src/config';
    const destDir = 'dist';
    const files = readdirSync(srcDir).filter((f) => f.endsWith('.yml'));
    for (const file of files) {
      copyFileSync(join(srcDir, file), join(destDir, file));
    }
    console.log(`✓ Copied ${files.length} YAML files to dist/`);
  },
});
