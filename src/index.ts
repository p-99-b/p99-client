/**
 * P99 Client - Service Worker Proxy
 * 
 * This script registers a service worker that intercepts all fetch requests
 * and proxies them through an HTTP/3 connection to a cloud server.
 */

/**
 * Service worker code will be inlined here during build
 * @build-inline:src/sw.ts
 */
const SERVICE_WORKER_CODE = `/* SERVICE_WORKER_CODE_PLACEHOLDER */`;

/**
 * Get the script tag's id attribute for this script.
 * 
 * @returns The id attribute value, or null if not found
 */
function getScriptId(): string | null {
  if (typeof document === 'undefined') {
    return null;
  }

  // Use document.currentScript to get the currently executing script tag
  const currentScript = document.currentScript as HTMLScriptElement | null;
  
  if (currentScript && currentScript.id) {
    return currentScript.id;
  }

  // Fallback: search for script tags with id attribute
  // This is less reliable but works if currentScript is not available
  const scripts = document.getElementsByTagName('script');
  for (let i = scripts.length - 1; i >= 0; i--) {
    const script = scripts[i];
    if (script.id) {
      return script.id;
    }
  }

  return null;
}

/**
 * Initialize the P99 proxy client by registering the service worker.
 * 
 * @param edge An array of edge node URLs to race requests to
 * @param customer The customer token for authentication
 * @returns The service worker registration
 */
export async function p99_init(edge: string[], customer: string): Promise<ServiceWorkerRegistration> {
  if (!('serviceWorker' in navigator)) {
    throw new Error('service workers are not supported in this browser');
  }

  if (!Array.isArray(edge) || edge.length === 0) {
    throw new Error('edge must be a non-empty array of URLs');
  }

  if (!customer || typeof customer !== 'string') {
    throw new Error('customer must be a non-empty string');
  }

  // Get the script tag's id attribute
  const scriptId = getScriptId();

  try {
    const registration = await navigator.serviceWorker.register(URL.createObjectURL(new Blob([SERVICE_WORKER_CODE], { type: 'application/javascript' })), { scope: '/' });

    // Wait for service worker to be ready before sending config
    const sendConfig = (sw: ServiceWorker) => {
      sw.postMessage({ 
        type: 'CONFIG', 
        urls: edge,
        customer: customer,
        id: scriptId 
      });
    };

    if (registration.active) {
      sendConfig(registration.active);
    } else if (registration.installing) {
      registration.installing.addEventListener('statechange', () => {
        if (registration.installing?.state === 'activated' && registration.active) {
          sendConfig(registration.active);
        }
      });
    } else if (registration.waiting) {
      sendConfig(registration.waiting);
    }

    return registration;
  } catch (error) {
    throw new Error(`failed to register service worker: ${error}`);
  }
}

/**
 * Unregister the service worker and stop proxying.
 * 
 * @returns true if the service worker was unregistered, false otherwise
 */
export async function p99_unregister_worker(): Promise<boolean> {
  if ('serviceWorker' in navigator) {
    const registrations = await navigator.serviceWorker.getRegistrations();

    for (const registration of registrations) {
      await registration.unregister();
    }
    return true;
  }
  return false;
}

