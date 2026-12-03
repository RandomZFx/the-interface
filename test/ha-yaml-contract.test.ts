import { afterEach, beforeEach, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const YAML_PATH = join(
  import.meta.dir,
  '..',
  'examples/video-577-pi-and-ha/home-assistant/pat-and-zone-mode.yaml',
);

type ParsedHaConfig = {
  rest_command?: Record<
    string,
    {
      url: string;
      method?: string;
      payload: string;
    }
  >;
  script?: Record<string, unknown>;
  automation?: unknown[];
};

let seq = 4321;

function evalJinjaValue(
  rawExpr: string,
  vars: Record<string, string | number>,
  today: string,
): string {
  const expr = rawExpr.trim();
  const parenMatch = /^\((.+)\)$/.exec(expr);
  if (parenMatch) {
    return evalJinjaValue(parenMatch[1]!, vars, today);
  }

  const defaultMatch = /^([a-zA-Z0-9_]+)\s*\|\s*default\((.+)\)$/.exec(expr);
  if (defaultMatch) {
    const varName = defaultMatch[1]!.trim();
    const val = vars[varName];
    if (val !== undefined) return String(val);
    return evalJinjaValue(defaultMatch[2]!, vars, today);
  }

  if (expr === "now().strftime('%Y%m%d%H%M%S')") {
    return '20261128120000';
  }
  if (expr === "now().strftime('%Y-%m-%d')") {
    return today;
  }
  if (/^range\(1000,\s*9999\)\s*\|\s*random$/.test(expr)) {
    seq += 1;
    return String(seq);
  }

  if ((expr.startsWith("'") && expr.endsWith("'")) || (expr.startsWith('"') && expr.endsWith('"'))) {
    return expr.slice(1, -1);
  }

  const val = vars[expr];
  return val !== undefined ? String(val) : '';
}

function renderJinjaPayload(
  template: string,
  vars: Record<string, string | number>,
  today: string,
): string {
  return template.replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_all, rawExpr: string) => {
    const trimmed = rawExpr.trim();
    const toJsonMatch = /^(.+?)\s*\|\s*to_json$/.exec(trimmed);
    if (toJsonMatch) {
      const value = evalJinjaValue(toJsonMatch[1]!, vars, today);
      return JSON.stringify(value);
    }
    return evalJinjaValue(trimmed, vars, today);
  });
}

let tmp: string;
const ENV_KEYS = [
  'BURROW_DEMO_MODE',
  'BURROW_PAT_TOKEN_ID',
  'BURROW_PAT_USERNAME',
  'BURROW_WALL_NETS',
] as const;
let savedEnv: [string, string | undefined][];

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'burrow-ha-yaml-'));
  savedEnv = ENV_KEYS.map((k) => [k, process.env[k]]);
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.BURROW_DEMO_MODE = 'on';
});

afterEach(() => {
  for (const [k, v] of savedEnv) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  rmSync(tmp, { recursive: true, force: true });
});
