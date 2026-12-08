'use strict';
class AppError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    if (extra) this.extra = extra;
  }
}
const bad = (msg, extra) => new AppError(400, 'VALIDATION', msg, extra);
const unauthorized = (msg) => new AppError(401, 'UNAUTHORIZED', msg || 'Please sign in again.');
const forbidden = (msg) => new AppError(403, 'FORBIDDEN', msg || 'You do not have permission to do this.');
const notFound = (msg) => new AppError(404, 'NOT_FOUND', msg || 'Not found.');
const conflict = (msg) => new AppError(409, 'CONFLICT', msg);
const tooMany = (msg) => new AppError(429, 'RATE_LIMIT', msg || 'Too many attempts. Please wait and try again.');
module.exports = { AppError, bad, unauthorized, forbidden, notFound, conflict, tooMany };
