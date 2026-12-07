// #378: every 5xx goes to the server log with the method and the path of its
// request on the first line, so the log says where it happened. Only those:
// the query string and the body are never logged, as they can carry tokens or
// personal data. baseUrl + path gives the whole path in a router too.
function logServerError(req, detail) {
    console.error(`${req.method} ${req.baseUrl}${req.path}\n${detail}`);
}

module.exports = { logServerError };
