import {
  composeVariableRefs,
  type EnvHint,
  type EnvHintsResponse,
  normalizeRepoUrl,
  parseDotEnv,
} from "@cloud-platform/contracts";
import { composeBuildContexts, composeEnvFiles } from "@cloud-platform/drivers";
import { posix } from "node:path";
import { HttpError } from "./errors.js";

/** Example env files, in the order they are trusted. */
export const EXAMPLE_ENV_FILES = [
  ".env.example",
  ".env.sample",
  ".env.template",
  ".env.dist",
  ".env.local.example",
  "example.env",
  "sample.env",
  "env.example",
];
const COMPOSE_FILES = ["compose.yaml", "compose.yml", "docker-compose.yml", "docker-compose.yaml"];
/** Set by the platform itself; never asked for. */
const PROVIDED = new Set(["PORT"]);
/** Folders searched for example files: the root plus at most this many from the compose file. */
const MAX_FOLDERS = 6;

/** A repository-relative folder ("." for the root), or null if it leaves the repository. */
function repoFolder(path: string): string | null {
  const folder = posix.normalize(path.replace(/\/+$/, "") || ".");
  return folder.startsWith("..") || posix.isAbsolute(folder) ? null : folder;
}

export type FetchText = (url: string) => Promise<string | null>;

/** GET a file from GitHub; null when it does not exist. */
export const fetchFromGitHub: FetchText = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(5_000) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return response.text();
};

/**
 * What a public repository expects in its environment: the keys of its example
 * .env file and the ${VAR} references of its compose file.
 */
export async function envHints(
  repoUrl: string,
  branch: string | null,
  fetchText: FetchText = fetchFromGitHub,
): Promise<EnvHintsResponse> {
  const normalized = normalizeRepoUrl(repoUrl);
  if (!normalized) {
    throw new HttpError(
      400,
      "INVALID_INPUT",
      "Use a public https://github.com/<owner>/<repo> URL.",
    );
  }
  const path = normalized.replace("https://github.com/", "");
  const raw = (file: string) =>
    `https://raw.githubusercontent.com/${path}/${encodeURI(branch || "HEAD")}/${file}`;
  const read = async (files: string[]) => {
    const contents = await Promise.all(files.map((file) => fetchText(raw(file)).catch(() => null)));
    const index = contents.findIndex((content) => content !== null);
    return index === -1 ? null : { file: files[index]!, text: contents[index]! };
  };

  const compose = await read(COMPOSE_FILES);
  const envFiles = compose ? composeEnvFiles(compose.text) : [];

  // Example files at the root, next to each env_file, and in each build folder.
  const folders = ["."];
  for (const path of [
    ...envFiles.map((file) => posix.dirname(file)),
    ...(compose ? composeBuildContexts(compose.text) : []),
  ]) {
    const folder = repoFolder(path);
    if (folder && !folders.includes(folder) && folders.length <= MAX_FOLDERS) folders.push(folder);
  }
  const examples = await Promise.all(
    folders.map((folder) =>
      read(EXAMPLE_ENV_FILES.map((file) => (folder === "." ? file : `${folder}/${file}`))),
    ),
  );

  const variables = new Map<string, EnvHint>();
  for (const example of examples) {
    if (!example) continue;
    for (const [name, value] of Object.entries(parseDotEnv(example.text))) {
      if (variables.has(name)) continue;
      variables.set(name, { name, required: true, example: value || null, source: example.file });
    }
  }
  const missingEnvFiles: string[] = [];
  if (compose) {
    for (const ref of composeVariableRefs(compose.text)) {
      if (variables.has(ref.name)) continue;
      variables.set(ref.name, {
        name: ref.name,
        required: ref.default === null,
        example: ref.default || null,
        source: compose.file,
      });
    }
    const present = await Promise.all(
      envFiles.map((file) => {
        const path = repoFolder(file);
        return path ? fetchText(raw(path)).catch(() => null) : Promise.resolve(null);
      }),
    );
    envFiles.forEach((file, index) => present[index] === null && missingEnvFiles.push(file));
  }
  for (const name of PROVIDED) variables.delete(name);
  return { variables: [...variables.values()], missingEnvFiles };
}
