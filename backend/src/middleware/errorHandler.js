// backend/src/middleware/errorHandler.js
export function notFoundHandler(_req, res) {
  res.status(404).json({ error: "The requested endpoint was not found." });
}

// Postgres errors caused by malformed client input rather than a server fault.
const clientInputPgErrors = {
  "22P02": "Please check the provided identifier or value.", // invalid_text_representation (e.g. bad UUID)
  "22007": "Please enter a valid date and time.", // invalid_datetime_format
  "22008": "Please enter a date and time within the supported range.", // datetime_field_overflow
};

export function errorHandler(err, req, res, next) {
  // Once streaming has started, Express must tear the connection down itself.
  if (res.headersSent) return next(err);

  let status = Number(err?.status || err?.statusCode) || 500;
  if (status < 400 || status > 599) status = 500;
  let message = err?.message;
  if (err?.type === "entity.parse.failed") {
    status = 400;
    message = "Request body must contain valid JSON.";
  }
  if (status === 500 && typeof err?.code === "string" && clientInputPgErrors[err.code]) {
    status = 400;
    message = clientInputPgErrors[err.code];
  }
  if (status >= 500) {
    console.error("[error]", err);
  }
  // Only errors that explicitly carry an HTTP status (http-errors, body-parser,
  // or our own Object.assign(new Error(), { status })) may expose their message.
  res.status(status).json({
    error: status >= 500 ? "Internal server error" : (message || "Request failed"),
  });
}
