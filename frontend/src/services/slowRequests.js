// #385: keeps track of the requests of api.js that take longer than
// SLOW_AFTER_MS, so SlowServerNotice can tell the user that the server is
// waking up. The hosted API sleeps after about 20 minutes without visits and
// takes 30 to 60 seconds to answer the first request after that.

export const SLOW_AFTER_MS = 10000;

let nextId = 1;
// Timer of every request still waiting, by its id
const waiting = new Map();
// Ids of the requests that have waited SLOW_AFTER_MS or more
const slow = new Set();
const listeners = new Set();

function notify() {
    listeners.forEach((listener) => listener());
}

// Called when a request starts. Returns the id that settleRequest needs.
export function startRequest() {
    const id = nextId++;
    const timer = setTimeout(() => {
        waiting.delete(id);
        slow.add(id);
        if (slow.size === 1) notify();
    }, SLOW_AFTER_MS);
    waiting.set(id, timer);
    return id;
}

// Called when the request ends in any way: answered, failed, timed out or
// cancelled. An unknown id (a request that was never tracked) is ignored.
export function settleRequest(id) {
    if (waiting.has(id)) {
        clearTimeout(waiting.get(id));
        waiting.delete(id);
    }
    if (slow.delete(id) && slow.size === 0) notify();
}

export function isServerSlow() {
    return slow.size > 0;
}

export function subscribeToSlowRequests(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
