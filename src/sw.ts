////////////////////////////////////////////////////////////////////////////////
// P99 Service Worker - Edge Node Tunnel Management
// 
// Manages HTTP/3 tunnels to edge nodes and proxies requests over the fastest
// path. As tunnel performance changes, the fastest tunnel index is updated.
////////////////////////////////////////////////////////////////////////////////

// The interface for a request performance measurement.
interface RequestPerformance {
  request: string;   // The request identifier which can be used to identify the request in the cloud for analytics.

  stamp: number;     // The timestamp of the request in milliseconds.
  tunnel: string;    // The identity of the tunnel node which forwarded the request.
  rtt: number;       // The RTT measurement in milliseconds.
}

// The interface for an edge tunnel.
interface EdgeTunnel {
  index: number;    // The index of the tunnel in the list.

  active: boolean;  // Whether the tunnel is active and should be pinged.
  timeout: number;  // The timeout ID for the ping.

  url: string;      // The URL of the tunnel endpoint.
  identity: string; // The last returned identity of the tunnel node.

  rtt: number;      // The exponential moving average of RTT measurements.
  stamp: number;    // The timestamp of the last successful ping.
}

// The list of edge tunnels to forward requests over.
let tunnels: EdgeTunnel[] = [];

// The index of the fastest tunnel (or if there are no tunnels, Infinity).
let fastest: number = Infinity;

// The customer token is used to connect to the edge nodes.
let customer: string | null = null;

// The list of requests made through the tunnels.
let requests: RequestPerformance[] = [];

// Interval ID for periodic performance data posting
let telemetry_interval: number | null = null;

// Performance endpoint URL.
let telemetry_endpoint: string | null = null;

////////////////////////////////////////////////////////////////////////////////
// Update tunnel RTT measurements with a new measurement value using
// exponential moving average with a weight factor of 50%.
// 
// Parameters
// - tunnel: The tunnel to update.
// - identity: Identity string from the response (identifies the tunnel node).
//
// - stamp: The timestamp of the ping
// - rtt: The RTT measurement in milliseconds
////////////////////////////////////////////////////////////////////////////////
function update_tunnel_rtt(tunnel: EdgeTunnel, identity: string, stamp: number, rtt: number) {
  // Determine if the tunnel endpoint has changed since the last ping (this happens due to underlay network changes).
  if (tunnel.identity !== identity) {
    // The tunnel endpoint has changed, so we update the identity and set the RTT measurement to the latest actual measurement.
    tunnel.identity = identity;
    tunnel.rtt = rtt;
  } else{
    if (tunnel.rtt === Infinity) {
      // This is the first RTT measurement, so we set it to the latest actual measurement.
      tunnel.rtt = rtt;
    }

    // Update the RTT measurement using the exponential moving average. However, we adjust
    // the weight factor based on the direction of the change. If the RTT is improving, we
    // are cautious and use a weight factor of 0.25, otherwise we use a weight factor of 0.75.
    if (rtt > tunnel.rtt) {
      // The RTT is degrading, so we give it more weight and use a weight factor of 0.75 to speed up the rate of change.
      tunnel.rtt = (rtt * 0.75) + (tunnel.rtt * 0.25);
    } else {
      // The RTT is stable or improving, so we are cautious and use a weight factor of 0.25 to slow down the rate of change.
      tunnel.rtt = (rtt * 0.25) + (tunnel.rtt * 0.75);
    }
  }
  tunnel.stamp = stamp;

  // Determine if this is the fastest tunnel, and if so, update the fastest tunnel index to use it for future requests.
  if (tunnel.rtt < fastest) {
    fastest = tunnel.index;
  }
}

////////////////////////////////////////////////////////////////////////////////
// Ping an edge tunnel by sending a lightweight HEAD request every N seconds.
// 
// Parameters
// - tunnel: The edge tunnel to ping.
// - interval: The interval in seconds to ping the tunnel.
////////////////////////////////////////////////////////////////////////////////
function ping_tunnel(tunnel: EdgeTunnel, interval: number) {
  const stamp = performance.now();

  // Send a lightweight HEAD request to ping the tunnel.
  fetch(tunnel.url, { method: 'HEAD', keepalive: true, cache: 'no-store', headers: { 'Authorization': `Bearer ${customer}` } }).then(response => {
    const rtt = performance.now() - stamp;

    // Update RTT measurement if the response is OK and the identity is available.
    if (response.ok) {
      response.text().then(identity => {
        update_tunnel_rtt(tunnel, identity, stamp, rtt);

        // If the tunnel is active, continue with scheduling the next ping.
        if (tunnel.active) {
          tunnel.timeout = setTimeout(() => ping_tunnel(tunnel, interval), interval * 1000);
        }
      }).catch(() => {
        // The identity is not available, so we don't update the RTT measurement and terminate the tunnel.
        clearTimeout(tunnel.timeout);
        tunnel.active = false;
      });
    } else {
      // The response is not OK, so we don't update the RTT measurement and terminate the tunnel.
      clearTimeout(tunnel.timeout);
      tunnel.active = false;
    }
  }).catch(() => {
    // Fetch failed, so we don't update the RTT measurement and terminate the tunnel.
    clearTimeout(tunnel.timeout);
    tunnel.active = false;
  });
}

////////////////////////////////////////////////////////////////////////////////
// Update the list of edge tunnels. Any tunnels that are not in the new list
// are removed, and any tunnels that are in the new list which are not already
// in the list are added.
// 
// Parameters
// - urls: The list of edge tunnel URLs
////////////////////////////////////////////////////////////////////////////////
function update_tunnels(urls: string[]) {
  let update: EdgeTunnel[] = [];

  let fastest_index: number = Infinity;
  let offset: number = 0;

  // Deactivate any tunnels that are not in the new list to stop them from being pinged.
  tunnels.forEach(tunnel => {
    if (!update.find(t => t.url === tunnel.url)) {
      clearTimeout(tunnel.timeout);

      tunnel.active = false;
    }
  });

  // Scan the list of URLs and create new tunnels or update existing tunnels.
  urls.forEach(url => {
    let tunnel = tunnels.find(tunnel => tunnel.url === url);

    if (tunnel) {
      update.push({ url: url, identity: tunnel.identity, rtt: tunnel.rtt, stamp: tunnel.stamp, index: offset, active: tunnel.active, timeout: tunnel.timeout });

      if ((fastest_index === Infinity) || (tunnel.rtt < update[fastest_index].rtt)) {
        fastest_index = offset;
      }
    } else {
      update.push({ url: url, identity: '', rtt: Infinity, stamp: 0, index: offset, active: true, timeout: 0 });

      ping_tunnel(update[offset], 1);
    }
    offset += 1;
  });

  // Update the fastest tunnel index and the list of tunnels.
  fastest = fastest_index;
  tunnels = update;
}

////////////////////////////////////////////////////////////////////////////////
// Stop telemetry posting interval.
////////////////////////////////////////////////////////////////////////////////
function stop_telemetry_posting(): void {
  if (telemetry_interval !== null) {
    clearInterval(telemetry_interval);
    telemetry_interval = null;
  }
}

////////////////////////////////////////////////////////////////////////////////
// Post performance data to the cloud endpoint.
// 
// Returns
// - Promise that resolves when posting is complete
////////////////////////////////////////////////////////////////////////////////
async function post_performance_data(): Promise<void> {
  // Don't post if there's no customer token, telemetry endpoint, or no requests to post
  if (!customer || !telemetry_endpoint || requests.length === 0) {
    return;
  }

  // Copy the current requests array and clear it immediately
  // This prevents race conditions if new requests come in during posting
  const dataToPost = [...requests];
  requests = [];

  if (!telemetry_endpoint) {
    return;
  }

  try {
    const response = await fetch(telemetry_endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${customer}`,
      },
      body: JSON.stringify(dataToPost),
      keepalive: true,
    });

    if (!response.ok) {
      // If posting failed, put the data back in the requests array
      // This ensures we don't lose performance data
      requests.unshift(...dataToPost);
      console.error('P99 Performance posting failed:', response.status, response.statusText);
    }
  } catch (error) {
    // If posting failed, put the data back in the requests array
    requests.unshift(...dataToPost);
    console.error('P99 Performance posting error:', error);
  }
}

////////////////////////////////////////////////////////////////////////////////
// Listen for configuration updates from the main application thread.
// 
// Parameters
// - event: The message event containing the configuration.
////////////////////////////////////////////////////////////////////////////////
self.addEventListener('message', (event: MessageEvent) => {
  if (event.data && typeof event.data === 'object' && 'type' in event.data && event.data.type === 'CONFIG' && 'urls' in event.data) {
    // Store the customer token if provided.
    if ('customer' in event.data && typeof event.data.customer === 'string') {
      customer = event.data.customer;
    }

    if ('telemetry_endpoint' in event.data && typeof event.data.telemetry_endpoint === 'string') {
      // Stop existing interval if any
      stop_telemetry_posting();
      
      telemetry_endpoint = event.data.telemetry_endpoint;

      // Start new interval
      if (telemetry_endpoint) {
        // Initial post
        post_performance_data();
        
        telemetry_interval = setInterval(() => {
          post_performance_data();
        }, 5000) as unknown as number;
      }
    } else if ('telemetry_endpoint' in event.data && event.data.telemetry_endpoint === null) {
      // Clear telemetry endpoint and stop posting
      stop_telemetry_posting();
      telemetry_endpoint = null;
    }

    update_tunnels(event.data.urls as string[]);
  }
});

////////////////////////////////////////////////////////////////////////////////
// Intercept all fetch requests and proxy them through the fastest edge node.
////////////////////////////////////////////////////////////////////////////////
self.addEventListener('fetch', (event) => {
  const stamp = performance.now();

  const e = event as FetchEvent;
  const t = fastest !== Infinity ? tunnels[fastest] : null;
  const i = crypto.randomUUID();

  if (t !== null) {
    // Encapsulate the request and send it to the tunnel node.
    e.respondWith(encapsulate_request(e.request, t, i, stamp));
  } else {
    // No tunnel is available, so we fallback to direct request without encapsulation.
    e.respondWith(direct_request(e.request, i, stamp));
  }
});

////////////////////////////////////////////////////////////////////////////////
// Encapsulate the original request and send it to the tunnel node.
// The tunnel server will extract the original request details and forward it.
// 
// Parameters
// - request: The original fetch request to encapsulate
// - tunnel: The tunnel to route through
// - identifier: Unique identifier for this request
// - stamp: Timestamp when the request started
// 
// Returns
// - The response from the tunnel node (which contains the destination server's response)
////////////////////////////////////////////////////////////////////////////////
async function encapsulate_request(request: Request, tunnel: EdgeTunnel, identifier: string, stamp: number): Promise<Response> {
  // Build headers object from the original request
  const requestHeaders: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    requestHeaders[key] = value;
  });

  // Get the original request body as a binary buffer (or null for GET/HEAD).
  return fetch(tunnel.url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${customer}`,
      'X-P99-ID': identifier,
      'X-P99-Method': request.method,
      'X-P99-URL': request.url,
      'X-P99-Headers': JSON.stringify(requestHeaders)
    },
    body: request.body,
    keepalive: true,
    cache: 'no-store'
  }).then(response => {
    const rtt = performance.now() - stamp;

    requests.push({ request: identifier, stamp: stamp, tunnel: tunnel.identity, rtt: rtt });

    // If requests array gets too large (100+), post immediately to avoid memory issues
    if (requests.length >= 100) {
      post_performance_data();
    }

    return response;
  });
}

////////////////////////////////////////////////////////////////////////////////
// Make a direct request without tunneling (fallback).
// 
// Parameters
// - request: The original fetch request
// - identifier: Unique identifier for this request
// - stamp: Timestamp when the request started
// 
// Returns
// - The response from the destination server
////////////////////////////////////////////////////////////////////////////////
async function direct_request(request: Request, identifier: string, stamp: number): Promise<Response> {
  return fetch(request).then(response => {
    const rtt = performance.now() - stamp;

    requests.push({ request: identifier, stamp: stamp, tunnel: 'direct', rtt: rtt });

    return response;
  });
}

