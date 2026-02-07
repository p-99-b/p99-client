# P99 Client - Service Worker Proxy

A TypeScript library that creates a service worker to intercept all fetch requests from a web application and proxy them through an HTTP/3 connection to a cloud server.

## Features

- 🔄 Intercepts all fetch requests automatically
- 🌐 Proxies requests through HTTP/3 to a cloud server
- 📦 Single-file solution - service worker is automatically inlined during build
- 🔧 TypeScript support with full type definitions
- 🛡️ Automatic fallback to direct requests if proxy fails
- 🛠️ Easy to debug - service worker code is in a separate file during development

## Installation

```bash
npm install
npm run build
```

## Usage

### 1. Include the built file in your web application

Copy the built file from `dist/` to your web application's public directory:
- `dist/index.js` - Complete client script (includes service worker inline)

### 2. Include the script in your HTML

```html
<!DOCTYPE html>
<html>
<head>
    <title>My App</title>
</head>
<body>
    <!-- Your app content -->
    
    <!-- Include P99 Client -->
    <script src="./dist/index.js"></script>
    <script>
        // Initialize the proxy client
        P99Client.init({
            edge: ['https://edge1.example.com', 'https://edge2.example.com'],
            customer: 'your-customer-token',
            scope: './' // Optional, defaults to './'
        }).then(() => {
            console.log('P99 Client initialized successfully');
        }).catch((error) => {
            console.error('Failed to initialize P99 Client:', error);
        });
    </script>
</body>
</html>
```

### 3. Using as ES Module

```javascript
import { p99_init } from './dist/index.js';

await p99_init(
    ['https://edge1.example.com', 'https://edge2.example.com'],
    'your-customer-token'
);
```

## Configuration

### `p99_init(edge: string[], customer: string)`

- `edge` (required): An array of edge node URLs to route requests through
- `customer` (required): Customer token for authentication

## How It Works

1. **Registration**: The main script registers a service worker that will intercept all network requests.

2. **Interception**: The service worker listens for all `fetch` events from your application.

3. **Tunnel Management**: 
   - Maintains persistent connections to all edge nodes
   - Measures RTT continuously (every 1 second)
   - Routes requests through the fastest tunnel based on exponential moving average

4. **Proxying**: Each intercepted request is:
   - Encapsulated with metadata in headers
   - Sent to the fastest edge node via HTTP/3
   - The edge node forwards the request to the destination server
   - Response is tunneled back to your application

5. **Performance Tracking**: 
   - Tracks RTT for all requests
   - Posts performance data to cloud endpoint every 30 seconds
   - Automatically posts when buffer reaches 100 requests

## Development

The service worker code is kept in a separate file (`src/sw.ts`) for easy debugging and development. During the build process, it's automatically inlined into the main script.

```bash
# Build the project (automatically inlines service worker)
npm run build

# Watch mode (rebuilds on changes)
npm run watch
```

### Project Structure

- `src/index.ts` - Main client script (contains placeholder for service worker)
- `src/sw.ts` - Service worker code (inlined during build)
- `scripts/inline-sw.js` - Build script that inlines the service worker
- `dist/index.js` - Final output (single file with inlined service worker)

## Browser Support

- Chrome/Edge 88+
- Firefox 78+
- Safari 14.1+

Service Workers require HTTPS (except for localhost).

## License

MIT

