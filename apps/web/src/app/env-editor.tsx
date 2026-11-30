"use client";

import { useEffect, useRef, useState } from "react";
import { type EnvHintsResponse, normalizeRepoUrl, parseDotEnv } from "@cloud-platform/contracts";
import { getEnvHints } from "@/lib/api";

/** Variables as .env text, one KEY=value per line. */
export const envToText = (env: Record<string, string>) =>
  Object.entries(env)
    .map(([key, value]) => `${key}=${/[\s#"']/.test(value) ? JSON.stringify(value) : value}`)
    .join("\n");

/** What a repository expects, looked up while the URL is being typed. */
export function useEnvHints(repoUrl: string | null, branch: string | null) {
  const [hints, setHints] = useState<EnvHintsResponse | null>(null);
  useEffect(() => {
    setHints(null);
    if (!repoUrl || !normalizeRepoUrl(repoUrl)) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      getEnvHints(repoUrl, branch)
        .then((result) => !cancelled && setHints(result))
        .catch(() => undefined);
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [repoUrl, branch]);
  return hints;
}

/**
 * Environment variables: type or paste a .env file, or upload one. With hints,
 * lists the variables the repository expects and which are still missing.
 */
export function EnvEditor({
  value,
  onChange,
  hints,
}: {
  value: string;
  onChange: (text: string) => void;
  hints: EnvHintsResponse | null;
}) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const set = parseDotEnv(value);
  const missing = hints?.variables.filter((hint) => hint.required && !(hint.name in set)) ?? [];

  async function upload(file: File) {
    setUploadError(null);
    if (file.size > 100_000) {
      setUploadError("That file is too large for a .env file.");
      return;
    }
    const uploaded = parseDotEnv(await file.text());
    if (Object.keys(uploaded).length === 0) {
      setUploadError(`${file.name} has no KEY=value lines.`);
      return;
    }
    // Uploaded values win over the ones already typed.
    onChange(envToText({ ...parseDotEnv(value), ...uploaded }));
  }

  function addMissing() {
    const lines = missing.map((hint) => `${hint.name}=`);
    onChange([value.trimEnd(), ...lines].filter(Boolean).join("\n"));
  }

  return (
    <div className="env-editor">
      <div className="env-heading">
        <span>
          Environment variables{" "}
          <span className="hint">paste a .env file or one KEY=value per line</span>
        </span>
        <button type="button" className="button-quiet" onClick={() => fileInput.current?.click()}>
          Upload .env
        </button>
        <input
          ref={fileInput}
          type="file"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
            event.target.value = "";
          }}
        />
      </div>
      <textarea
        rows={6}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={"DATABASE_URL=postgres://...\nAPI_KEY=..."}
        spellCheck={false}
        className="mono"
      />
      {uploadError && <p className="error">{uploadError}</p>}

      {hints && (hints.variables.length > 0 || hints.missingEnvFiles.length > 0) && (
        <div className="env-hints">
          {hints.missingEnvFiles.length > 0 && (
            <p>
              The compose file reads <code>{hints.missingEnvFiles.join(", ")}</code>, which is not
              in the repository. The variables above take its place.
            </p>
          )}
          {hints.variables.length > 0 && (
            <>
              <p>
                {missing.length > 0
                  ? `This app expects ${hints.variables.length} variables; ${missing.length} still missing:`
                  : "All the variables this app expects are set:"}
              </p>
              <ul>
                {hints.variables.map((hint) => {
                  const present = hint.name in set;
                  return (
                    <li
                      key={hint.name}
                      className={present ? "present" : hint.required ? "missing" : ""}
                    >
                      <code>{hint.name}</code>{" "}
                      <span className="muted">
                        {present ? "set" : hint.required ? "missing" : "optional"}
                        {hint.example && !present ? ` · e.g. ${hint.example}` : ""} · {hint.source}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {missing.length > 0 && (
                <button type="button" className="button-quiet" onClick={addMissing}>
                  Add the missing names
                </button>
              )}
            </>
          )}
        </div>
      )}
      <p className="muted">
        Values are stored on the platform and visible to anyone signed in. The app also receives{" "}
        <code>PORT</code>.
      </p>
    </div>
  );
}
