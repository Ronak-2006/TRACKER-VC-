# Workspace guidance

- This app uses React, TypeScript, Vite, and an Express RSS API.
- Keep feed parsing and outbound-feed validation in `server/index.ts`; keep UI and browser notifications in `src/`.
- Feed URLs must remain public HTTPS endpoints; preserve private-network protections and redirect validation.
- Validate changes with `npm run build` and `npm run lint`.
- Browser notifications require an open page and explicit permission; do not describe RSS polling as guaranteed real-time coverage.
