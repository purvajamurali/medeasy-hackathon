class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function validate(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    const details = r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw new HttpError(400, details.map((d) => `${d.path || 'input'}: ${d.message}`).join('; '), details);
  }
  return r.data;
}

const maskMobile = (m) => (m ? `${'•'.repeat(Math.max(0, m.length - 4))}${m.slice(-4)}` : m);

module.exports = { HttpError, validate, maskMobile };
