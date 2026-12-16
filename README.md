# cattle-vaccination-vet-portal-ui

[![Security Rating](https://sonarcloud.io/api/project_badges/measure?project=DEFRA_cattle-vaccination-vet-portal-ui&metric=security_rating)](https://sonarcloud.io/summary/new_code?id=DEFRA_cattle-vaccination-vet-portal-ui)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=DEFRA_cattle-vaccination-vet-portal-ui&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=DEFRA_cattle-vaccination-vet-portal-ui)
[![Coverage](https://sonarcloud.io/api/project_badges/measure?project=DEFRA_cattle-vaccination-vet-portal-ui&metric=coverage)](https://sonarcloud.io/summary/new_code?id=DEFRA_cattle-vaccination-vet-portal-ui)

Core delivery platform Node.js Frontend Template.

- [Requirements](#requirements)
  - [Node.js](#nodejs)
- [Server-side Caching](#server-side-caching)
- [Redis](#redis)
- [Translations](#translations)
- [Vaccination reports](#vaccination-reports)
- [Cookie consent](#cookie-consent)
- [Local Development](#local-development)
  - [Setup](#setup)
  - [Development](#development)
  - [Production](#production)
  - [Npm scripts](#npm-scripts)
  - [Update dependencies](#update-dependencies)
  - [Formatting](#formatting)
    - [Windows prettier issue](#windows-prettier-issue)
- [Docker](#docker)
  - [Development image](#development-image)
  - [Production image](#production-image)
  - [Docker Compose](#docker-compose)
  - [Dependabot](#dependabot)
  - [SonarCloud](#sonarcloud)
- [Licence](#licence)
  - [About the licence](#about-the-licence)

## Requirements

### Node.js

Please install Node Version Manager [nvm](https://github.com/creationix/nvm)

To use the correct version of Node.js for this application, via nvm:

```bash
cd cattle-vaccination-vet-portal-ui
nvm use
```

## Server-side Caching

We use Catbox for server-side caching. By default the service will use CatboxRedis when deployed and CatboxMemory for
local development.
You can override the default behaviour by setting the `SESSION_CACHE_ENGINE` environment variable to either `redis` or
`memory`.

Please note: CatboxMemory (`memory`) is _not_ suitable for production use! The cache will not be shared between each
instance of the service and it will not persist between restarts.

## Redis

Redis is an in-memory key-value store. Every instance of a service has access to the same Redis key-value store similar
to how services might have a database (or MongoDB). All frontend services are given access to a namespaced prefixed that
matches the service name. e.g. `my-service` will have access to everything in Redis that is prefixed with `my-service`.

If your service does not require a session cache to be shared between instances or if you don't require Redis, you can
disable setting `SESSION_CACHE_ENGINE=false` or changing the default value in `src/config/index.js`.

## Translations

Nunjucks templates can use `{{ t('key') }}` for translations. The language is detected from the `?lang=` query
parameter, `i18next` cookie, or `Accept-Language` header, in that order. Selecting a language with `?lang=cy` stores it
in the `i18next` cookie for future requests. Other or unsupported languages fall back to English. Add strings to
`src/server/locales/en/common.json` and `src/server/locales/cy/common.json`.

## Vaccination reports

After entering the vaccination date and batch details, choose **Yes** if all eligible cattle were vaccinated, or **No** to select individual cattle. The selection form uses the printable work list’s row numbers and page ranges. Each numbered link opens one sheet at its own URL. Without JavaScript, use **Continue and save** after making changes. This saves that sheet’s ticks and opens the next sheet at its own URL, such as `/select-vaccinated-cattle/page-2`. Earlier sheets keep their selections. The final sheet continues to **Check your answers**. **Save and continue later** saves the selection and returns to the farm’s task list.

With JavaScript enabled, vets can search across the whole work list by the last four digits of an ear tag. Choosing a result opens its sheet and selects the animal if eligible. Vets can also select a whole sheet. Changes are saved to the work list’s session draft as the vet goes. **Continue and save** opens **Check your answers** from any sheet. **Save and continue later** returns to the farm’s task list.

The vet can submit the reviewed cattle from **Check your answers**. The diluent fields can be left blank. The portal shows confirmation when the backend returns a Salesforce visit ID. If submission fails, the checked answers and retry button remain available alongside the support details.

This journey requires a backend with the vaccination reports endpoint and its Salesforce package deployed.

## Cookie consent

The service uses [@transform-uk/govuk-analytics-consent](https://github.com/TransformCore/govuk-analytics-consent)
for its cookie banner and generated settings page at `/cookies`, linked from the footer. Both the banner and
settings form work without JavaScript and submit to `/govuk-analytics-consent/consent` with a Crumb CSRF token.
Preferences are stored for one year in `govuk_analytics_consent`. The essential cookie definitions also document
the browser-session `crumb` cookie and the one-year `i18next` language cookie; rejecting optional cookies does
not remove these.

Consent copy follows the request's i18next language. The package supplies English and Welsh defaults; service
overrides and custom cookie descriptions live under `govuk-analytics-consent` in the common translation catalogues.

GTM is disabled unless `GTM_CONTAINER_ID` is set to a valid container ID (for example, `GTM-XXXXXXX`).
Before enabling analytics tags, declare their presets in `src/server/plugins/cookie-consent.js` so their cookie
definitions, rejection cleanup, and CSP origins are included. No analytics tags are enabled by default.
The same consent configuration supplies Blankie's CSP sources. Script nonces protect the inline consent
bootstrap and GOV.UK scripts without allowing `unsafe-inline`; nonce- and token-bearing pages are not cached.

## Proxy

We are using forward-proxy which is set up by default. Services are automatically configured with the proxy environment variables when deployed.

Node.js 24 uses these variables to route outbound HTTP(S) requests through the proxy:

NODE_USE_ENV_PROXY=1
HTTPS_PROXY=...
NO_PROXY=...

No additional proxy configuration is required in the service.

## Local Development

### Setup

Install application dependencies:

```bash
npm install
```

### Git hooks

Husky installs the Git hooks during `npm install`. The pre-commit hook runs Prettier and ESLint checks. The pre-push hook runs the test suite with coverage.

To reinstall the Git hooks manually, run:

```bash
npm run setup:husky
```

### Development

To run the application in `development` mode run:

```bash
npm run dev
```

### Production

To mimic the application running in `production` mode locally run:

```bash
npm start
```

### Npm scripts

All available Npm scripts can be seen in [package.json](./package.json)
To view them in your command line run:

```bash
npm run
```

### Update dependencies

To update dependencies use [npm-check-updates](https://github.com/raineorshine/npm-check-updates):

> The following script is a good start. Check out all the options on
> the [npm-check-updates](https://github.com/raineorshine/npm-check-updates)

```bash
ncu --interactive --format group
```

### Formatting

#### Windows prettier issue

If you are having issues with formatting of line breaks on Windows update your global git config by running:

```bash
git config --global core.autocrlf false
```

## Docker

### Development image

> [!TIP]
> For Apple Silicon users, you may need to add `--platform linux/amd64` to the `docker run` command to ensure
> compatibility fEx: `docker build --platform=linux/arm64 --no-cache --tag cattle-vaccination-vet-portal-ui`

Build:

```bash
docker build --target development --no-cache --tag cattle-vaccination-vet-portal-ui:development .
```

Run:

```bash
docker run -p 3000:3000 cattle-vaccination-vet-portal-ui:development
```

### Production image

Build:

```bash
docker build --no-cache --tag cattle-vaccination-vet-portal-ui .
```

Run:

```bash
docker run -p 3000:3000 cattle-vaccination-vet-portal-ui
```

### Docker Compose

A local environment with:

- Floci (replacing Localstack) for AWS services (S3, SQS)
- Redis
- MongoDB
- This service.
- A commented out backend example.

```bash
docker compose up --build -d
```

### Dependabot

We have added an example dependabot configuration file to the repository. You can enable it by renaming
the [.github/example.dependabot.yml](.github/example.dependabot.yml) to `.github/dependabot.yml`

### SonarCloud

Instructions for setting up SonarCloud can be found in [sonar-project.properties](./sonar-project.properties).

## Licence

THIS INFORMATION IS LICENSED UNDER THE CONDITIONS OF THE OPEN GOVERNMENT LICENCE found at:

<http://www.nationalarchives.gov.uk/doc/open-government-licence/version/3>

The following attribution statement MUST be cited in your products and applications when using this information.

> Contains public sector information licensed under the Open Government license v3

### About the licence

The Open Government Licence (OGL) was developed by the Controller of Her Majesty's Stationery Office (HMSO) to enable
information providers in the public sector to license the use and re-use of their information under a common open
licence.

It is designed to encourage use and re-use of information freely and flexibly, with only a few conditions.
