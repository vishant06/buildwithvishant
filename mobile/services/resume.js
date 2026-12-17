import request from "./api.js";

// Same endpoint the website's Resume page uses. 404 means no resume has been uploaded yet.
export const latestResume = () => request("/resume/latest");
