/**
 * Post-build script to clean up and ensure correct output
 */

const fs = require('fs');
const path = require('path');

const DIST_INDEX = path.join(__dirname, '../dist/index.js');
const DIST_SW = path.join(__dirname, '../dist/sw.js');
const INDEX_SOURCE_PATH = path.join(__dirname, '../src/index.ts');
const INDEX_BACKUP_PATH = path.join(__dirname, '../src/index.ts.bak');

// Read the compiled index.js
if (fs.existsSync(DIST_INDEX)) {
  let indexCode = fs.readFileSync(DIST_INDEX, 'utf-8');
  
  // The service worker code should already be inlined, but let's verify
  if (indexCode.includes('SERVICE_WORKER_CODE_PLACEHOLDER')) {
    console.error('Error: Service worker code was not properly inlined!');
    process.exit(1);
  }
  
  console.log('✓ Build output verified');
}

// Remove the separate sw.js file if it exists (we don't need it)
if (fs.existsSync(DIST_SW)) {
  fs.unlinkSync(DIST_SW);
  console.log('✓ Removed separate service worker file');
}

// Restore the original index.ts from backup
if (fs.existsSync(INDEX_BACKUP_PATH)) {
  fs.copyFileSync(INDEX_BACKUP_PATH, INDEX_SOURCE_PATH);
  fs.unlinkSync(INDEX_BACKUP_PATH);
  console.log('✓ Restored original index.ts');
}

