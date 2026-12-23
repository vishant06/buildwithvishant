# BuildWithVishant changes only

This is a patch archive for the existing BuildWithVishant project. It is not a complete repository or a RentSetu merge.

Copy the included files into the matching paths after reviewing them. Back up your working tree first. Do not overwrite your real .env files.

Remove these obsolete Android files if they exist

- mobile/app/(tabs)/projects.jsx
- mobile/app/projects.jsx
- mobile/services/projects.js

Install dependencies using the relevant package locks. Run the backend tests, website build and mobile tests before deploying. Configure SMTP, JWT, MongoDB and existing OAuth and Cloudinary settings in the deployment environment. Build a new Android app to apply navigation changes.
