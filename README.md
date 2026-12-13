## Project setup

### Install dependencies

Use Node.js 24.x (24.15.0 or later) or 22.x (22.22.3 or later)

```bash
$ npm install
```

### Configure environment variables

Copy `.env.example` to `.env`.

Generate a JWT secret:

```bash
node -e "console.log('JWT_SECRET='+require('node:crypto').randomBytes(32).toString('hex'))"
```

Paste the generated line into `.env`, replacing `JWT_SECRET`.

### Configure MinIO

Docker Compose pulls a MinIO Community Edition image published by Lithus. [Image release](https://github.com/golithus/minio-builds/releases/tag/RELEASE.2025-10-15T17-29-55Z)

Set `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` in `.env`. Use the same values to sign into the local MinIO console. Generate a secret with the following command and save it to `S3_SECRET_ACCESS_KEY`.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

`S3_ENDPOINT=http://localhost:9000` is the S3 API address used by the application. The browser console is available at `http://localhost:9001`. The bucket name comes from `S3_BUCKET`.

### Start PostgreSQL, Redis and MinIO

```bash
$ docker compose up -d
```

Data is stored in Docker volumes.

Create the configured bucket after MinIO starts. This command also works when the bucket already exists.

```bash
npm run storage:init
```

### Apply migrations

```bash
npx kysely migrate latest
```

### Start the application

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

### Swagger

After starting the application, open [Swagger UI](http://localhost:3000/docs).
If you set a different `PORT` in `.env`, replace `3000` in the URL with that value.

To test protected routes:

1. Register using `POST /auth/register` or sign in using `POST /auth/login`.
2. Copy the `access_token` from the response.
3. Click **Authorize** in Swagger and paste the token without the `Bearer` prefix.

## Run tests

```bash
# unit tests
$ npm run test

# integration tests (PostgreSQL and Redis must be running)
$ npm run test:integration

# test coverage
$ npm run test:cov
```

Integration tests create and remove isolated temporary schemas in the database specified by `DATABASE_URL`.
Avatar upload tests mock file storage, so they only require PostgreSQL and configured S3 environment variables.

## PostgreSQL commands

Connect using the default credentials:

```bash
docker compose exec postgres psql -U root -d transfer_hub
```
