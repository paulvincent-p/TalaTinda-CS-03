// Custom middleware: Content-Security-Policy. helmet() sets the other security headers.
// Only our own files plus the CDNs the pages use (icons, charts, fonts) may load.
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

export function securityHeaders(req, res, next) {
  res.set({ 'Content-Security-Policy': CSP, 'Referrer-Policy': 'same-origin' });
  next();
}
