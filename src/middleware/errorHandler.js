// The one error-handling middleware: every error leaves the API as clean JSON: { "error": "message" }.
export function notFound(req, res) {
  res.status(404).json({ error: 'Not found' });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const status = err.status || (err.type === 'entity.parse.failed' ? 400 : err.type === 'entity.too.large' ? 413 : 500);
  if (status >= 500) console.error(err);
  if (res.headersSent) return;
  // Our own HttpError messages are written for users (even 502 "provider is down"). Unexpected errors stay generic.
  const expected = err.name === 'HttpError';
  const message = err.type === 'entity.parse.failed' ? 'Request body is not valid JSON'
    : status >= 500 && !expected ? 'Something went wrong on the server' : err.message;
  res.status(status).json({ error: message });
}
