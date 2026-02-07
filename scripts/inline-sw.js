/**
 * Build script to inline service worker code into the main bundle
 */

const fs = require('fs');
const path = require('path');

const SW_SOURCE_PATH = path.join(__dirname, '../src/sw.ts');
const INDEX_SOURCE_PATH = path.join(__dirname, '../src/index.ts');
const INDEX_BACKUP_PATH = path.join(__dirname, '../src/index.ts.bak');

// Read the service worker code
const swCode = fs.readFileSync(SW_SOURCE_PATH, 'utf-8');

// Remove TypeScript-specific syntax that won't work in a string literal
// Remove type annotations and interface declarations
let processedSwCode = swCode
  // Remove interface declarations (they're not needed in the string)
  .replace(/interface\s+\w+\s*\{[^}]*\}/g, '')
  // Remove type annotations from function parameters
  .replace(/:\s*\w+(?:<[^>]*>)?(\[\])?\s*(?=[,\)=])/g, '')
  // Remove type annotations from variable declarations
  .replace(/:\s*(string|null|ArrayBuffer|Record<[^>]*>|ProxyConfig|Request|Response|Promise<[^>]*>)\s*(?=[=;])/g, '')
  // Remove 'as' type assertions (more careful to not break code)
  .replace(/\s+as\s+(ExtendableMessageEvent|FetchEvent|ExtendableEvent|ServiceWorkerGlobalScope)/g, '')
  // Clean up multiple consecutive newlines
  .replace(/\n\s*\n\s*\n+/g, '\n\n')
  .trim();

// Escape backticks and template literal syntax
processedSwCode = processedSwCode
  .replace(/\\/g, '\\\\')
  .replace(/`/g, '\\`')
  .replace(/\${/g, '\\${');

// Backup the original index.ts
fs.copyFileSync(INDEX_SOURCE_PATH, INDEX_BACKUP_PATH);

// Read the index file
let indexCode = fs.readFileSync(INDEX_SOURCE_PATH, 'utf-8');

// Replace the placeholder with the actual service worker code
const placeholderRegex = /const\s+SERVICE_WORKER_CODE\s*=\s*`\/\*\s*SERVICE_WORKER_CODE_PLACEHOLDER\s*\*\/`;/;
const replacement = `const SERVICE_WORKER_CODE = \`${processedSwCode}\`;`;

if (!placeholderRegex.test(indexCode)) {
  console.error('Error: Could not find SERVICE_WORKER_CODE placeholder in index.ts');
  // Restore backup
  fs.copyFileSync(INDEX_BACKUP_PATH, INDEX_SOURCE_PATH);
  fs.unlinkSync(INDEX_BACKUP_PATH);
  process.exit(1);
}

indexCode = indexCode.replace(placeholderRegex, replacement);

// Write the inlined version back to index.ts
fs.writeFileSync(INDEX_SOURCE_PATH, indexCode, 'utf-8');

console.log('✓ Service worker code inlined successfully');

