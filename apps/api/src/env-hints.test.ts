import assert from "node:assert/strict";
import { test } from "node:test";
import { envHints } from "./env-hints.js";

const files: Record<string, string> = {
  ".env.example": "DATABASE_URL=postgres://user:pass@host/db\nJWT_SECRET=\nPORT=3000\n",
  "docker-compose.yml": `services:
  app:
    build: .
    env_file: .env
    environment:
      JWT_SECRET: \${JWT_SECRET}
      WORKERS: \${WORKERS:-4}
      API_KEY: \${API_KEY}
`,
};
const base = "https://raw.githubusercontent.com/acme/shop/HEAD/";
const fake = async (url: string) =>
  url.startsWith(base) ? (files[url.slice(base.length)] ?? null) : null;

test("hints come from the example env file and the compose file", async () => {
  const hints = await envHints("https://github.com/acme/shop", null, fake);
  assert.deepEqual(hints.missingEnvFiles, [".env"]);
  assert.deepEqual(hints.variables, [
    {
      name: "DATABASE_URL",
      required: true,
      example: "postgres://user:pass@host/db",
      source: ".env.example",
    },
    { name: "JWT_SECRET", required: true, example: null, source: ".env.example" },
    { name: "WORKERS", required: false, example: "4", source: "docker-compose.yml" },
    { name: "API_KEY", required: true, example: null, source: "docker-compose.yml" },
  ]);
});

test("a repository with neither file has no hints; bad URLs are refused", async () => {
  assert.deepEqual(await envHints("https://github.com/acme/empty", "main", async () => null), {
    variables: [],
    missingEnvFiles: [],
  });
  await assert.rejects(envHints("https://gitlab.com/a/b", null, fake), /github.com/);
});

test("example files next to env_file entries and in build folders count too", async () => {
  const repo: Record<string, string> = {
    "compose.yaml": `services:
  api:
    build: ./backend
    env_file: ./backend/.env
  web:
    build: { context: frontend }
`,
    "backend/.env.example": "MONGO_URI=mongodb://localhost/app\n",
    "frontend/.env.sample": "VITE_API_URL=http://localhost:5000\n",
  };
  const root = "https://raw.githubusercontent.com/acme/mono/HEAD/";
  const hints = await envHints("https://github.com/acme/mono", null, async (url) =>
    url.startsWith(root) ? (repo[url.slice(root.length)] ?? null) : null,
  );
  assert.deepEqual(
    hints.variables.map((hint) => [hint.name, hint.source]),
    [
      ["MONGO_URI", "backend/.env.example"],
      ["VITE_API_URL", "frontend/.env.sample"],
    ],
  );
  assert.deepEqual(hints.missingEnvFiles, ["./backend/.env"]);
});
