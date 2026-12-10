// Express 4 does not catch rejected promises, so async handlers are wrapped to forward errors to the error middleware.
export const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
