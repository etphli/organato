#!/usr/bin/env node
/* global process, console, AbortSignal */
import { randomBytes, createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DurableState, DEFAULT_STATE_DIR } from "../src/state.mjs";
import { validateApiBase } from "../src/protocol.mjs";

export async function rotateDeviceToken({ state, fetcher = globalThis.fetch }) {
  await state.init();
  const current = await state.loadCredential();
  if (!current) throw new Error("The Pi is not paired.");
  const origin = validateApiBase(current.apiBase).origin;
  const pendingPath = path.join(state.stateDir, "rotation-credential.json");
  let next;
  try {
    next = JSON.parse(await fs.readFile(pendingPath, "utf8"));
    if (
      next.workspaceId !== current.workspaceId ||
      next.apiBase !== current.apiBase ||
      !/^[A-Za-z0-9_-]{64}$/.test(next.token)
    )
      throw new Error("Invalid pending credential rotation.");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    next = { ...current, token: randomBytes(48).toString("base64url") };
    await fs.writeFile(pendingPath, JSON.stringify(next), {
      mode: 0o600,
      flag: "wx",
    });
  }
  const request = (endpoint, token, body) =>
    fetcher(`${origin}/api/canvas-device/${endpoint}`, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const accepts = async (token) =>
    (await request("credential", token)).status === 200;
  if (!(await accepts(next.token))) {
    try {
      const response = await request("rotate-token", current.token, {
        newTokenHash: createHash("sha256")
          .update(next.token)
          .digest("base64url"),
      });
      if (!response.ok)
        throw new Error(`Credential rotation failed (${response.status}).`);
    } catch (error) {
      if (!(await accepts(next.token))) throw error;
    }
  }
  if (!(await accepts(next.token)))
    throw new Error("The new credential was not accepted.");
  await state.saveCredential(next);
  await fs.rm(pendingPath);
  return { rotated: true };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const state = new DurableState(
    process.env.ORGANATO_STATE_DIR || DEFAULT_STATE_DIR,
  );
  try {
    await rotateDeviceToken({ state });
    console.log("Pi device token rotated. Canvas profile preserved.");
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
