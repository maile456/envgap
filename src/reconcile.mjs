/**
 * Reconcile what the code reads against what the environment provides.
 *
 * The interesting direction is code → env. Every existing tool compares two
 * .env files, which answers "are my two files the same". Nobody answers
 * "what does this code read that nothing provides", which is the thing that
 * actually breaks a deploy.
 */
import { BUILTIN } from './scan.mjs';

/**
 * @param {{refs:Array, defs:Array, dynamicFiles:string[], ignore:string[]}} input
 * @returns {{missing:Array, unused:Array, empty:Array, matched:Array, dynamic:string[]}}
 */
export function reconcile({ refs, defs, dynamicFiles = [], ignore = [] }) {
  const ignoreMatch = (name) => ignore.some((pat) => {
    if (pat.endsWith('*')) return name.startsWith(pat.slice(0, -1));
    return name === pat;
  });

  const refMap = new Map(); // name -> [{file,line,lang}]
  const allRefNames = new Set(); // includes builtins, used for "is it read at all"
  for (const r of refs) {
    allRefNames.add(r.name);
    if (BUILTIN.has(r.name) || ignoreMatch(r.name)) continue;
    if (!refMap.has(r.name)) refMap.set(r.name, []);
    refMap.get(r.name).push({ file: r.file, line: r.line, lang: r.lang });
  }

  const defMap = new Map(); // name -> [{file,line,kind,empty}]
  for (const d of defs) {
    if (ignoreMatch(d.name)) continue;
    if (!defMap.has(d.name)) defMap.set(d.name, []);
    defMap.get(d.name).push({ file: d.file, line: d.line, kind: d.kind, empty: d.empty });
  }

  const missing = [];
  const matched = [];
  const empty = [];

  for (const [name, uses] of refMap) {
    const defined = defMap.get(name);
    if (!defined) {
      missing.push({ name, uses });
      continue;
    }
    matched.push({ name, uses, defs: defined });
    // defined, but every definition is blank — a deploy that "has" the variable
    // and still crashes on an empty string
    if (defined.every((d) => d.empty)) {
      empty.push({ name, uses, defs: defined });
    }
  }

  const unused = [];
  for (const [name, defined] of defMap) {
    // A builtin that is defined in .env is still "read" by the runtime, so it
    // must not be reported as unused just because we skip it for missing.
    if (allRefNames.has(name)) continue;
    unused.push({ name, defs: defined });
  }

  const byName = (a, b) => a.name.localeCompare(b.name);
  return {
    missing: missing.sort(byName),
    unused: unused.sort(byName),
    empty: empty.sort(byName),
    matched: matched.sort(byName),
    dynamic: dynamicFiles,
  };
}
