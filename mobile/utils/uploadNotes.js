// Client-side checks for the Community Notes upload form. They mirror what the server enforces
// (server/src/controllers/documentController.js -> validateMeta / checkUploadedPdf) so people get instant feedback;
// the server still re-validates everything, so none of this is a security boundary.

export const LIMITS = {
  title: { min: 3, max: 140 },
  subject: { min: 2, max: 80 },
  description: { min: 10, max: 1000 },
  semester: { max: 30 },
};

export const formatBytes = (bytes) => {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
};

// Returns an error message for a picked file, or "" when it looks fine. `size` can be missing on some Android
// providers; then the server's own limit is the safety net.
export const validatePdf = (file, maxFileMb = 15) => {
  if (!file) return "Choose a PDF file to upload.";
  const name = String(file.name || "").toLowerCase();
  const type = String(file.mimeType || file.type || "").toLowerCase();
  const typeUnknown = !type || type === "application/octet-stream"; // some Android providers do not report a MIME type
  const isPdf = type === "application/pdf" || (typeUnknown && name.endsWith(".pdf"));
  if (!isPdf) return "Only PDF files can be uploaded.";
  if (Number.isFinite(file.size)) {
    if (file.size <= 0) return "This file is empty.";
    if (file.size > maxFileMb * 1024 * 1024) return `This PDF is ${formatBytes(file.size)}. The limit is ${maxFileMb} MB.`;
  }
  return "";
};

const trimmed = (value) => String(value ?? "").trim();

// -> { field: message } (empty object = valid)
export const validateUploadForm = (values, file, { maxFileMb = 15, categories = [] } = {}) => {
  const errors = {};
  const check = (key, label, { required = true } = {}) => {
    const value = trimmed(values[key]);
    const { min = 0, max } = LIMITS[key];
    if (!value) { if (required) errors[key] = `${label} is required.`; return; }
    if (value.length < min) errors[key] = `${label} must be at least ${min} characters.`;
    else if (value.length > max) errors[key] = `${label} must be at most ${max} characters.`;
  };
  check("title", "Title");
  check("subject", "Subject");
  check("description", "Description");
  check("semester", "Semester", { required: false });

  if (!trimmed(values.category)) errors.category = "Choose a category.";
  else if (categories.length && !categories.some((name) => name.toLowerCase() === trimmed(values.category).toLowerCase())) errors.category = "Choose one of the listed categories.";

  const pdfProblem = validatePdf(file, maxFileMb);
  if (pdfProblem) errors.pdf = pdfProblem;
  if (!values.rightsConfirmed) errors.rightsConfirmed = "Please confirm you have the right to share these notes.";
  return errors;
};

// The multipart fields sent to POST /api/documents (the PDF itself travels separately).
export const buildUploadFields = (values) => ({
  title: trimmed(values.title),
  subject: trimmed(values.subject),
  description: trimmed(values.description),
  category: trimmed(values.category),
  ...(trimmed(values.semester) ? { semester: trimmed(values.semester) } : {}),
  rightsConfirmed: true,
});

// Identifies "this exact submission" so a double tap, or re-sending something already accepted, is ignored.
export const submissionKey = (values, file) =>
  [trimmed(values.title).toLowerCase(), trimmed(values.subject).toLowerCase(), file?.uri || "", file?.size ?? ""].join("|");

// Server validation errors look like { errors: { title: "..." } }; keep only strings for fields the form has.
export const fieldErrorsFromServer = (error) => {
  const source = error?.data?.errors;
  if (!source || typeof source !== "object") return {};
  const known = ["title", "subject", "description", "category", "semester", "pdf", "rightsConfirmed"];
  return Object.fromEntries(Object.entries(source).filter(([key, value]) => known.includes(key) && typeof value === "string"));
};

// Text for the success screen: administrators publish immediately, everyone else is reviewed first.
export const successMessage = (doc) =>
  doc?.status === "approved"
    ? "Your notes are published and now visible in Community Notes."
    : "Your notes were uploaded and sent for review. They appear in Community Notes as soon as an administrator approves them, and you can follow their status under My uploads.";
