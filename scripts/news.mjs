#!/usr/bin/env node
import { text } from "node:stream/consumers";
import { parseArgs } from "node:util";
import { z } from "zod";
import { commands, execute, failure } from "./commands.mjs";

const aliases = { urls: "url", sourceUrls: "url", imageQueries: "image-query" };
const jsonOnly = ["availableImages", "articles"];

function flags(command) {
  const { properties, required = [] } = z.toJSONSchema(command.inputSchema);
  return Object.entries(properties).map(([name, field]) => {
    const flag = aliases[name] || name.replace(/[A-Z]/g, c => "-" + c.toLowerCase());
    const type = field.type === "boolean" || field.const === true ? "boolean" : "string";
    const multiple = field.type === "array";
    const value = type === "boolean" ? "" : " <" + (field.enum?.join("|") ?? field.items?.type ?? field.type ?? "value") + ">";
    const usage = jsonOnly.includes(name) ? "--json <object>" : "--" + flag + value + (multiple ? "…" : "");
    return { name, flag, option: { type, multiple }, numeric: field.type === "integer",
      usage: required.includes(name) ? usage : "[" + usage + "]" };
  });
}

function help(name) {
  const command = Object.hasOwn(commands, name) ? commands[name] : null;
  if (name && !command) throw new Error("Unknown command. Run news help.");
  const lines = command
    ? [`${name}  ${command.description}`, flags(command).map(f => f.usage).join(" ")]
    : Object.entries(commands).map(([key, spec]) => "  " + key.padEnd(10) + spec.description);
  console.log([
    "node scripts/news.mjs <command> [options]   ·   npm run --silent news -- <command> [options]",
    "", ...lines, "",
    "Run <command> --help for flags. Use --json '<object>' or --json - for stdin.",
    "Repeat --url for sources. Use --text - to read the article from stdin.",
    "Run list before edits. Pass its revision with --revision. See docs/agents.md.",
  ].join("\n"));
}

async function parse(command, args) {
  const fields = flags(command).filter(f => !jsonOnly.includes(f.name));
  const options = Object.fromEntries(fields.map(f => [f.flag, f.option]));
  const { values } = parseArgs({ args, options: { ...options, json: { type: "string" } } });
  if (values.json === "-" && values.text === "-") throw new Error("Only one option may read stdin.");
  let input = {};
  if (values.json !== undefined) {
    try {
      input = JSON.parse(values.json === "-" ? await text(process.stdin) : values.json);
    } catch { throw new Error("Expected a JSON object in --json."); }
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Expected a JSON object in --json.");
  }
  for (const { flag, name, numeric } of fields) {
    const value = values[flag];
    if (value === undefined) continue;
    if (numeric && !/^\d+$/.test(value)) throw new Error(`--${flag} requires a whole number.`);
    input[name] = numeric ? Number(value) : value;
  }
  if (values.text === "-") input.text = await text(process.stdin);
  return input;
}

const [name, ...args] = process.argv.slice(2);
try {
  if (!name || ["help", "--help", "-h"].includes(name)) help(args[0]);
  else if (args.includes("--help") || args.includes("-h")) help(name);
  else {
    if (!Object.hasOwn(commands, name)) throw new Error("Unknown command. Run news help.");
    const result = await execute(name, await parse(commands[name], args));
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error(JSON.stringify(failure(error)));
  process.exitCode = 1;
}
