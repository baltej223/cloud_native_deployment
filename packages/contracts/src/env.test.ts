import assert from "node:assert/strict";
import { test } from "node:test";
import { composeVariableRefs, parseDotEnv } from "./index.js";

test("parseDotEnv reads export, quotes and comments", () => {
  assert.deepEqual(
    parseDotEnv(
      "# db\nexport DB_URL=\"postgres://u:p@h/db\"\nNAME=app # inline\nEMPTY=\nQUOTED='a # b'\nbad line\n",
    ),
    { DB_URL: "postgres://u:p@h/db", NAME: "app", EMPTY: "", QUOTED: "a # b" },
  );
});

test("composeVariableRefs finds variables and their defaults", () => {
  assert.deepEqual(
    composeVariableRefs("a: ${DB_PASS}\nb: ${PORT:-8080}\nc: $$NOT\nd: $HOST\ne: ${KEY:?set it}"),
    [
      { name: "DB_PASS", default: null },
      { name: "PORT", default: "8080" },
      { name: "HOST", default: null },
      { name: "KEY", default: null },
    ],
  );
});
