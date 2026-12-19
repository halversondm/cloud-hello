# CLAUDE.md

## Layout
Maven multi-module project (`pom.xml` aggregator):
- `cloud-hello-parent`: parent POM (Spring Boot parent version lives here)
- `cloud-hello-rest`: Spring Boot REST code and tests
- `cloud-hello-web`: Vite + React frontend (`package.json`); Maven runs `npm install` and `npm run build` via exec-maven-plugin and copies output into `target/classes/static`
- `cloud-hello-boot`: boot application packaging

## Build and test
- Full build: `mvn -B clean verify`
- Frontend only (in `cloud-hello-web`): `npm ci && npm run build && npm run test:coverage` (writes `coverage/lcov.info`)

## Conventions
- `cloud-hello-web/package.json` uses `*` ranges; actual versions are pinned by `package-lock.json`. Update the lockfile (`npm update`, `npm audit fix`) to change them.
